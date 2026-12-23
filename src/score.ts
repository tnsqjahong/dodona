// How right the world is: it is built from the past, asked about posts it has
// not seen, and marked against what then happened. Always next to the simplest
// guess that needs no world.
import { build, type Facts, type Post } from "./facts.ts";
import { FINE } from "./fine.ts";
import { asker } from "./later.ts";
import { learned, type Likely } from "./people.ts";
import { knowable, type Raw } from "./raw.ts";
import { above, mean, someOf, SURE, under } from "./solve.ts";
import { step } from "./stage.ts";
import { ageOf } from "./totals.ts";
import { estimate, type World } from "./world.ts";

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
/** `over`: the same marks one stretch of time after another, each twice as long as the one before, on a world that ends where the stretch begins; and what that world had learned by then. */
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

type Dated = Post & { postedAt: number };
/** What is to be asked: a world that ends at `cut`, about the posts that came after it. `state`: another once so much more came of them that it is worth asking again. */
export type Test = { cut: number; posts: Dated[]; state: string };
/** How many times back it is asked, where nobody says. */
export const TIMES = 4;

/**
 * Each time there were twice as many posts, the world as it was then is asked
 * about all that came until there were twice as many again; the last about all
 * since. So what was asked once stays asked, however much is seen after. `times`:
 * how many such times at most, the last ones.
 */
export function testsOf(all: Facts, times = TIMES): Test[] {
  const dated = all.posts.filter((post): post is Dated => post.postedAt !== null).sort((a, b) => a.seenAt - b.seenAt || a.id.localeCompare(b.id));
  const tests: Test[] = [];
  for (let from = 1; from < dated.length; from *= 2) {
    const posts = dated.slice(from, 2 * from);
    const came = posts.reduce((sum, { numbers, reactors }) => sum + reactors.size + [...numbers.values()].reduce((all, readings) => all + readings.length, 0), posts.length);
    tests.push({ cut: posts[0]!.seenAt - 1, posts, state: `${posts[0]!.id} ${step(came)}` });
  }
  return tests.slice(-times);
}

export function score(raw: Raw, times = TIMES): Score {
  const all = build(knowable(raw));
  return summedUp(testsOf(all, times).map((test) => mark(estimate(build(knowable(raw, test.cut))), all, test)));
}

/** Asks a world that ends at the test's `cut`. `all`: everything there is to know, also what came later. */
export function mark(world: World, all: Facts, { cut, posts: asking }: Test): Stretch {
  const { facts } = world;
  const into = <T>(map: Map<string, T[]>, key: string, value: T) => {
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(value);
  };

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
  const level = (key: string, growth: (age: number) => number) => {
    if (!levels.has(key)) levels.set(key, median(usual.get(key)!.map(({ y, age }) => y - growth(age))));
    return levels.get(key)!;
  };
  const asked = new Map<string, { metric: string; at: number; expected: number; actual: number }[]>();

  // Enough of them to tell; each account's last ones in a row, so that one can be held against the next.
  const some = new Set(someOf([...Map.groupBy(asking, ({ account }) => account).values()], FINE.marks));
  for (const post of asking.filter((post) => some.has(post))) {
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
      const guess = growth(age) + level(usual.has(mine) ? mine : JSON.stringify([post.channel, metric]), growth);
      numbers.push({
        channel: post.channel, metric, world: Math.abs(actual - expected), guess: Math.abs(actual - guess),
        inside: beyond >= (1 - SURE) / 2 && beyond <= (1 + SURE) / 2,
      });
      // Two posts are compared as if read at the same age.
      const aged = growth(age);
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

/** All stretches together, and each in turn. */
export function summedUp(stretches: Stretch[]): Score {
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
