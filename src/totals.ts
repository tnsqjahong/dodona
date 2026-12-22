// How large a number (views, likes, ...) gets: one equation per channel and metric.
//
//   log(1 + value) = account + post + age + people + circumstances + words + noise
//
// People: how much more than usual the post moves those known by name. What
// moves people moves the number, by as much as it did before.
// Account, post, circumstances and words each vary around zero with a spread
// the data itself decides (marginal likelihood). An account seen little is
// therefore pulled toward the average account, and words that make no
// difference are pulled to no difference.
import type { Facts, Post } from "./facts.ts";
import { cholesky, descend, dot, forward, solve } from "./solve.ts";
import { TEXT_SIZE, textVector } from "./text.ts";

const HOUR = 3_600_000;

/** What is known about a post before anyone reacts to it. */
export type Sketch = {
  account: number;
  text: string | null;
  format: string | null;
  reply: boolean;
  quote: boolean;
  /** Hours since this account's previous post; null when there is none known. */
  gap: number | null;
  /** How much more than usual it moves the people known by name (`liftOf`); 0 when that is unknown. */
  lift: number;
};

export const ageOf = (at: number, postedAt: number) => Math.log(Math.max(at - postedAt, HOUR / 60) / HOUR);

/** Log values are taken from their middle, so that "usual" is 0. */
type Layout = { formats: string[]; gap: number; about: { metric: string; middle: number }[] };

type AccountSums = { one: number; y: number; t: Float64Array };

export type Totals = {
  layout: Layout;
  size: number;
  spread: { account: number; post: number; noise: number; circumstances: number; words: number };
  factor: Float64Array;
  effects: Float64Array;
  accounts: Map<number, AccountSums>;
  /** How much the words of a post move its number, as a typical multiple. */
  wordsMatter: number;
  posts: number;
};

export function previousPosts(facts: Facts): Map<number, number[]> {
  const times = new Map<number, number[]>();
  for (const post of facts.posts) {
    if (post.postedAt === null) continue;
    if (!times.has(post.account)) times.set(post.account, []);
    times.get(post.account)!.push(post.postedAt);
  }
  for (const list of times.values()) list.sort((a, b) => a - b);
  return times;
}

export function gapBefore(times: number[] | undefined, at: number): number | null {
  let last: number | null = null;
  for (const time of times ?? []) {
    if (time >= at) break;
    last = time;
  }
  return last === null ? null : (at - last) / HOUR;
}

export function sketchOf(post: Post, times: Map<number, number[]>, lift: number): Sketch {
  return {
    account: post.account, text: post.text, format: post.format,
    reply: post.replyTo !== null, quote: post.quoteOf !== null,
    gap: gapBefore(times.get(post.account), post.postedAt!), lift,
  };
}

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / (values.length || 1);

const latest = (facts: Facts, account: number, metric: string) => facts.accounts[account]!.numbers.get(metric)?.at(-1)?.value;

/** The intercept, circumstances, words, people, and age last. */
function describe(layout: Layout, facts: Facts, sketch: Sketch, age: number): Float64Array {
  const circumstances = [
    ...layout.formats.map((format) => (sketch.format === format ? 1 : 0)),
    sketch.reply ? 1 : 0,
    sketch.quote ? 1 : 0,
    sketch.gap === null ? 0 : 1,
    sketch.gap === null ? 0 : Math.log1p(sketch.gap) - layout.gap,
    ...layout.about.flatMap(({ metric, middle }) => {
      const value = latest(facts, sketch.account, metric);
      return value === undefined ? [0, 0] : [1, Math.log1p(value) - middle];
    }),
  ];
  const row = new Float64Array(1 + circumstances.length + TEXT_SIZE + 2);
  row[0] = 1;
  row.set(circumstances, 1);
  if (sketch.text !== null) row.set(textVector(sketch.text), 1 + circumstances.length);
  row[row.length - 2] = sketch.lift;
  row[row.length - 1] = age;
  return row;
}

type Collapsed = { account: number; row: Float64Array; n: number; a1: number; a2: number; y1: number; y2: number; ay: number };

/** Null when the data cannot tell accounts, posts and time apart yet. */
export function fitTotals(facts: Facts, lifts: Map<number, number>, channel: string, metric: string): Totals | null {
  const times = previousPosts(facts);
  const indexes = facts.posts.flatMap((post, i) =>
    (post.channel === channel && post.postedAt !== null && post.numbers.has(metric) ? [i] : []));
  const used = indexes.map((i) => facts.posts[i]!);
  const perAccount = new Map<number, number>();
  for (const post of used) perAccount.set(post.account, (perAccount.get(post.account) ?? 0) + 1);
  if ([...perAccount.values()].filter((n) => n > 1).length < 2) return null;

  const sketches = used.map((post, i) => sketchOf(post, times, lifts.get(indexes[i]!) ?? 0));
  const metrics = new Set([...perAccount.keys()].flatMap((account) => [...facts.accounts[account]!.numbers.keys()]));
  const layout: Layout = {
    formats: [...new Set(used.flatMap((post) => post.format ?? []))].sort(),
    gap: mean(sketches.flatMap(({ gap }) => (gap === null ? [] : [Math.log1p(gap)]))),
    about: [...metrics].sort().map((name) => ({
      metric: name,
      middle: mean([...perAccount.keys()].flatMap((account) => {
        const value = latest(facts, account, name);
        return value === undefined ? [] : [Math.log1p(value)];
      })),
    })),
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

  // Everything the likelihood needs for given account, post and noise spreads.
  const gather = (account: number, post: number, noise: number) => {
    const m = new Float64Array(size * size);
    const b = new Float64Array(size);
    const accounts = new Map<number, AccountSums>();
    let [yy, logDet] = [0, 0];
    const last = size - 1;
    for (const { account: of, row, n, a1, a2, y1, y2, ay } of collapsed) {
      const total = noise + n * post;
      const k = post / total;
      const [one, oneAge, oneY] = [n / total, a1 / total, y1 / total];
      logDet += (n - 1) * Math.log(noise) + Math.log(total);
      yy += (y2 - k * y1 * y1) / noise;
      if (!accounts.has(of)) accounts.set(of, { one: 0, y: 0, t: new Float64Array(size) });
      const sums = accounts.get(of)!;
      sums.one += one;
      sums.y += oneY;
      sums.t[last]! += oneAge;
      for (let i = 0; i < last; i++) {
        const value = row[i]!;
        if (value === 0) continue;
        sums.t[i]! += value * one;
        b[i]! += value * oneY;
        m[last * size + i]! += value * oneAge;
        const scaled = value * one;
        for (let j = 0; j <= i; j++) m[i * size + j]! += scaled * row[j]!;
      }
      m[last * size + last]! += (a2 - k * a1 * a1) / noise;
      b[last]! += (ay - k * a1 * y1) / noise;
    }
    for (const { one, y, t } of accounts.values()) {
      const shrink = account / (1 + account * one);
      logDet += Math.log(1 + account * one);
      yy -= shrink * y * y;
      for (let i = 0; i < size; i++) {
        if (t[i] === 0) continue;
        b[i]! -= shrink * t[i]! * y;
        for (let j = 0; j <= i; j++) m[i * size + j]! -= shrink * t[i]! * t[j]!;
      }
    }
    return { m, b, yy, logDet, accounts };
  };
  const withPrior = (m: Float64Array, circumstances: number, wordSpread: number) => {
    const full = m.slice();
    let logPrior = 0;
    for (let i = 1; i < size - 1; i++) {
      // People: the number moves with them about one for one, or less.
      const spread = i < words ? circumstances : i < size - 2 ? wordSpread : 1;
      full[i * size + i]! += 1 / spread;
      logPrior += Math.log(spread);
    }
    return { factor: cholesky(full, size), logPrior };
  };

  const usual = collapsed.map(({ y1, n }) => y1 / n);
  const start = Math.log(mean(usual.map((y) => (y - mean(usual)) ** 2)) || 1);
  const kept = new Map<string, ReturnType<typeof gather>>();
  const cost = (x: number[]) => {
    // Where no number ever moved, the likeliest spread is nothing at all; this is
    // as near to nothing as arithmetic can still work with.
    if (Math.min(...x) < start - 15) return Infinity;
    const [account, post, noise, circumstances, wordSpread] = x.map((value) => Math.exp(value)) as [number, number, number, number, number];
    const name = `${account},${post},${noise}`;
    if (!kept.has(name)) kept.set(name, gather(account, post, noise));
    const { m, b, yy, logDet } = kept.get(name)!;
    const { factor, logPrior } = withPrior(m, circumstances, wordSpread);
    let logFactor = 0;
    for (let i = 0; i < size; i++) logFactor += 2 * Math.log(factor[i * size + i]!);
    const fitted = forward(factor, size, b);
    return logDet + logPrior + logFactor + yy - dot(fitted, fitted);
  };
  const best = descend(cost, [start, start, start - 2, start - 4, start - 4]).map((value) => Math.exp(value));
  const [account, post, noise, circumstances, wordSpread] = best as [number, number, number, number, number];
  const { m, b, accounts } = gather(account, post, noise);
  const { factor } = withPrior(m, circumstances, wordSpread);
  return {
    layout, size, factor, accounts,
    effects: solve(factor, size, b),
    spread: { account, post, noise, circumstances, words: wordSpread },
    // A text vector has length one, so this is the spread of its effect.
    wordsMatter: Math.exp(Math.sqrt(wordSpread)),
    posts: used.length,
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
