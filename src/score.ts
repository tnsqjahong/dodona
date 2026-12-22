// How right the world is: it is built from the past, asked about posts it has
// not seen, and marked against what then happened. Always next to the simplest
// guess that needs no world.
import { build, type Post } from "./facts.ts";
import { FINE } from "./fine.ts";
import { asker } from "./later.ts";
import { learned } from "./people.ts";
import { knowable, type Raw } from "./raw.ts";
import { beyond, mean, someOf, SURE } from "./solve.ts";
import { ageOf } from "./totals.ts";
import { estimate } from "./world.ts";

export type Marks = {
  /**
   * Of the known people who reacted, the share found among as many guesses.
   * `guess`: those who react most often. `expected` and `came`: known people per post.
   */
  who: { posts: number; world: number; guess: number; expected: number; came: number };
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
  numbers: { channel: string; metric: string; world: number; guess: number; inside: boolean }[];
  pairs: { channel: string; metric: string; right: number }[];
};

const median = (values: number[]) => {
  const sorted = values.toSorted((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half]! : (sorted[half - 1]! + sorted[half]!) / 2;
};

/** Splits posts into `parts` by when they were first seen; each part after the first is asked of a world that ends before it. */
export function score(raw: Raw, parts = 5): Score {
  const all = build(knowable(raw, Infinity));
  const dated = all.posts.filter((post): post is Post & { postedAt: number } => post.postedAt !== null)
    .sort((a, b) => a.seenAt - b.seenAt);
  const stretches: (Rows & { from: string; learned: ReturnType<typeof learned> | null })[] = [];
  const into = <T>(map: Map<string, T[]>, key: string, value: T) => {
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(value);
  };

  for (let part = 1; part < parts; part++) {
    const [from, to] = [Math.floor((part * dated.length) / parts), Math.floor(((part + 1) * dated.length) / parts)];
    if (from === 0 || from >= to) continue;
    const cut = dated[from]!.seenAt - 1;
    const facts = build(knowable(raw, cut));
    const world = estimate(facts);
    const stretch = { from: new Date(cut).toISOString(), learned: world.people && learned(world.people), who: [], people: [], numbers: [], pairs: [] } as (typeof stretches)[number];
    stretches.push(stretch);
    const { who, people, numbers, pairs } = stretch;
    const ask = asker(world, all);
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
      const { account, likely, reacted } = answer;
      if (likely && post.reactors.size > 0) {
        people.push({ expected: likely.reduce((sum, { chance }) => sum + chance, 0), came: reacted.size });
      }
      if (world.people && likely && reacted.size > 0) {
        const found = (order: number[]) => order.slice(0, reacted.size).filter((person) => reacted.has(person)).length / reacted.size;
        const { selves } = world.people.memory;
        const often = likely.map(({ person }) => ({ person, times: selves.get(person)!.channels.get(post.channel)!.reacted }))
          .sort((a, b) => b.times - a.times || a.person - b.person);
        who.push({
          world: found(likely.map(({ person }) => person)),
          guess: found(often.map(({ person }) => person)),
        });
      }
      for (const { metric, age, mean: expected, spreads, actual, growth } of answer.numbers) {
        const mine = JSON.stringify([account, metric]);
        const guess = growth * age + level(usual.has(mine) ? mine : JSON.stringify([post.channel, metric]), growth);
        numbers.push({
          channel: post.channel, metric, world: Math.abs(actual - expected), guess: Math.abs(actual - guess),
          inside: 2 * beyond(spreads, Math.abs(actual - expected)) >= 1 - SURE,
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
  }
  return {
    ...marks({
      who: stretches.flatMap(({ who }) => who), people: stretches.flatMap(({ people }) => people),
      numbers: stretches.flatMap(({ numbers }) => numbers), pairs: stretches.flatMap(({ pairs }) => pairs),
    }),
    over: stretches.map(({ from, learned, ...rows }) => ({ from, learned, ...marks(rows) })),
  };
}

function marks({ who, people, numbers, pairs }: Rows): Marks {
  const each = <T extends { channel: string; metric: string }>(rows: T[]) =>
    [...Map.groupBy(rows, ({ channel, metric }) => JSON.stringify([channel, metric])).values()];
  return {
    who: {
      posts: who.length, world: mean(who.map((x) => x.world)), guess: mean(who.map((x) => x.guess)),
      expected: mean(people.map((x) => x.expected)), came: mean(people.map((x) => x.came)),
    },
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
