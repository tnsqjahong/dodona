// The world, and what an action does to it.
import { deserialize, serialize } from "node:v8";
import { gunzipSync, gzipSync } from "node:zlib";
import { airOf } from "./air.ts";
import { lastBefore, saidBy, thereAt, type Facts } from "./facts.ts";
import { FINE } from "./fine.ts";
import { featuresIn, type Feature } from "./features.ts";
import { FORMULAS, together, type Formula, type Voice } from "./formulas.ts";
import { appear, encounter, react, type Memory } from "./memory.ts";
import { carriersOf, type Followers } from "./passing.ts";
import type { Traits } from "./raw.ts";
import { crowdOf, fitPeople, followersAt, standing, stirOf, whoReacts, type Likely, type People } from "./people.ts";
import { cholesky, normal, random, SURE, under, type Guess } from "./solve.ts";
import { crowdMatters, fitTotals, forecast, onward, sketchesOf, sketchOf, type Context, type Sketch, type Totals } from "./totals.ts";

const HOUR = 3_600_000;

export type World = Context & {
  /** Channel -> the metrics seen on it. */
  metrics: Map<string, string[]>;
  /** The equation of one metric, worked out when first asked for; null while the data cannot tell. */
  totals: (channel: string, metric: string) => Totals | null;
  people: People | null;
};

/** One thing the company could do. Every field is required; null says there is none. */
export type Action = { account: string; at: number; text: string | null; format: string | null; replyTo: string | null; traits?: Traits };

export type Range = { low: number; middle: number; high: number };
export type Mover = {
  /** Accounts of this one person, those where they are met first. */
  accounts: string[];
  chance: number;
  /** The part of the chance that is coming along with others. */
  passed: number;
  /** The one thing that sets them apart most: a trace every world has, or a variable of the data. */
  why: string;
  /** How likely they do each kind of thing. */
  does: Record<string, number>;
  /** Of each of the numbers, in the same order: how much of it stands behind this person, that is, comes from them and from the unknown who are like them. */
  stands: number[];
};
export type Unknown = "numbers" | "people" | "words" | "passing on" | "becoming a customer";
/** Someone whose coming brings others: how likely it is, and how many more come if they do. */
export type Carrier = { accounts: string[]; chance: number; carries: number };
export type Change = {
  numbers: { channel: string; metric: string; range: Range }[];
  movers: Mover[];
  /** People known by name expected to come, how many of them by coming along with others, and how many are expected to do each kind of thing. */
  named: number;
  passed: number;
  does: Record<string, number>;
  carriers: Carrier[];
  unknown: Unknown[];
};
export type Goal = { channel: string; metric: string };
export type Comparison = {
  changes: Change[];
  /**
   * For the goal: each candidate's chance of having the largest expectation, the
   * luck of a single post left out, and the best candidate if that is clear.
   */
  best: { chances: (number | null)[]; candidate: number | null } | null;
};

/** `formulas`: those to choose from in saying who comes. `more`: variables of your own, on top of whatever the data tells by itself. */
export type Ways = { formulas?: Formula[]; more?: (facts: Facts) => Feature[] };

export function estimate(facts: Facts, { formulas = FORMULAS, more = () => [] }: Ways = {}): World {
  const features = [...featuresIn(facts), ...more(facts)];
  return worldFrom(facts, features, fitPeople(facts, features, formulas), new Map(), formulas);
}

/** `fitted`: the equations worked out already. */
function worldFrom(facts: Facts, features: Feature[], people: People | null, fitted: Map<string, Totals | null>, formulas: Formula[]): World {
  const metrics = new Map([...Map.groupBy(facts.posts, ({ channel }) => channel)].flatMap(([channel, posts]) => {
    const names = [...new Set(posts.flatMap(({ numbers }) => [...numbers.keys()]))].sort();
    return names.length > 0 ? [[channel, names] as const] : [];
  }));
  // What differs from person to person says nothing of a number that all make together.
  const context: Context = { facts, said: saidBy(facts), air: airOf(facts), features: features.filter(({ varies }) => varies === "post" || varies === "author") };
  let sketches: Map<number, Sketch> | undefined;
  const totals = (channel: string, metric: string) => {
    const name = JSON.stringify([channel, metric]);
    if (!fitted.has(name)) fitted.set(name, fitTotals(context, sketches ??= sketchesOf(context, people?.crowds ?? new Map()), channel, metric, formulas));
    return fitted.get(name)!;
  };
  return { ...context, metrics, totals, people };
}

/** A world as bytes, everything worked out, to be kept and asked again later without building it anew. */
export function pack({ facts, metrics, totals, people }: World): Uint8Array {
  // What was learned is plain data; what reads it is made again when it is opened.
  const fitted = new Map([...metrics].flatMap(([channel, names]) => names.map((metric) => {
    const model = totals(channel, metric);
    return [JSON.stringify([channel, metric]), model && { ...model, beyond: null }] as const;
  })));
  const plain = people && { ...people, odds: null, features: null, doing: people.doing.map((each) => ({ ...each, odds: null })) };
  return gzipSync(serialize({ facts, people: plain, fitted }), { level: 1 });
}

/** `ways`: the same it was estimated with. */
export function unpack(bytes: Uint8Array, { formulas = FORMULAS, more = () => [] }: Ways = {}): World {
  const { facts, people, fitted } = deserialize(gunzipSync(bytes)) as { facts: Facts; people: People | null; fitted: Map<string, Totals | null> };
  const features = [...featuresIn(facts), ...more(facts)];
  const read = ({ said }: { said: Voice[] }) => together(formulas, said);
  for (const model of fitted.values()) if (model) model.beyond = read(model);
  return worldFrom(facts, features, people && { ...people, features, odds: read(people), doing: people.doing.map((each) => ({ ...each, odds: read(each) })) }, fitted, formulas);
}

/** The equation for one metric, if it can speak of this account. */
export function modelOf(world: World, channel: string, metric: string, account: number): Totals | null {
  const model = world.totals(channel, metric);
  return model && (model.only === null || model.only === account) ? model : null;
}

type Planned = { sketch: Sketch; channel: string; at: number; likely: Likely[] };

/** One action as the people and the numbers meet it. */
function meet(world: Context, action: Action, people: People | null, followers?: Followers) {
  const { facts, said } = world;
  const account = facts.accounts.findIndex(({ id }) => id === action.account);
  const actor = facts.accounts[account];
  if (!actor || actor.person < 0) throw new Error(`account not in this world: ${action.account}`);
  const answers = action.replyTo === null ? null : facts.posts.find(({ id }) => id === action.replyTo) ?? null;
  const met = encounter({
    person: actor.person, account, channel: actor.channel, at: action.at, text: action.text, format: action.format, traits: action.traits ?? {},
    last: lastBefore(said.get(account), action.at),
    // Answering something never seen: it is an answer, and nobody is known to be there.
    there: action.replyTo === null ? null : answers ? thereAt(answers, action.at) : new Set<number>(),
  });
  const likely = people ? whoReacts(people, met, followers) : [];
  const sketch = sketchOf(world, {
    account, channel: actor.channel, at: action.at, text: action.text, format: action.format, traits: action.traits ?? {},
    reply: action.replyTo !== null, quote: false, answers,
  }, likely.length ? crowdOf(people!, likely) : null);
  return { account, channel: actor.channel, met, likely, sketch };
}

/** What is held likely of a number, from how it lies on the log scale. */
export function rangeOf(guess: Guess): Range {
  const at = (chance: number) => Math.max(0, Math.expm1(under(guess, chance)));
  return { low: at((1 - SURE) / 2), middle: at(0.5), high: at((1 + SURE) / 2) };
}

/** What a single action would do by `hours` after it. `followers`: who comes along with whom, when that was worked out already. */
export function outlook(world: World, action: Action, hours: number, followers?: Followers) {
  const { account, channel, likely, sketch } = meet(world, action, world.people, followers);
  const age = Math.log(hours);
  return {
    likely,
    numbers: (world.metrics.get(channel) ?? []).flatMap((metric): Change["numbers"] => {
      const model = modelOf(world, channel, metric, account);
      if (!model) return [];
      return [{ channel, metric, range: rangeOf(onward(model, world.facts, sketch, [], age)) }];
    }),
  };
}

/** What one person would do over all of a candidate's actions. `stay`: that they never come; `leave`: for each kind of thing, that they never do it. */
type Over = { stay: number; leave: Float64Array; why: () => string; top: number; passed: number };

/** Runs a candidate's actions in order, each on the world the earlier ones left. */
function play(world: World, actions: Action[]) {
  const { people } = world;
  const memory: Memory | null = people && structuredClone(people.memory);
  const said = new Map([...world.said].map(([account, list]) => [account, [...list]]));
  const over = new Map<number, Over>();
  const carries = new Map<number, number>();
  const planned = [...actions].sort((a, b) => a.at - b.at).map((action): Planned => {
    const { account, channel, met, likely, sketch } = meet({ ...world, said }, action, memory && { ...people!, memory });
    said.set(account, [...(said.get(account) ?? []), { at: action.at, text: action.text }].sort((a, b) => a.at - b.at));
    if (memory) {
      const { brings, kinds } = people!;
      if (brings) {
        const comers = likely.map((each) => ({ ...each, stir: stirOf(brings, each) }));
        for (const [person, more] of carriersOf(comers, followersAt({ ...people!, memory }, channel, met.at))) carries.set(person, (carries.get(person) ?? 0) + more);
      }
      for (const { person, chance, alone, does, why } of likely) {
        const before = over.get(person) ?? { stay: 1, leave: new Float64Array(does.length).fill(1), why, top: chance, passed: 0 };
        before.passed += before.stay * (chance - alone);
        before.stay *= 1 - chance;
        does.forEach((share, k) => (before.leave[k]! *= 1 - chance * share));
        if (chance > before.top) [before.why, before.top] = [why, chance];
        over.set(person, before);
      }
      appear(memory, met, true);
      for (const { person, chance, does } of likely) react(memory, person, met, { at: null, seen: met.at, share: chance, kinds: kinds.doing.map((kind, k) => [kind, chance * does[k]!] as const) });
    }
    return { sketch, channel, at: action.at, likely };
  });
  const movers = [...over].map(([person, { stay, leave, why, passed }]) => ({ person, chance: 1 - stay, does: leave.map((not) => 1 - not), why: why(), passed }))
    .sort((a, b) => b.chance - a.chance || a.person - b.person);
  return { planned, movers, carries };
}

/** What each candidate would change by `hours` after its last action, against doing nothing. */
export function compare(world: World, candidates: Action[][], hours: number, goal: Goal | null = null): Comparison {
  const { facts } = world;
  const played = candidates.map((actions) => play(world, actions));
  const numbers: Change["numbers"][] = candidates.map(() => []);
  /** For each candidate, person -> how much of each of its numbers stands behind them. */
  const behind = candidates.map(() => new Map<number, number[]>());
  let best: Comparison["best"] = null;

  const channels = [...new Set(played.flatMap(({ planned }) => planned.map(({ channel }) => channel)))];
  for (const channel of channels) {
    // All candidates are drawn together: what they share cancels in the comparison.
    const everything = played.flatMap(({ planned }, candidate) => {
      const end = Math.max(...planned.map(({ at }) => at)) + hours * HOUR;
      return planned.filter((plan) => plan.channel === channel)
        .map(({ sketch, at, likely }) => ({ candidate, sketch, likely, age: Math.log((end - at) / HOUR) }));
    });
    for (const metric of world.metrics.get(channel) ?? []) {
      const model = world.totals(channel, metric);
      if (!model) continue;
      // A candidate is left out where the number of one of its accounts cannot be spoken of.
      const beyond = new Set(everything.flatMap(({ candidate, sketch }) => (model.only !== null && model.only !== sketch.account ? [candidate] : [])));
      const asked = everything.filter(({ candidate }) => !beyond.has(candidate));
      if (asked.length === 0) continue;
      const explained = forecast(model, facts, asked).map((each) => ({ ...each, factor: cholesky(each.shared, asked.length) }));
      const means = asked.map((_, i) => explained.reduce((sum, each) => sum + each.means[i]!, 0) / explained.length);
      const speakers = new Map<number, number>();
      const next = random(1);
      const expected = candidates.map(() => new Float64Array(FINE.draws));
      const actual = candidates.map(() => new Float64Array(FINE.draws));
      const noise = new Float64Array(asked.length);
      for (let draw = 0; draw < FINE.draws; draw++) {
        // Each time by another of the explanations that may well be true.
        const each = explained[draw % explained.length]!;
        for (const { sketch } of asked) speakers.set(sketch.account, 0);
        for (const who of speakers.keys()) speakers.set(who, normal(next));
        for (let i = 0; i < asked.length; i++) {
          noise[i] = normal(next);
          let value = each.means[i]!;
          for (let k = 0; k <= i; k++) value += each.factor[i * asked.length + k]! * noise[k]!;
          value += Math.sqrt(each.apart[i]!) * speakers.get(asked[i]!.sketch.account)!;
          expected[asked[i]!.candidate]![draw]! += Math.max(Math.expm1(value), 0);
          actual[asked[i]!.candidate]![draw]! += Math.max(Math.expm1(value + Math.sqrt(each.post + each.noise) * normal(next)), 0);
        }
      }
      const present = new Set(asked.map(({ candidate }) => candidate));
      const matters = crowdMatters(model);
      for (const candidate of present) {
        const sorted = actual[candidate]!.slice().sort();
        const at = (share: number) => sorted[Math.floor(share * (FINE.draws - 1))]!;
        numbers[candidate]!.push({
          channel, metric, range: { low: at((1 - SURE) / 2), middle: at(0.5), high: at((1 + SURE) / 2) },
        });
        // Each action's part of the number, and of that what stands behind each of those it moves.
        const mine = asked.flatMap((each, i) => (each.candidate === candidate ? [{ ...each, size: Math.max(Math.expm1(means[i]!), 0) }] : []));
        const whole = mine.reduce((sum, { size }) => sum + size, 0) || 1;
        for (const { size, likely } of mine) {
          if (likely.length === 0) continue;
          standing(world.people!, matters, likely).forEach((share, i) => {
            const { person } = likely[i]!;
            const theirs = behind[candidate]!.get(person) ?? [];
            const k = numbers[candidate]!.length - 1;
            theirs[k] = (theirs[k] ?? 0) + (share * at(0.5) * size) / whole;
            behind[candidate]!.set(person, theirs);
          });
        }
      }
      if (goal?.channel === channel && goal.metric === metric) {
        const wins = candidates.map(() => 0);
        for (let draw = 0; draw < FINE.draws; draw++) {
          const most = Math.max(...[...present].map((candidate) => expected[candidate]![draw]!));
          const top = [...present].filter((candidate) => expected[candidate]![draw]! === most);
          for (const candidate of top) wins[candidate]! += 1 / top.length / FINE.draws;
        }
        const chances = wins.map((share, candidate) => (present.has(candidate) ? share : null));
        const clear = present.size > 1 ? chances.findIndex((share) => share !== null && share >= SURE) : -1;
        best = { chances, candidate: clear < 0 ? null : clear };
      }
    }
  }

  const kinds = world.people?.kinds.doing ?? [];
  const named = (of: (k: number) => number): Record<string, number> => Object.fromEntries(kinds.map((kind, k) => [kind, of(k)]));
  const changes = played.map(({ planned, movers, carries }, candidate): Change => {
    const unknown = new Set<Unknown>();
    if (!numbers[candidate]!.some(({ metric }) => facts.deeds.has(metric))) unknown.add("becoming a customer");
    if (!world.people?.brings) unknown.add("passing on");
    const chances = new Map(movers.map(({ person, chance }) => [person, chance]));
    if (!numbers[candidate]!.some(({ metric }) => !facts.deeds.has(metric))) unknown.add("numbers");
    if (!world.people) unknown.add("people");
    const here = new Set(planned.map(({ channel }) => channel));
    // First as they are met there, then wherever else they are.
    const accountsOf = (person: number) => facts.people[person]!.accounts.map((account) => facts.accounts[account]!)
      .sort((a, b) => Number(here.has(b.channel)) - Number(here.has(a.channel))).map(({ id }) => id);
    if (!facts.posts.some((post) => post.text !== null && here.has(post.channel))) unknown.add("words");
    return {
      numbers: numbers[candidate]!,
      named: movers.reduce((sum, { chance }) => sum + chance, 0),
      passed: movers.reduce((sum, { passed }) => sum + passed, 0),
      does: named((k) => movers.reduce((sum, { does }) => sum + does[k]!, 0)),
      carriers: [...carries].sort((a, b) => b[1] - a[1])
        .map(([person, more]) => ({ accounts: accountsOf(person), chance: chances.get(person)!, carries: more })),
      movers: movers.map(({ person, chance, does, why, passed }) => ({
        accounts: accountsOf(person), chance, why, passed, does: named((k) => does[k]!), stands: numbers[candidate]!.map((_, i) => behind[candidate]!.get(person)?.[i] ?? 0),
      })),

      unknown: [...unknown],
    };
  });
  return { changes, best };
}
