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
import { FINE } from "./fine.ts";
import type { Traits } from "./raw.ts";
import { cholesky, descend, dot, forward, mean, normal, random, solve, someOf, SURE, tail } from "./solve.ts";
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
  /** What `describe` tells that ever was anything but nothing, and how far each of all it tells may matter. */
  seen: Int32Array;
  matters: Float64Array;
  size: number;
  spread: { account: number; post: number; noise: number; circumstances: number; told: number; words: number };
  /** How far accounts, posts and readings may well spread instead, each of these as likely as the next: many and near where much was seen, far apart where little was. */
  plausible: { account: number; post: number; noise: number }[];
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

/** Null while there is no second post to hold the first against. */
export function fitTotals({ facts, features }: Context, all: Map<number, Sketch>, channel: string, metric: string): Totals | null {
  const having = facts.posts.flatMap((post, i) => (post.channel === channel && post.postedAt !== null && post.numbers.has(metric) ? [i] : []));
  if (having.length < 2) return null;
  const accountsHaving = new Set(having.map((i) => facts.posts[i]!.account));
  // Where a single account has this number there are no others to tell it apart
  // from: it is itself what is usual, and nothing can be said about anyone else.
  const only = accountsHaving.size === 1 ? facts.posts[having[0]!]!.account : null;
  // What is the account's is told from what is the post's by those who have it
  // more than once. Where nobody does, the two are one, and just as well known.
  const again = only === null && having.length > accountsHaving.size;
  const used = having.map((i) => facts.posts[i]!);

  const sketches = having.map((i) => all.get(i)!);
  const parents = sketches.map((sketch) => answered(metric, sketch));
  const layout: Layout = {
    metric,
    answered: { size: mean(parents.flatMap(({ size }) => size ?? [])), wait: mean(parents.flatMap(({ wait }) => wait ?? [])) },
    gap: mean(sketches.flatMap((sketch) => gapOf(sketch) ?? [])),
    length: mean(sketches.flatMap(({ text }) => (text === null ? [] : [lengthOf(text)]))),
    told: features.map(({ word }, i) => (word ? 0 : mean(sketches.flatMap(({ told }) => told[i] ?? [])))),
  };

  const collapsed: Collapsed[] = used.map((post, i) => {
    const c: Collapsed = { account: post.account, row: describe(layout, facts, sketches[i]!, 0), n: 0, a1: 0, a2: 0, y1: 0, y2: 0, ay: 0 };
    for (const { at, value } of post.numbers.get(metric)!) {
      const [age, y] = [ageOf(at, post.postedAt!), Math.log1p(value)];
      c.n += 1; c.a1 += age; c.a2 += age * age; c.y1 += y; c.y2 += y * y; c.ay += age * y;
    }
    return c;
  });
  // What nobody was ever told of has nothing to say yet, and is left out of the sums.
  const full = collapsed[0]!.row.length;
  const [words, last] = [full - 2 - TEXT_SIZE, full - 1];
  const told = words - layout.told.length;
  const seen = Int32Array.from([...collapsed[0]!.row.keys()].filter((i) => i === last || collapsed.some(({ row }) => row[i] !== 0)));
  for (const each of collapsed) each.row = seen.length === full ? each.row : Float64Array.from(seen, (i) => each.row[i]!);
  const size = seen.length;
  // People: the number moves with them about one for one, or less.
  const spreadOf = (i: number, circumstances: number, toldSpread: number, wordSpread: number) => (i < told ? circumstances : i < words ? toldSpread : i < full - 2 ? wordSpread : 1);

  const withPrior = (m: Float64Array, circumstances: number, toldSpread: number, wordSpread: number) => {
    const all = m.slice();
    let logPrior = 0;
    for (let i = 1; i < size - 1; i++) {
      const spread = spreadOf(seen[i]!, circumstances, toldSpread, wordSpread);
      all[i * size + i]! += 1 / spread;
      logPrior += Math.log(spread);
    }
    return { factor: cholesky(all, size), logPrior };
  };

  // How far things spread is told well enough by some of it; what the posts then say is worked out from all of them.
  const some = summed(someOf([...Map.groupBy(collapsed, ({ account }) => account).values()], FINE.spread), size);

  const usual = collapsed.map(({ y1, n }) => y1 / n);
  const middle = mean(usual);
  const start = Math.log(mean(usual.map((y) => (y - middle) ** 2)) || 1);
  const kept = new Map<string, ReturnType<typeof some>>();
  const cost = (x: number[]) => {
    // Where no number ever moved, the likeliest spread is nothing at all; this is
    // as near to nothing as arithmetic can still work with.
    if (Math.min(...x) < start - 15) return Infinity;
    const [free, post, noise, circumstances, toldSpread, wordSpread] = x.map((value) => Math.exp(value)) as [number, number, number, number, number, number];
    const account = again ? free : 0;
    const name = `${account},${post},${noise}`;
    if (!kept.has(name)) kept.set(name, some(account, post, noise));
    const { m, b, yy, logDet } = kept.get(name)!;
    const { factor, logPrior } = withPrior(m, circumstances, toldSpread, wordSpread);
    let logFactor = 0;
    for (let i = 0; i < size; i++) logFactor += 2 * Math.log(factor[i * size + i]!);
    const fitted = forward(factor, size, b);
    return logDet + logPrior + logFactor + yy - dot(fitted, fitted);
  };
  let likeliest = descend(cost, [start, start, start - 2, start - 4, start - 4, start - 4]);
  // That circumstances matter at all is only taken for true where it foretells better than luck would; else a few posts would seem to prove that mornings are better.
  for (const dim of [3, 4, 5]) {
    const nothing = likeliest.map((value, i) => (i === dim ? start - 15 : value));
    const rest = (fine: number, start: number[]) => { const found = descend((x) => cost(nothing.map((value, i) => (i < 3 ? x[i]! : value))), start.slice(0, 3), 0.01, fine); return nothing.map((value, i) => found[i] ?? value); };
    const without = rest(0.5, nothing);
    if (tail(Math.sqrt(Math.max(cost(without) - cost(likeliest), 0))) >= 1 - SURE) likeliest = rest(0.125, without);
  }
  const best = likeliest.map((value) => Math.exp(value));
  const [free, post, noise, circumstances, toldSpread, wordSpread] = best as [number, number, number, number, number, number];
  const account = again ? free : 0;
  const { m, b, accounts } = summed(collapsed, size)(account, post, noise);
  const { factor } = withPrior(m, circumstances, toldSpread, wordSpread);
  return {
    layout, seen, size, factor, accounts,
    matters: Float64Array.from({ length: full }, (_, i) => spreadOf(i, circumstances, toldSpread, wordSpread)),
    effects: solve(factor, size, b),
    spread: { account, post, noise, circumstances, told: toldSpread, words: wordSpread },
    plausible: plausibleSpreads(cost, likeliest, start).map(([account, post, noise]) => ({ account: again ? account! : 0, post: post!, noise: noise! })),
    // A text vector has length one, so this is the spread of its effect.
    wordsMatter: Math.exp(Math.sqrt(wordSpread)),
    posts: used.length,
    only,
  };
}

/**
 * From few accounts or posts nobody can say how far they spread: the likeliest
 * is only a guess, and most often too small a one. So a walk is taken through
 * all that make what was seen about as likely, staying longer where it is
 * likelier (Metropolis). That a spread is many times larger than all that was
 * seen is held to be unlikely beforehand (a half-Cauchy on the scale of what was
 * seen, after Gelman).
 */
function plausibleSpreads(cost: (x: number[]) => number, likeliest: number[], scale: number): number[][] {
  const unlikely = (x: number[]) => cost(x) / 2 - x.reduce((sum, log, i) => (i < 3 ? sum + log / 2 - Math.log1p(Math.exp(log - scale)) : sum), 0);
  const next = random(1);
  let here = likeliest;
  let now = unlikely(here);
  return Array.from({ length: FINE.plausible }, (_, round) => {
    for (let dim = 0; dim < 3; dim++) {
      // Long steps where little is known, short ones where much is.
      const there = here.map((value, i) => (i === dim ? value + [2, 0.5, 0.1][round % 3]! * normal(next) : value));
      const then = unlikely(there);
      if (Math.log(1 - next()) < now - then) [here, now] = [there, then];
    }
    return here.slice(0, 3).map((value) => Math.exp(value));
  });
}

/**
 * Expected log(1 + value) of each post. `together`: how the errors of what was
 * learned from all move together. `apart`: how unsure its account is, where
 * accounts spread so far; `wider`: how many times more unsure what was learned
 * is where posts spread so far. The rest is the luck of a single post and reading.
 */
export function forecast(totals: Totals, facts: Facts, asked: { sketch: Sketch; age: number }[]) {
  const { seen, matters, size, spread, factor, effects, accounts, layout } = totals;
  const known = new Set(seen);
  const rows = asked.map(({ sketch, age }) => {
    const all = describe(layout, facts, sketch, age);
    const row = Float64Array.from(seen, (i) => all[i]!);
    const sums = accounts.get(sketch.account);
    const one = sums?.one ?? 0;
    const left = spread.account / (1 + spread.account * one);
    const mean = dot(row, effects) + (sums ? left * (sums.y - dot(sums.t, effects)) : 0);
    const unsure = sums ? row.map((value, i) => value - left * sums.t[i]!) : row;
    return { account: sketch.account, mean, apart: (account: number) => account / (1 + account * one), half: forward(factor, size, unsure), fresh: all.map((value, i) => (known.has(i) ? 0 : value * Math.sqrt(matters[i]!))) };
  });
  const n = rows.length;
  const together = new Float64Array(n * n);
  rows.forEach((a, i) => rows.forEach((b, j) => (together[i * n + j] = dot(a.half, b.half) + dot(a.fresh, b.fresh))));
  const own = spread.post + spread.noise;
  return {
    means: rows.map(({ mean }) => mean), together, apart: rows.map(({ apart }) => apart),
    // What was learned from all is as unsure as the single posts it was learned from.
    wider: ({ post, noise }: { post: number; noise: number }) => (post + noise) / own,
  };
}

/**
 * One post at some age, on the log scale: what is expected, and how far it may
 * well be off, each of these as likely as the next. What it already did
 * (`readings`) tells how much of it is the post itself.
 */
export function onward(totals: Totals, facts: Facts, sketch: Sketch, readings: Reading[], age: number): { mean: number; spreads: Float64Array } {
  const seen = readings.map(({ at, value }) => ({ sketch, age: ageOf(at, sketch.at), y: Math.log1p(value) }));
  const { means, together, apart, wider } = forecast(totals, facts, [{ sketch, age }, ...seen]);
  const { post, noise } = totals.spread;
  return {
    mean: means[0]! + (post / (noise + seen.length * post)) * seen.reduce((sum, { y }, i) => sum + y - means[i + 1]!, 0),
    spreads: Float64Array.from(totals.plausible, ({ account, post, noise }) => Math.sqrt(together[0]! * wider({ post, noise }) + apart[0]!(account) + (post * noise) / (noise + seen.length * post) + noise)),
  };
}
