// The world, and what an action does to it.
import type { Facts } from "./facts.ts";
import { appear, fitPeople, liftOf, react, whoReacts, type Memory, type People, type Trace } from "./people.ts";
import { cholesky, normal, random } from "./solve.ts";
import { fitTotals, forecast, gapBefore, previousPosts, type Sketch, type Totals } from "./totals.ts";

const HOUR = 3_600_000;
/** How sure a range is, and how sure one candidate must be to be called best. */
export const SURE = 0.8;
const DRAWS = 4000;

export type World = {
  facts: Facts;
  /** Channel -> the metrics seen on it. */
  metrics: Map<string, string[]>;
  /** The equation of one metric, worked out when first asked for; null while the data cannot tell. */
  totals: (channel: string, metric: string) => Totals | null;
  people: People | null;
  times: Map<number, number[]>;
};

/** One thing the company could do. Every field is required; null says there is none. */
export type Action = { account: string; at: number; text: string | null; format: string | null; replyTo: string | null };

export type Range = { low: number; middle: number; high: number };
export type Mover = {
  /** Accounts of this one person. */
  accounts: string[];
  chance: number;
  why: Trace;
  /** Posts they reacted to before, latest first. */
  because: string[];
};
export type Unknown = "numbers" | "people" | "words" | "passing on" | "becoming a customer";
export type Change = {
  numbers: { channel: string; metric: string; range: Range }[];
  movers: Mover[];
  /** People known by name expected to react. */
  named: number;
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

export function estimate(facts: Facts): World {
  const seen = new Map<string, Set<string>>();
  for (const { channel, numbers } of facts.posts) {
    for (const metric of numbers.keys()) {
      if (!seen.has(channel)) seen.set(channel, new Set());
      seen.get(channel)!.add(metric);
    }
  }
  const people = fitPeople(facts);
  const lifts = people?.lifts ?? new Map<number, number>();
  const fitted = new Map<string, Totals | null>();
  const totals = (channel: string, metric: string) => {
    const name = JSON.stringify([channel, metric]);
    if (!fitted.has(name)) fitted.set(name, fitTotals(facts, lifts, channel, metric));
    return fitted.get(name)!;
  };
  const metrics = new Map([...seen].map(([channel, names]) => [channel, [...names].sort()]));
  return { facts, metrics, totals, people, times: previousPosts(facts) };
}

type Planned = { sketch: Sketch; channel: string; at: number };

/** Runs a candidate's actions in order, each on the world the earlier ones left. */
function play(world: World, actions: Action[]) {
  const { facts, people } = world;
  const memory: Memory | null = people && structuredClone(people.memory);
  const times = new Map([...world.times].map(([account, list]) => [account, [...list]]));
  const missed = new Map<number, { stay: number; why: Trace; top: number }>();
  const planned = [...actions].sort((a, b) => a.at - b.at).map((action): Planned => {
    const account = facts.accounts.findIndex(({ id }) => id === action.account);
    const actor = facts.accounts[account];
    if (!actor || actor.person < 0) throw new Error(`account not in this world: ${action.account}`);
    const sketch: Sketch = {
      account, text: action.text, format: action.format, reply: action.replyTo !== null, quote: false,
      gap: gapBefore(times.get(account), action.at), lift: 0,
    };
    times.set(account, [...(times.get(account) ?? []), action.at].sort((a, b) => a - b));
    if (memory) {
      const met = { person: actor.person, channel: actor.channel, at: action.at, text: action.text };
      const likely = whoReacts({ ...people!, memory }, met);
      if (likely.length > 0) sketch.lift = liftOf(likely);
      for (const { person, chance, why } of likely) {
        const before = missed.get(person);
        if (!before) missed.set(person, { stay: 1 - chance, why, top: chance });
        else {
          before.stay *= 1 - chance;
          if (chance > before.top) [before.why, before.top] = [why, chance];
        }
      }
      appear(memory, met, true);
      for (const { person, chance } of likely) react(memory, person, met, null, chance);
    }
    return { sketch, channel: actor.channel, at: action.at };
  });
  const movers = [...missed].map(([person, { stay, why }]) => ({ person, chance: 1 - stay, why }))
    .sort((a, b) => b.chance - a.chance || a.person - b.person);
  return { planned, movers };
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
    const asked = played.flatMap(({ planned }, candidate) => {
      const end = Math.max(...planned.map(({ at }) => at)) + hours * HOUR;
      return planned.filter((plan) => plan.channel === channel)
        .map(({ sketch, at }) => ({ candidate, sketch, age: Math.log((end - at) / HOUR) }));
    });
    for (const metric of world.metrics.get(channel) ?? []) {
      const model = world.totals(channel, metric);
      if (!model) continue;
      const { means, covariance, luck } = forecast(model, facts, asked);
      const factor = cholesky(covariance, asked.length);
      const next = random(1);
      const expected = candidates.map(() => new Float64Array(DRAWS));
      const actual = candidates.map(() => new Float64Array(DRAWS));
      const noise = new Float64Array(asked.length);
      for (let draw = 0; draw < DRAWS; draw++) {
        for (let i = 0; i < asked.length; i++) {
          noise[i] = normal(next);
          let value = means[i]!;
          for (let k = 0; k <= i; k++) value += factor[i * asked.length + k]! * noise[k]!;
          expected[asked[i]!.candidate]![draw]! += Math.max(Math.expm1(value), 0);
          actual[asked[i]!.candidate]![draw]! += Math.max(Math.expm1(value + Math.sqrt(luck) * normal(next)), 0);
        }
      }
      const present = new Set(asked.map(({ candidate }) => candidate));
      for (const candidate of present) {
        const sorted = actual[candidate]!.slice().sort();
        const at = (share: number) => sorted[Math.floor(share * (DRAWS - 1))]!;
        numbers[candidate]!.push({
          channel, metric, range: { low: at((1 - SURE) / 2), middle: at(0.5), high: at((1 + SURE) / 2) },
        });
      }
      if (goal?.channel === channel && goal.metric === metric) {
        const wins = candidates.map(() => 0);
        for (let draw = 0; draw < DRAWS; draw++) {
          const most = Math.max(...[...present].map((candidate) => expected[candidate]![draw]!));
          const top = [...present].filter((candidate) => expected[candidate]![draw]! === most);
          for (const candidate of top) wins[candidate]! += 1 / top.length / DRAWS;
        }
        const chances = wins.map((share, candidate) => (present.has(candidate) ? share : null));
        const clear = present.size > 1 ? chances.findIndex((share) => share !== null && share >= SURE) : -1;
        best = { chances, candidate: clear < 0 ? null : clear };
      }
    }
  }

  const changes = played.map(({ planned, movers }, candidate): Change => {
    const unknown = new Set<Unknown>(["passing on", "becoming a customer"]);
    if (numbers[candidate]!.length === 0) unknown.add("numbers");
    if (!world.people) unknown.add("people");
    const here = new Set(planned.map(({ channel }) => channel));
    if (!facts.posts.some((post) => post.text !== null && here.has(post.channel))) unknown.add("words");
    return {
      numbers: numbers[candidate]!,
      named: movers.reduce((sum, { chance }) => sum + chance, 0),
      movers: movers.map(({ person, chance, why }) => ({
        accounts: facts.people[person]!.accounts.map((account) => facts.accounts[account]!.id),
        chance, why,
        because: facts.people[person]!.reactedTo.toSorted((a, b) => (facts.posts[b]!.postedAt ?? 0) - (facts.posts[a]!.postedAt ?? 0))
          .slice(0, 3).map((post) => facts.posts[post]!.id),
      })),
      unknown: [...unknown],
    };
  });
  return { changes, best };
}
