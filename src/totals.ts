// How large a number (views, likes, ...) gets: one equation per channel and metric.
//
//   log(1 + value) = account + post + age + people + circumstances + words + noise
//
// Circumstances are whether it answers or quotes, how long it is, the hour and the
// weekday, how things have drifted since, how long the account was silent and
// how much this repeats what it said last, how much like it others have lately
// said, and for an answer how large the answered post was and how long it had
// been up; and then whatever else the data tells of posts, accounts and the
// world (features.ts).
//
// People: how much more than usual the post moves those known by name. What
// moves people moves the number, by as much as it did before.
// Account, post, circumstances, what else is told, and words each vary around zero with a spread
// the data itself decides (marginal likelihood). An account seen little is
// therefore pulled toward the average account, and words that make no
// difference are pulled to no difference.
import type { Air } from "./air.ts";
import { lastBefore, type Facts, type Post, type Reading, type Said } from "./facts.ts";
import type { Feature } from "./features.ts";
import type { Traits } from "./raw.ts";
import { cholesky, descend, dot, forward, mean, solve, someOf } from "./solve.ts";
import { TEXT_SIZE, textVector } from "./text.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** What there is to go by besides the post itself. */
export type Context = {
  facts: Facts;
  /** Account -> all it said, oldest first. */
  said: Map<number, Said[]>;
  air: Air;
  /** Whatever else the data tells, each a variable of its own. */
  features: Feature[];
};

/** What is known about a post before anyone reacts to it. */
export type Sketch = {
  account: number;
  at: number;
  text: string | null;
  /** Its text as numbers. */
  words: Float64Array | null;
  reply: boolean;
  quote: boolean;
  /** The post it answers, as far as that was seen. */
  answers: Post | null;
  /** This account's previous post; null when there is none known. */
  last: Said | null;
  /** How much this repeats what the account said last, from 0 to 1. */
  again: number;
  /** How much like it others have lately said (`airOf`). */
  air: number[];
  told: (number | null)[];
  /** How much more than usual it moves the people known by name (`liftOf`); 0 when that is unknown. */
  lift: number;
};
/** A post, or a draft, before it is sketched. */
export type Meant = Pick<Sketch, "account" | "at" | "text" | "reply" | "quote" | "answers"> & { channel: string; format: string | null; traits: Traits };

export function sketchOf({ said, air, features }: Context, { channel, format, traits, ...post }: Meant, lift: number): Sketch {
  const { account, at, text } = post;
  const words = text === null ? null : textVector(text);
  const last = lastBefore(said.get(account), at);
  return {
    ...post, words, lift, last, again: words && last?.text != null ? dot(words, textVector(last.text)) : 0, air: air(channel, account, at, words),
    told: features.map(({ read }) => read({ at, channel, account, format, traits, person: null })),
  };
}

export const ageOf = (at: number, postedAt: number) => Math.log(Math.max(at - postedAt, HOUR / 60) / HOUR);

/** Log values are taken from their middle, so that "usual" is 0. */
type Layout = { metric: string; gap: number; length: number; answered: { size: number; wait: number }; told: number[] };

type AccountSums = { one: number; y: number; t: Float64Array };

export type Totals = {
  layout: Layout;
  size: number;
  spread: { account: number; post: number; noise: number; circumstances: number; told: number; words: number };
  factor: Float64Array;
  effects: Float64Array;
  accounts: Map<number, AccountSums>;
  /** How much the words of a post move its number, as a typical multiple. */
  wordsMatter: number;
  posts: number;
  /** Set when only this account has the number at all; the equation then speaks of no other. */
  only: number | null;
};

const lengthOf = (text: string) => Math.log1p([...text].length);

/** Hours of silence before it, on the log scale. */
const gapOf = ({ at, last }: Sketch) => (last === null ? null : Math.log1p((at - last.at) / HOUR));

/** How large the answered post was when the answer came, if it was read by then, and how long it had been up. */
function answered(metric: string, { answers, at }: Sketch): { size: number | null; wait: number | null } {
  const read = answers?.numbers.get(metric)?.findLast((reading) => reading.at <= at);
  return {
    size: read ? Math.log1p(read.value) : null,
    wait: answers?.postedAt == null ? null : Math.log1p(Math.max(at - answers.postedAt, 0) / HOUR),
  };
}

/** The intercept, circumstances, whatever else was told, words, people, and age last. */
function describe(layout: Layout, facts: Facts, sketch: Sketch, age: number): Float64Array {
  const { size, wait } = answered(layout.metric, sketch);
  const { words } = sketch;
  const gap = gapOf(sketch);
  const columns = [
    sketch.text === null ? 0 : lengthOf(sketch.text) - layout.length,
    ...[DAY, 7 * DAY].flatMap((round) => [Math.cos((2 * Math.PI * (sketch.at % round)) / round), Math.sin((2 * Math.PI * (sketch.at % round)) / round)]),
    // In months, back from now.
    (sketch.at - facts.at) / (30 * DAY),
    sketch.reply ? 1 : 0,
    sketch.quote ? 1 : 0,
    gap === null ? 0 : 1,
    gap === null ? 0 : gap - layout.gap,
    sketch.again,
    ...sketch.air,
    size === null ? 0 : 1,
    size === null ? 0 : size - layout.answered.size,
    wait === null ? 0 : wait - layout.answered.wait,
    ...sketch.told.map((value, i) => (value === null ? 0 : value - layout.told[i]!)),
  ];
  const row = new Float64Array(1 + columns.length + TEXT_SIZE + 2);
  row[0] = 1;
  row.set(columns, 1);
  if (words) row.set(words, 1 + columns.length);
  row[row.length - 2] = sketch.lift;
  row[row.length - 1] = age;
  return row;
}

/** Posts enough to tell how far accounts, posts and readings spread. */
const ENOUGH = 2_000;

type Collapsed = { account: number; row: Float64Array; n: number; a1: number; a2: number; y1: number; y2: number; ay: number };

/** Every post whose hour is known, as it was before anyone reacted to it. `lifts`: post -> how much more than usual it moved the people known by name. */
export const sketchesOf = (context: Context, lifts: Map<number, number>): Map<number, Sketch> => new Map(context.facts.posts.flatMap((post, i) => (post.postedAt === null ? [] : [[i, sketchOf(context, {
  account: post.account, channel: post.channel, at: post.postedAt, text: post.text, format: post.format, traits: post.traits,
  reply: post.replyTo !== null, quote: post.quoteOf !== null, answers: post.replyTo === null ? null : context.facts.posts[post.replyTo]!,
}, lifts.get(i) ?? 0)] as const])));

/**
 * Everything the likelihood needs for given account, post and noise spreads.
 * Those only decide how much a post counts, by how often it was read; so posts
 * read equally often are added up once, whatever the spreads.
 */
function summed(from: Collapsed[], size: number) {
  const last = size - 1;
  const alike = new Map([...Map.groupBy(from, ({ n }) => n)].map(([n, rows]) => {
    const all = { count: rows.length, xx: new Float64Array(size * size), xy: new Float64Array(size), xa: new Float64Array(size), yy: 0, aa: 0, ay: 0 };
    for (const { row, a1, y1 } of rows) {
      const filled = [...row.keys()].filter((i) => row[i] !== 0);
      for (const i of filled) {
        const value = row[i]!;
        all.xy[i]! += value * y1;
        all.xa[i]! += value * a1;
        for (const j of filled) {
          if (j > i) break;
          all.xx[i * size + j]! += value * row[j]!;
        }
      }
      all.yy += y1 * y1; all.aa += a1 * a1; all.ay += a1 * y1;
    }
    return [n, all];
  }));
  const theirs = new Map([...Map.groupBy(from, ({ account }) => account)].map(([account, mine]) => [account, [...Map.groupBy(mine, ({ n }) => n)].map(([n, rows]) => {
    const x = new Float64Array(size);
    for (const { row } of rows) row.forEach((value, i) => (x[i]! += value));
    return { n, count: rows.length, x, y1: rows.reduce((sum, { y1 }) => sum + y1, 0), a1: rows.reduce((sum, { a1 }) => sum + a1, 0) };
  })]));
  const [y2, a2, ay] = [from.reduce((sum, row) => sum + row.y2, 0), from.reduce((sum, row) => sum + row.a2, 0), from.reduce((sum, row) => sum + row.ay, 0)];

  return (account: number, post: number, noise: number) => {
    const m = new Float64Array(size * size);
    const b = new Float64Array(size);
    const accounts = new Map<number, AccountSums>();
    let [yy, logDet] = [y2 / noise, 0];
    m[last * size + last] = a2 / noise;
    b[last] = ay / noise;
    for (const [n, each] of alike) {
      const total = noise + n * post;
      const k = post / total / noise;
      logDet += each.count * ((n - 1) * Math.log(noise) + Math.log(total));
      yy -= k * each.yy;
      m[last * size + last]! -= k * each.aa;
      b[last]! -= k * each.ay;
      for (let i = 0; i < last; i++) {
        b[i]! += each.xy[i]! / total;
        m[last * size + i]! += each.xa[i]! / total;
        for (let j = 0; j <= i; j++) m[i * size + j]! += (n / total) * each.xx[i * size + j]!;
      }
    }
    for (const [who, readings] of theirs) {
      const sums: AccountSums = { one: 0, y: 0, t: new Float64Array(size) };
      for (const { n, count, x, y1, a1 } of readings) {
        const total = noise + n * post;
        sums.one += (count * n) / total;
        sums.y += y1 / total;
        for (let i = 0; i < last; i++) sums.t[i]! += (n / total) * x[i]!;
        sums.t[last]! += a1 / total;
      }
      accounts.set(who, sums);
      const { one, y, t } = sums;
      const shrink = account / (1 + account * one);
      logDet += Math.log(1 + account * one);
      yy -= shrink * y * y;
      for (let i = 0; i < size; i++) {
        if (t[i] === 0) continue;
        const pull = shrink * t[i]!;
        b[i]! -= pull * y;
        for (let j = 0; j <= i; j++) m[i * size + j]! -= pull * t[j]!;
      }
    }
    return { m, b, yy, logDet, accounts };
  };
}

/** Null when the data cannot tell accounts, posts and time apart yet. */
export function fitTotals(facts: Facts, all: Map<number, Sketch>, channel: string, metric: string): Totals | null {
  const having = facts.posts.flatMap((post, i) => (post.channel === channel && post.postedAt !== null && post.numbers.has(metric) ? [i] : []));
  const times = Map.groupBy(having, (i) => facts.posts[i]!.account);
  // Where a single account has this number more than once there are no others to
  // tell it apart from: it is itself what is usual, and nothing can be said about
  // anyone else.
  const telling = [...times].filter(([, mine]) => mine.length > 1);
  if (telling.length === 0) return null;
  const only = telling.length === 1 ? telling[0]![0] : null;
  const indexes = only === null ? having : times.get(only)!;
  const used = indexes.map((i) => facts.posts[i]!);
  const perAccount = new Map([...times].map(([account, mine]) => [account, mine.length]));

  const sketches = indexes.map((i) => all.get(i)!);
  const parents = sketches.map((sketch) => answered(metric, sketch));
  const layout: Layout = {
    metric,
    answered: { size: mean(parents.flatMap(({ size }) => size ?? [])), wait: mean(parents.flatMap(({ wait }) => wait ?? [])) },
    gap: mean(sketches.flatMap((sketch) => gapOf(sketch) ?? [])),
    length: mean(sketches.flatMap(({ text }) => (text === null ? [] : [lengthOf(text)]))),
    told: sketches[0]!.told.map((_, i) => mean(sketches.flatMap(({ told }) => told[i] ?? []))),
  };

  const collapsed: Collapsed[] = used.map((post, i) => {
    const c: Collapsed = { account: post.account, row: describe(layout, facts, sketches[i]!, 0), n: 0, a1: 0, a2: 0, y1: 0, y2: 0, ay: 0 };
    for (const { at, value } of post.numbers.get(metric)!) {
      const [age, y] = [ageOf(at, post.postedAt!), Math.log1p(value)];
      c.n += 1; c.a1 += age; c.a2 += age * age; c.y1 += y; c.y2 += y * y; c.ay += age * y;
    }
    return c;
  });
  const size = collapsed[0]!.row.length;
  const words = size - 2 - TEXT_SIZE;
  const told = words - layout.told.length;

  const withPrior = (m: Float64Array, circumstances: number, toldSpread: number, wordSpread: number) => {
    const full = m.slice();
    let logPrior = 0;
    for (let i = 1; i < size - 1; i++) {
      // People: the number moves with them about one for one, or less.
      const spread = i < told ? circumstances : i < words ? toldSpread : i < size - 2 ? wordSpread : 1;
      full[i * size + i]! += 1 / spread;
      logPrior += Math.log(spread);
    }
    return { factor: cholesky(full, size), logPrior };
  };

  // How far things spread is told well enough by some of it; what the posts then say is worked out from all of them.
  const some = summed(someOf([...Map.groupBy(collapsed, ({ account }) => account).values()], ENOUGH), size);

  const usual = collapsed.map(({ y1, n }) => y1 / n);
  const middle = mean(usual);
  const start = Math.log(mean(usual.map((y) => (y - middle) ** 2)) || 1);
  const kept = new Map<string, ReturnType<typeof some>>();
  const cost = (x: number[]) => {
    // Where no number ever moved, the likeliest spread is nothing at all; this is
    // as near to nothing as arithmetic can still work with.
    if (Math.min(...x) < start - 15) return Infinity;
    const [free, post, noise, circumstances, toldSpread, wordSpread] = x.map((value) => Math.exp(value)) as [number, number, number, number, number, number];
    const account = only === null ? free : 0;
    const name = `${account},${post},${noise}`;
    if (!kept.has(name)) kept.set(name, some(account, post, noise));
    const { m, b, yy, logDet } = kept.get(name)!;
    const { factor, logPrior } = withPrior(m, circumstances, toldSpread, wordSpread);
    let logFactor = 0;
    for (let i = 0; i < size; i++) logFactor += 2 * Math.log(factor[i * size + i]!);
    const fitted = forward(factor, size, b);
    return logDet + logPrior + logFactor + yy - dot(fitted, fitted);
  };
  const best = descend(cost, [start, start, start - 2, start - 4, start - 4, start - 4]).map((value) => Math.exp(value));
  const [free, post, noise, circumstances, toldSpread, wordSpread] = best as [number, number, number, number, number, number];
  const account = only === null ? free : 0;
  const { m, b, accounts } = summed(collapsed, size)(account, post, noise);
  const { factor } = withPrior(m, circumstances, toldSpread, wordSpread);
  return {
    layout, size, factor, accounts,
    effects: solve(factor, size, b),
    spread: { account, post, noise, circumstances, told: toldSpread, words: wordSpread },
    // A text vector has length one, so this is the spread of its effect.
    wordsMatter: Math.exp(Math.sqrt(wordSpread)),
    posts: used.length,
    only,
  };
}

/**
 * Expected log(1 + value) of each post and how the errors of those expectations
 * move together. `luck` is the spread of one actual post around its expectation.
 */
export function forecast(totals: Totals, facts: Facts, asked: { sketch: Sketch; age: number }[]) {
  const { size, spread, factor, effects, accounts, layout } = totals;
  const rows = asked.map(({ sketch, age }) => {
    const row = describe(layout, facts, sketch, age);
    const sums = accounts.get(sketch.account);
    const left = spread.account / (1 + spread.account * (sums?.one ?? 0));
    const mean = dot(row, effects) + (sums ? left * (sums.y - dot(sums.t, effects)) : 0);
    const unsure = sums ? row.map((value, i) => value - left * sums.t[i]!) : row;
    return { account: sketch.account, mean, left, half: forward(factor, size, unsure) };
  });
  const n = rows.length;
  const covariance = new Float64Array(n * n);
  rows.forEach((a, i) => rows.forEach((b, j) => {
    covariance[i * n + j] = dot(a.half, b.half) + (a.account === b.account ? a.left : 0);
  }));
  return { means: rows.map(({ mean }) => mean), covariance, luck: spread.post + spread.noise };
}

/**
 * One post at a later age, on the log scale, give or take `wide`. What it
 * already did (`readings`) tells how much of it is the post itself.
 */
export function onward(totals: Totals, facts: Facts, sketch: Sketch, readings: Reading[], age: number): { mean: number; wide: number } {
  const seen = readings.map(({ at, value }) => ({ sketch, age: ageOf(at, sketch.at), y: Math.log1p(value) }));
  const { means, covariance } = forecast(totals, facts, [{ sketch, age }, ...seen]);
  const { post, noise } = totals.spread;
  const known = post / (noise + seen.length * post);
  return {
    mean: means[0]! + known * seen.reduce((sum, { y }, i) => sum + y - means[i + 1]!, 0),
    wide: Math.sqrt(covariance[0]! + known * noise + noise),
  };
}
