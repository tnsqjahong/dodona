// How right the world is: it is built from the past, asked about posts it has
// not seen, and marked against what then happened. Always next to the simplest
// guess that needs no world.
import { build, type Post } from "./facts.ts";
import { FINE } from "./fine.ts";
import { asker } from "./later.ts";
import { learned, type Likely } from "./people.ts";
import { knowable, type Raw } from "./raw.ts";
import { above, mean, someOf, SURE, under } from "./solve.ts";
import { ageOf } from "./totals.ts";
import { estimate } from "./world.ts";

export type Marks = {
  /**
   * Of the known people who reacted, the share found among as many guesses.
   * `guess`: those who react most often. `expected` and `came`: known people per post.
   */
  who: { posts: number; world: number; guess: number; expected: number; came: number };
  /** The same for each kind of thing people do: `guess` are those who do it most often. */
  does: { kind: string; posts: number; world: number; guess: number; expected: number; came: number }[];
  /** Typical multiple between forecast and actual. `guess`: the account's usual number, or the channel's for an account never seen with one, brought to the same age. */
  numbers: { channel: string; metric: string; posts: number; world: number; guess: number; inRange: number }[];
  /** Of two posts by one account, how often the larger was named. A coin gets 0.5. */
  pairs: { channel: string; metric: string; pairs: number; world: number }[];
};
/** `over`: the same marks one stretch of time after another, each on a world that ends where the stretch begins, and what that world had learned by then. */
export type Score = Marks & { over: (Marks & { from: string; learned: ReturnType<typeof learned> | null })[] };

type Rows = {
  who: { world: number; guess: number }[];
  people: { expected: number; came: number }[];
  does: { kind: string; found: { world: number; guess: number } | null; expected: number; came: number }[];
  numbers: { channel: string; metric: string; world: number; guess: number; inside: boolean }[];
  pairs: { channel: string; metric: string; right: number }[];
};

const median = (values: number[]) => {
  const sorted = values.toSorted((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half]! : (sorted[half - 1]! + sorted[half]!) / 2;
};

/** One stretch of time: what came of the posts asked about, and what the world asked had learned by then. */
export type Stretch = Rows & { from: string; learned: ReturnType<typeof learned> | null };

/** Splits posts into `parts` by when they were first seen; each part after the first is asked of a world that ends before it. */
export function score(raw: Raw, parts = PARTS): Score {
  return summedUp(Array.from({ length: parts - 1 }, (_, i) => stretchOf(raw, i + 1, parts)));
}
/** How many parts, where nobody says. */
export const PARTS = 5;

/** One part alone, from 1: each takes a world of its own, and they can be worked out one by one. Null where nothing falls into it. */
export function stretchOf(raw: Raw, part: number, parts = PARTS): Stretch | null {
  const all = build(knowable(raw, Infinity));
  const dated = all.posts.filter((post): post is Post & { postedAt: number } => post.postedAt !== null)
    .sort((a, b) => a.seenAt - b.seenAt);
  const into = <T>(map: Map<string, T[]>, key: string, value: T) => {
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(value);
  };

  const [from, to] = [Math.floor((part * dated.length) / parts), Math.floor(((part + 1) * dated.length) / parts)];
  if (from === 0 || from >= to) return null;
  const cut = dated[from]!.seenAt - 1;
  const facts = build(knowable(raw, cut));
  const world = estimate(facts);
  const stretch = { from: new Date(cut).toISOString(), learned: world.people && learned(world.people), who: [], people: [], does: [], numbers: [], pairs: [] } as Stretch;
  const { who, people, does, numbers, pairs } = stretch;
  const ask = asker(world, all);
  // What nobody was ever seen doing about an account's posts may just not be seen there.
  const told = Map.groupBy(all.posts, ({ account }) => account);
  const seenOn = (account: number, kind: string) => told.get(account)!.some(({ reactors }) => [...reactors.values()].some(({ kinds }) => kinds.has(kind)));
  const usual = new Map<string, { y: number; age: number }[]>();
  for (const post of facts.posts) {
    if (post.postedAt === null) continue;
    for (const [metric, readings] of post.numbers) {
      const { at, value } = readings.at(-1)!;
      const seen = { y: Math.log1p(value), age: ageOf(at, post.postedAt) };
      into(usual, JSON.stringify([post.account, metric]), seen);
      into(usual, JSON.stringify([post.channel, metric]), seen);
    }
  }
  // What is usual, as if read an hour after posting; how a number grows is the same for all of one kind.
  const levels = new Map<string, number>();
  const level = (key: string, growth: number) => {
    if (!levels.has(key)) levels.set(key, median(usual.get(key)!.map(({ y, age }) => y - growth * age)));
    return levels.get(key)!;
  };
  const asked = new Map<string, { metric: string; at: number; expected: number; actual: number }[]>();

  // Enough of them to tell; each account's last ones in a row, so that one can be held against the next.
  const some = new Set(someOf([...Map.groupBy(dated.slice(from, to), ({ account }) => account).values()], FINE.marks));
  for (const post of dated.slice(from, to).filter((post) => some.has(post))) {
    const answer = ask(post);
    if (!answer) continue;
    const { account, likely, reacted, did } = answer;
    if (likely && post.reactors.size > 0) {
      people.push({ expected: likely.reduce((sum, { chance }) => sum + chance, 0), came: reacted.size });
    }
    if (world.people && likely && post.reactors.size > 0) {
      const found = (order: number[], came: Set<number>) => order.slice(0, came.size).filter((person) => came.has(person)).length / came.size;
      /** Of those who came, the share found by the world, and by going by who does so most often. */
      const both = (came: Set<number>, chance: (one: Likely) => number, times: (person: number) => number) => ({
        world: found(likely.map((one) => ({ person: one.person, by: chance(one) })).sort((a, b) => b.by - a.by || a.person - b.person).map(({ person }) => person), came),
        guess: found(likely.map(({ person }) => ({ person, by: times(person) })).sort((a, b) => b.by - a.by || a.person - b.person).map(({ person }) => person), came),
      });
      const { memory: { selves }, kinds } = world.people;
      if (reacted.size > 0) who.push(both(reacted, ({ chance }) => chance, (person) => selves.get(person)!.channels.get(post.channel)!.reacted));
      kinds.doing.forEach((kind, k) => {
        if (!seenOn(post.account, kind)) return;
        const came = did.get(kind) ?? new Set<number>();
        does.push({
          kind, expected: likely.reduce((sum, { chance, does }) => sum + chance * does[k]!, 0), came: came.size,
          found: came.size > 0 ? both(came, ({ chance, does }) => chance * does[k]!, (person) => selves.get(person)!.acts.kinds.get(kind) ?? 0) : null,
        });
      });
    }
    for (const { metric, age, guess: held, actual, growth } of answer.numbers) {
      const [expected, beyond] = [under(held, 0.5), above(held, actual)];
      const mine = JSON.stringify([account, metric]);
      const guess = growth * age + level(usual.has(mine) ? mine : JSON.stringify([post.channel, metric]), growth);
      numbers.push({
        channel: post.channel, metric, world: Math.abs(actual - expected), guess: Math.abs(actual - guess),
        inside: beyond >= (1 - SURE) / 2 && beyond <= (1 + SURE) / 2,
      });
      // Two posts are compared as if read at the same age.
      const aged = growth * age;
      into(asked, `${account} ${metric}`, { metric, at: post.postedAt, expected: expected - aged, actual: actual - aged });
    }
  }
  for (const [key, list] of asked) {
    const channel = facts.accounts[Number(key.split(" ")[0])]!.channel;
    for (let i = 1; i < list.length; i++) {
      const [a, b] = [list[i - 1]!, list[i]!];
      if (a.actual === b.actual || a.expected === b.expected) continue;
      pairs.push({
        channel, metric: a.metric, right: (a.actual > b.actual) === (a.expected > b.expected) ? 1 : 0,
      });
    }
  }
  return stretch;
}

/** All parts together, and each in turn. */
export function summedUp(parts: (Stretch | null)[]): Score {
  const stretches = parts.filter((part) => part !== null);
  return {
    ...marks({
      who: stretches.flatMap(({ who }) => who), people: stretches.flatMap(({ people }) => people), does: stretches.flatMap(({ does }) => does),
      numbers: stretches.flatMap(({ numbers }) => numbers), pairs: stretches.flatMap(({ pairs }) => pairs),
    }),
    over: stretches.map(({ from, learned, ...rows }) => ({ from, learned, ...marks(rows) })),
  };
}

function marks({ who, people, does, numbers, pairs }: Rows): Marks {
  const each = <T extends { channel: string; metric: string }>(rows: T[]) =>
    [...Map.groupBy(rows, ({ channel, metric }) => JSON.stringify([channel, metric])).values()];
  return {
    who: {
      posts: who.length, world: mean(who.map((x) => x.world)), guess: mean(who.map((x) => x.guess)),
      expected: mean(people.map((x) => x.expected)), came: mean(people.map((x) => x.came)),
    },
    does: [...Map.groupBy(does, ({ kind }) => kind)].map(([kind, list]) => {
      const found = list.flatMap((row) => row.found ?? []);
      return { kind, posts: found.length, world: mean(found.map((x) => x.world)), guess: mean(found.map((x) => x.guess)), expected: mean(list.map((x) => x.expected)), came: mean(list.map((x) => x.came)) };
    }),
    numbers: each(numbers).map((list) => ({
      channel: list[0]!.channel, metric: list[0]!.metric, posts: list.length,
      world: Math.exp(mean(list.map((x) => x.world))), guess: Math.exp(mean(list.map((x) => x.guess))),
      inRange: mean(list.map((x) => (x.inside ? 1 : 0))),
    })),
    pairs: each(pairs).map((list) => ({
      channel: list[0]!.channel, metric: list[0]!.metric, pairs: list.length, world: mean(list.map((x) => x.right)),
    })),
  };
}
