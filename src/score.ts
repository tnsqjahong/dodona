// How right the world is: it is built from the past, asked about posts it has
// not seen, and marked against what then happened. Always next to the simplest
// guess that needs no world.
import { build, type Post } from "./facts.ts";
import { liftOf, whoReacts } from "./people.ts";
import { knowable, type Raw } from "./raw.ts";
import { mean } from "./solve.ts";
import { ageOf, forecast, gapBefore, previousPosts } from "./totals.ts";
import { estimate } from "./world.ts";

export type Marks = {
  /**
   * Of the known people who reacted, the share found among as many guesses.
   * `guess`: those who react most often. `expected` and `came`: known people per post.
   */
  who: { posts: number; world: number; guess: number; expected: number; came: number };
  /** Typical multiple between forecast and actual. `guess`: the account's usual number, brought to the same age. */
  numbers: { channel: string; metric: string; posts: number; world: number; guess: number; inRange: number }[];
  /** Of two posts by one account, how often the larger was named. A coin gets 0.5. */
  pairs: { channel: string; metric: string; pairs: number; world: number }[];
};
/** `over`: the same marks one stretch of time after another, each on a world that ends where the stretch begins. */
export type Score = Marks & { over: (Marks & { from: string })[] };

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
  const times = previousPosts(all);
  const stretches: (Rows & { from: string })[] = [];
  const into = <T>(map: Map<string, T[]>, key: string, value: T) => map.set(key, [...(map.get(key) ?? []), value]);

  for (let part = 1; part < parts; part++) {
    const [from, to] = [Math.floor((part * dated.length) / parts), Math.floor(((part + 1) * dated.length) / parts)];
    if (from === 0 || from >= to) continue;
    const cut = dated[from]!.seenAt - 1;
    const { who, people, numbers, pairs } = stretches[stretches.push({ from: new Date(cut).toISOString(), who: [], people: [], numbers: [], pairs: [] }) - 1]!;
    const facts = build(knowable(raw, cut));
    const world = estimate(facts);
    const accountHere = new Map(facts.accounts.map((account, i) => [account.id, { account, i }]));
    const personHere = (person: number) => {
      for (const account of all.people[person]!.accounts) {
        const here = accountHere.get(all.accounts[account]!.id)!.account.person;
        if (here >= 0) return here;
      }
      return -1;
    };
    const usual = new Map<string, { y: number; age: number }[]>();
    for (const post of facts.posts) {
      if (post.postedAt === null) continue;
      for (const [metric, readings] of post.numbers) {
        const { at, value } = readings.at(-1)!;
        into(usual, `${post.account} ${metric}`, { y: Math.log1p(value), age: ageOf(at, post.postedAt) });
      }
    }
    const asked = new Map<string, { metric: string; at: number; expected: number; actual: number }[]>();

    for (const post of dated.slice(from, to)) {
      const { account, i } = accountHere.get(all.accounts[post.account]!.id)!;
      if (account.person < 0) continue;

      const crowd = world.people?.memory.channels.get(post.channel)?.people;
      const reacted = new Set([...post.reactors.keys()].map(personHere).filter((person) => crowd?.has(person)));
      const met = { person: account.person, channel: post.channel, at: post.postedAt, text: post.text };
      const likely = world.people && crowd ? whoReacts(world.people, met) : null;
      if (likely && post.reactors.size > 0) {
        people.push({ expected: likely.reduce((sum, { chance }) => sum + chance, 0), came: reacted.size });
      }
      if (world.people && likely && reacted.size > 0) {
        const found = (order: number[]) => order.slice(0, reacted.size).filter((person) => reacted.has(person)).length / reacted.size;
        const { selves } = world.people.memory;
        const often = [...crowd!].filter((person) => person !== account.person)
          .map((person) => ({ person, times: selves.get(person)!.channels.get(post.channel)!.reacted }))
          .sort((a, b) => b.times - a.times || a.person - b.person);
        who.push({
          world: found(likely.map(({ person }) => person)),
          guess: found(often.map(({ person }) => person)),
        });
      }

      for (const [metric, readings] of post.numbers) {
        const model = world.totals(post.channel, metric);
        const own = usual.get(`${i} ${metric}`);
        if (!model || !own) continue;
        const last = readings.at(-1)!;
        const sketch = {
          account: i, text: post.text, format: post.format, reply: post.replyTo !== null, quote: post.quoteOf !== null,
          gap: gapBefore(times.get(post.account), post.postedAt),
          lift: likely?.length ? liftOf(likely) : 0,
        };
        const age = ageOf(last.at, post.postedAt);
        const { means, covariance, luck } = forecast(model, facts, [{ sketch, age }]);
        const actual = Math.log1p(last.value);
        const growth = model.effects.at(-1)!;
        const guess = median(own.map((past) => past.y + growth * (age - past.age)));
        const wide = 1.2816 * Math.sqrt(covariance[0]! + luck);
        numbers.push({
          channel: post.channel, metric, world: Math.abs(actual - means[0]!), guess: Math.abs(actual - guess),
          inside: Math.abs(actual - means[0]!) <= wide,
        });
        // Two posts are compared as if read at the same age.
        const aged = growth * age;
        into(asked, `${i} ${metric}`, { metric, at: post.postedAt, expected: means[0]! - aged, actual: actual - aged });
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
    over: stretches.map(({ from, ...rows }) => ({ from, ...marks(rows) })),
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
