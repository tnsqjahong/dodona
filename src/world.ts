// The world, and what an action does to it.
import { deserialize, serialize } from "node:v8";
import { gunzipSync, gzipSync } from "node:zlib";
import { airOf } from "./air.ts";
import { lastBefore, saidBy, thereAt, type Facts } from "./facts.ts";
import { FINE } from "./fine.ts";
import { featuresIn, type Feature } from "./features.ts";
import { FORMULAS, type Formula } from "./formulas.ts";
import { carriersOf, type Followers } from "./passing.ts";
import type { Traits } from "./raw.ts";
import { appear, encounter, fitPeople, followersAt, liftOf, react, whoReacts, type Memory, type People } from "./people.ts";
import { cholesky, normal, random, SURE, within } from "./solve.ts";
import { fitTotals, forecast, onward, sketchesOf, sketchOf, type Context, type Sketch, type Totals } from "./totals.ts";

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
};
export type Unknown = "numbers" | "people" | "words" | "passing on" | "becoming a customer";
/** Someone whose coming brings others: how likely it is, and how many more come if they do. */
export type Carrier = { accounts: string[]; chance: number; carries: number };
export type Change = {
  numbers: { channel: string; metric: string; range: Range }[];
  movers: Mover[];
  /** People known by name expected to react, and how many of them by coming along with others. */
  named: number;
  passed: number;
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
  return worldFrom(facts, features, fitPeople(facts, features, formulas), new Map());
}

/** `fitted`: the equations worked out already. */
function worldFrom(facts: Facts, features: Feature[], people: People | null, fitted: Map<string, Totals | null>): World {
  const metrics = new Map([...Map.groupBy(facts.posts, ({ channel }) => channel)].flatMap(([channel, posts]) => {
    const names = [...new Set(posts.flatMap(({ numbers }) => [...numbers.keys()]))].sort();
    return names.length > 0 ? [[channel, names] as const] : [];
  }));
  // What differs from person to person says nothing of a number that all make together.
  const context: Context = { facts, said: saidBy(facts), air: airOf(facts), features: features.filter(({ varies }) => varies === "post" || varies === "author") };
  let sketches: Map<number, Sketch> | undefined;
  const totals = (channel: string, metric: string) => {
    const name = JSON.stringify([channel, metric]);
    if (!fitted.has(name)) fitted.set(name, fitTotals(context, sketches ??= sketchesOf(context, people?.lifts ?? new Map()), channel, metric));
    return fitted.get(name)!;
  };
  return { ...context, metrics, totals, people };
}

/** A world as bytes, everything worked out, to be kept and asked again later without building it anew. */
export function pack({ facts, metrics, totals, people }: World): Uint8Array {
  const fitted = new Map([...metrics].flatMap(([channel, names]) => names.map((metric) => [JSON.stringify([channel, metric]), totals(channel, metric)] as const)));
  const { odds: _, features: __, ...plain } = people ?? { odds: null, features: null };
  return gzipSync(serialize({ facts, people: people && plain, fitted }), { level: 1 });
}

/** `ways`: the same it was estimated with. */
export function unpack(bytes: Uint8Array, { formulas = FORMULAS, more = () => [] }: Ways = {}): World {
  const { facts, people, fitted } = deserialize(gunzipSync(bytes)) as { facts: Facts; people: Omit<People, "odds" | "features"> | null; fitted: Map<string, Totals | null> };
  const features = [...featuresIn(facts), ...more(facts)];
  return worldFrom(facts, features, people && { ...people, features, odds: formulas.find(({ name }) => name === people.formula)!.odds(people.weights) }, fitted);
}

/** The equation for one metric, if it can speak of this account. */
export function modelOf(world: World, channel: string, metric: string, account: number): Totals | null {
  const model = world.totals(channel, metric);
  return model && (model.only === null || model.only === account) ? model : null;
}

type Planned = { sketch: Sketch; channel: string; at: number };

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
  }, likely.length ? liftOf(likely) : 0);
  return { account, channel: actor.channel, met, likely, sketch };
}

/** A number that is so much on the log scale, and may be off by each of these. */
export function rangeOf(mean: number, spreads: Float64Array): Range {
  const far = within(spreads);
  const at = (value: number) => Math.max(0, Math.expm1(value));
  return { low: at(mean - far), middle: at(mean), high: at(mean + far) };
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
      const { mean, spreads } = onward(model, world.facts, sketch, [], age);
      return [{ channel, metric, range: rangeOf(mean, spreads) }];
    }),
  };
}

/** Runs a candidate's actions in order, each on the world the earlier ones left. */
function play(world: World, actions: Action[]) {
  const { people } = world;
  const memory: Memory | null = people && structuredClone(people.memory);
  const said = new Map([...world.said].map(([account, list]) => [account, [...list]]));
  const missed = new Map<number, { stay: number; why: () => string; top: number; passed: number }>();
  const carries = new Map<number, number>();
  const planned = [...actions].sort((a, b) => a.at - b.at).map((action): Planned => {
    const { account, channel, met, likely, sketch } = meet({ ...world, said }, action, memory && { ...people!, memory });
    said.set(account, [...(said.get(account) ?? []), { at: action.at, text: action.text }].sort((a, b) => a.at - b.at));
    if (memory) {
      for (const [person, more] of carriersOf(likely, followersAt({ ...people!, memory }, channel, met.at))) carries.set(person, (carries.get(person) ?? 0) + more);
      for (const { person, chance, alone, why } of likely) {
        const passed = chance - alone;
        const before = missed.get(person);
        if (!before) missed.set(person, { stay: 1 - chance, why, top: chance, passed });
        else {
          before.passed += before.stay * passed;
          before.stay *= 1 - chance;
          if (chance > before.top) [before.why, before.top] = [why, chance];
        }
      }
      appear(memory, met, true);
      for (const { person, chance } of likely) react(memory, person, met, null, met.at, chance);
    }
    return { sketch, channel, at: action.at };
  });
  const movers = [...missed].map(([person, { stay, why, passed }]) => ({ person, chance: 1 - stay, why: why(), passed }))
    .sort((a, b) => b.chance - a.chance || a.person - b.person);
  return { planned, movers, carries };
}

/** What each candidate would change by `hours` after its last action, against doing nothing. */
export function compare(world: World, candidates: Action[][], hours: number, goal: Goal | null = null): Comparison {
  const { facts } = world;
  const played = candidates.map((actions) => play(world, actions));
  const numbers: Change["numbers"][] = candidates.map(() => []);
  let best: Comparison["best"] = null;

  const channels = [...new Set(played.flatMap(({ planned }) => planned.map(({ channel }) => channel)))];
  for (const channel of channels) {
    // All candidates are drawn together: what they share cancels in the comparison.
    const everything = played.flatMap(({ planned }, candidate) => {
      const end = Math.max(...planned.map(({ at }) => at)) + hours * HOUR;
      return planned.filter((plan) => plan.channel === channel)
        .map(({ sketch, at }) => ({ candidate, sketch, age: Math.log((end - at) / HOUR) }));
    });
    for (const metric of world.metrics.get(channel) ?? []) {
      const model = world.totals(channel, metric);
      if (!model) continue;
      // A candidate is left out where the number of one of its accounts cannot be spoken of.
      const beyond = new Set(everything.flatMap(({ candidate, sketch }) => (model.only !== null && model.only !== sketch.account ? [candidate] : [])));
      const asked = everything.filter(({ candidate }) => !beyond.has(candidate));
      if (asked.length === 0) continue;
      const { means, together, apart, wider } = forecast(model, facts, asked);
      const factor = cholesky(together, asked.length);
      const speakers = new Map<number, number>();
      const next = random(1);
      const expected = candidates.map(() => new Float64Array(FINE.draws));
      const actual = candidates.map(() => new Float64Array(FINE.draws));
      const noise = new Float64Array(asked.length);
      for (let draw = 0; draw < FINE.draws; draw++) {
        // Each time another of the spreads that may well be true.
        const { account, post, noise: reading } = model.plausible[draw % model.plausible.length]!;
        const stretch = Math.sqrt(wider({ post, noise: reading }));
        for (const { sketch } of asked) speakers.set(sketch.account, 0);
        for (const who of speakers.keys()) speakers.set(who, normal(next));
        for (let i = 0; i < asked.length; i++) {
          noise[i] = normal(next);
          let value = means[i]!;
          for (let k = 0; k <= i; k++) value += stretch * factor[i * asked.length + k]! * noise[k]!;
          value += Math.sqrt(apart[i]!(account)) * speakers.get(asked[i]!.sketch.account)!;
          expected[asked[i]!.candidate]![draw]! += Math.max(Math.expm1(value), 0);
          actual[asked[i]!.candidate]![draw]! += Math.max(Math.expm1(value + Math.sqrt(post + reading) * normal(next)), 0);
        }
      }
      const present = new Set(asked.map(({ candidate }) => candidate));
      for (const candidate of present) {
        const sorted = actual[candidate]!.slice().sort();
        const at = (share: number) => sorted[Math.floor(share * (FINE.draws - 1))]!;
        numbers[candidate]!.push({
          channel, metric, range: { low: at((1 - SURE) / 2), middle: at(0.5), high: at((1 + SURE) / 2) },
        });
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

  const changes = played.map(({ planned, movers, carries }, candidate): Change => {
    const unknown = new Set<Unknown>();
    if (!numbers[candidate]!.some(({ metric }) => facts.deeds.has(metric))) unknown.add("becoming a customer");
    if (world.people?.follow == null) unknown.add("passing on");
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
      carriers: [...carries].sort((a, b) => b[1] - a[1])
        .map(([person, more]) => ({ accounts: accountsOf(person), chance: chances.get(person)!, carries: more })),
      movers: movers.map(({ person, chance, why, passed }) => ({ accounts: accountsOf(person), chance, why, passed })),
      unknown: [...unknown],
    };
  });
  return { changes, best };
}
