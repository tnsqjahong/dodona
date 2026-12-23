// The world, and what an action does to it.
import { deserialize, serialize } from "node:v8";
import { gunzipSync, gzipSync } from "node:zlib";
import { airOf } from "./air.ts";
import { saidBy, spansOf, type Facts } from "./facts.ts";
import { FINE } from "./fine.ts";
import { featuresIn, type Feature, type Places } from "./features.ts";
import { FORMULAS, together, type Formula, type Voice } from "./formulas.ts";
import { appear, react, type Memory } from "./memory.ts";
import { carriersOf, type Followers } from "./passing.ts";
import type { RawPost } from "./raw.ts";
import { crowdOf, fitPeople, followersAt, knowPeople, learnedOf, someAlone, someOn, standing, stirOf, whoReacts, type Likely, type People, type PeopleLore } from "./people.ts";
import { differing, sketchesOf, sketchOf, type Context, type Sketch } from "./sketch.ts";
import { cholesky, normal, random, SURE, under, type Guess } from "./solve.ts";
import { ageOf, crowdMatters, fitTotals, forecast, goesBy, knowTotals, onward, type Asked, type Seen, type Totals, type TotalsLore } from "./totals.ts";

const HOUR = 3_600_000;

export type World = Context & {
  /** Channel -> the metrics seen on it. */
  metrics: Map<string, string[]>;
  /** The equation of one metric, worked out when first asked for; null while the data cannot tell. */
  totals: (channel: string, metric: string) => Totals | null;
  people: People | null;
  lore: Lore;
};

/**
 * What was learned, apart from what is known: how to read people and numbers,
 * and which formulas are to be believed how far. It is learned from all that is
 * known at a time, holds for whatever is seen after, and is learned anew once
 * there is so much more to learn from that it could be another (`stageOf`).
 */
export type Lore = {
  /** What may matter, by name, and how it is told. */
  spans: number[];
  places: Places;
  names: Pick<Feature, "name" | "varies" | "word">[];
  people: PeopleLore | null;
  /** [channel, metric] -> how that number goes, as far as it was asked for (`loreOf`); null where the data could not tell. */
  totals: Map<string, TotalsLore | null>;
};

/** One thing anyone in the world could do, told in the same words as a post that was seen: whatever can be learned of one can be asked of the other. Null says there is none. */
export type Action = Pick<RawPost, "text" | "format" | "traits" | "replyTo" | "quoteOf"> & { account: string; at: number };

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

/** The world, everything learned from these facts and nothing else. */
export function estimate(facts: Facts, { formulas = FORMULAS, more = () => [] }: Ways = {}): World {
  const [spans, places]: [number[], Places] = [spansOf(facts), new Map()];
  const every = contextOf(facts, [...featuresIn(facts, spans, places), ...more(facts)], spans);
  const { features, sketches } = differing(every.features, sketchesOf(every));
  const context = { ...every, features };
  const people = fitPeople(facts, features, sketches, formulas);
  const lore: Lore = { spans, places, names: features.map(({ name, varies, word }) => ({ name, varies, word })), people: people && learnedOf(people), totals: new Map() };
  return worldFrom(context, people, lore, new Map(), (channel, metric) => {
    const model = fitTotals(context, { sketches, crowds: people?.crowds ?? new Map() }, channel, metric, formulas);
    lore.totals.set(nameOf(channel, metric), model && goesBy(model));
    return model;
  });
}
/** All that a world has learned. */
export function loreOf(world: World): Lore {
  allOf(world);
  return world.lore;
}

/** The world with all that is known by now, read as was learned before. `ways`: the same it was learned with. */
export function recall(facts: Facts, lore: Lore, { formulas = FORMULAS, more = () => [] }: Ways = {}): World {
  const features = featuresBy(facts, lore, more);
  const context = contextOf(facts, features, lore.spans);
  const sketches = sketchesOf(context);
  const people = lore.people && knowPeople(facts, lore.people, features, sketches);
  const seen: Seen = { sketches, crowds: people?.crowds ?? new Map() };
  return worldFrom(context, people, lore, new Map(), (channel, metric) => {
    const before = lore.totals.get(nameOf(channel, metric));
    return before ? knowTotals(context, seen, channel, before) : null;
  });
}
const contextOf = (facts: Facts, features: Feature[], spans: number[]): Context => ({ facts, said: saidBy(facts), air: airOf(facts, spans), features });

/** The variables that were learned of. One that nothing is told of any more is not seen, and one that is new has nothing to say yet. */
function featuresBy(facts: Facts, { spans, places, names }: Lore, more: NonNullable<Ways["more"]>): Feature[] {
  const now = new Map([...featuresIn(facts, spans, places), ...more(facts)].map((feature) => [feature.name, feature]));
  return names.map((each) => ({ ...each, read: now.get(each.name)?.read ?? (() => null) }));
}

const nameOf = (channel: string, metric: string) => JSON.stringify([channel, metric]);

/** `known`: the equations worked out already; `work` does one that is not. */
function worldFrom(context: Context, people: People | null, lore: Lore, known: Map<string, Totals | null>, work: (channel: string, metric: string) => Totals | null): World {
  const { facts } = context;
  const metrics = new Map([...Map.groupBy(facts.posts, ({ channel }) => channel)].flatMap(([channel, posts]) => {
    const names = [...new Set(posts.flatMap(({ numbers }) => [...numbers.keys()]))].sort();
    return names.length > 0 ? [[channel, names] as const] : [];
  }));
  const totals = (channel: string, metric: string) => {
    const name = nameOf(channel, metric);
    if (!known.has(name)) known.set(name, work(channel, metric));
    return known.get(name)!;
  };
  return { ...context, metrics, totals, people, lore };
}

// What was learned is plain data; what reads it is made again when it is opened.
const bare = ({ people, totals, ...rest }: Lore) => ({
  ...rest, people: people && { ...people, odds: null, doing: people.doing.map((each) => ({ ...each, odds: null })) },
  totals: new Map([...totals].map(([name, each]) => [name, each && { ...each, beyond: null }])),
});
function readable({ people, totals, ...rest }: ReturnType<typeof bare>, formulas: Formula[]): Lore {
  const read = ({ said }: { said: Voice[] }) => together(formulas, said);
  return {
    ...rest, people: people && { ...people, odds: read(people), doing: people.doing.map((each) => ({ ...each, odds: read(each) })) },
    totals: new Map([...totals].map(([name, each]) => [name, each && { ...each, beyond: read(each) }])),
  };
}
const squeezed = (value: unknown): Uint8Array => gzipSync(serialize(value), { level: 1 });
/** Every equation there is, also those not asked for yet. */
const allOf = ({ metrics, totals }: World) => [...metrics].flatMap(([channel, names]) => names.map((metric) => [nameOf(channel, metric), totals(channel, metric)] as const));

/** What was learned, as bytes: little, however much is known. */
export const packLore = (lore: Lore): Uint8Array => squeezed(bare(lore));
export const unpackLore = (bytes: Uint8Array, { formulas = FORMULAS }: Ways = {}): Lore => readable(deserialize(gunzipSync(bytes)), formulas);

/** A world as bytes, everything worked out, to be kept and asked again later without building it anew. */
export function pack(world: World): Uint8Array {
  const known = new Map(allOf(world).map(([name, model]) => [name, model && { explanations: model.explanations, accounts: model.accounts }]));
  const { facts, people, lore } = world;
  return squeezed({ facts, lore: bare(lore), people: people && { memory: people.memory, crowds: people.crowds }, known });
}

/** `ways`: the same it was estimated with. */
export function unpack(bytes: Uint8Array, { formulas = FORMULAS, more = () => [] }: Ways = {}): World {
  const { facts, people, known, ...rest } = deserialize(gunzipSync(bytes)) as {
    facts: Facts; lore: ReturnType<typeof bare>; people: Pick<People, "memory" | "crowds"> | null; known: Map<string, Pick<Totals, "explanations" | "accounts"> | null>;
  };
  const lore = readable(rest.lore, formulas);
  const features = featuresBy(facts, lore, more);
  // All of it was worked out before it was packed.
  return worldFrom(contextOf(facts, features, lore.spans), people && { ...lore.people!, ...people, features }, lore, new Map([...known].map(([name, each]) => [name, each && { ...lore.totals.get(name)!, ...each }])), () => null);
}

/** The equation for one metric, if it can speak of this account. */
export function modelOf(world: World, channel: string, metric: string, account: number): Totals | null {
  const model = world.totals(channel, metric);
  return model && (model.only === null || model.only === world.facts.accounts[account]!.id) ? model : null;
}

type Planned = Omit<Asked, "age"> & { channel: string; at: number; likely: Likely[] };

/** One action as anyone meets it. */
function appears(context: Context, { account: id, at, text, format, traits = {}, replyTo, quoteOf }: Action): Sketch {
  const { accounts, posts } = context.facts;
  const account = accounts.findIndex((each) => each.id === id);
  if (!accounts[account] || accounts[account].person < 0) throw new Error(`account not in this world: ${id}`);
  return sketchOf(context, { account, at, text, format, traits, answers: replyTo !== null, quotes: quoteOf !== null, original: posts.find((post) => post.id === (replyTo ?? quoteOf)) ?? null });
}

/** Of several actions, the `best` to which most would come of their own accord, going by some of the people. */
export function mostAlone(world: World, actions: Action[], best: number): number[] {
  if (best >= actions.length || !world.people) return [...actions.keys()];
  const [people, some] = [world.people, new Map<string, ReturnType<typeof someOn>>()];
  const comes = actions.map((action) => {
    const sketch = appears(world, action);
    if (!some.has(sketch.channel)) some.set(sketch.channel, someOn(people, sketch.channel));
    return someAlone(people, sketch, some.get(sketch.channel)!).reduce((sum, { alone, weight }) => sum + weight * alone, 0);
  });
  return [...actions.keys()].sort((a, b) => comes[b]! - comes[a]!).slice(0, best);
}

/** The same as the people and the numbers meet it. */
function meet(context: Context, action: Action, people: People | null, followers?: Followers) {
  const sketch = appears(context, action);
  const likely = people ? whoReacts(people, sketch, followers) : [];
  return { sketch, likely, crowd: likely.length ? crowdOf(people!, likely) : null };
}

/** What is held likely of a number, from how it lies on the log scale. */
export function rangeOf(guess: Guess): Range {
  const at = (chance: number) => Math.max(0, Math.expm1(under(guess, chance)));
  return { low: at((1 - SURE) / 2), middle: at(0.5), high: at((1 + SURE) / 2) };
}

/** What a single action would do by `hours` after it. `followers`: as in `whoReacts`. */
export function outlook(world: World, action: Action, hours: number, followers?: Followers) {
  const { sketch, crowd, likely } = meet(world, action, world.people, followers);
  const { account, channel } = sketch;
  const age = ageOf(action.at + hours * HOUR, action.at);
  return {
    likely,
    numbers: (world.metrics.get(channel) ?? []).flatMap((metric): Change["numbers"] => {
      const model = modelOf(world, channel, metric, account);
      if (!model) return [];
      return [{ channel, metric, range: rangeOf(onward(model, { sketch, crowd }, [], age)) }];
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
    const { sketch, crowd, likely } = meet({ ...world, said }, action, memory && { ...people!, memory });
    const { account, channel } = sketch;
    said.set(account, [...(said.get(account) ?? []), { at: action.at, text: action.text }].sort((a, b) => a.at - b.at));
    if (memory) {
      const { brings, kinds } = people!;
      if (brings) {
        const comers = likely.map((each) => ({ ...each, stir: stirOf(brings, each.does) }));
        for (const [person, more] of carriersOf(comers, followersAt({ ...people!, memory }, channel, action.at))) carries.set(person, (carries.get(person) ?? 0) + more);
      }
      for (const { person, chance, alone, does, why } of likely) {
        const before = over.get(person) ?? { stay: 1, leave: new Float64Array(does.length).fill(1), why, top: chance, passed: 0 };
        before.passed += before.stay * (chance - alone);
        before.stay *= 1 - chance;
        does.forEach((share, k) => (before.leave[k]! *= 1 - chance * share));
        if (chance > before.top) [before.why, before.top] = [why, chance];
        over.set(person, before);
      }
      appear(memory, sketch, true);
      for (const { person, chance, does } of likely) react(memory, person, sketch, { at: null, seen: action.at, share: chance, kinds: kinds.doing.map((kind, k) => [kind, chance * does[k]!] as const) });
    }
    return { sketch, crowd, channel, at: action.at, likely };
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
        .map(({ sketch, crowd, at, likely }) => ({ candidate, sketch, crowd, likely, age: ageOf(end, at) }));
    });
    for (const metric of world.metrics.get(channel) ?? []) {
      const model = world.totals(channel, metric);
      if (!model) continue;
      // A candidate is left out where the number of one of its accounts cannot be spoken of.
      const beyond = new Set(everything.flatMap(({ candidate, sketch }) => (model.only !== null && model.only !== facts.accounts[sketch.account]!.id ? [candidate] : [])));
      const asked = everything.filter(({ candidate }) => !beyond.has(candidate));
      if (asked.length === 0) continue;
      const explained = forecast(model, asked).map((each) => ({ ...each, factor: cholesky(each.shared, asked.length) }));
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
