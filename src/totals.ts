// How large a number (views, likes, ...) gets: for each channel and metric
//
//   log(1 + value) = account + people + circumstances + words + age + post + noise
//
// A number is made by people, most of them unknown. Those known by name stand for
// them: whoever is like a known person does as they do. So a number moves with
// how many of the known come, and with who they are, for some have many more
// like them behind them than others; how many is learned for each thing people
// differ by. What an account has of its own is how many unknown there are to
// each one known.
//
// Circumstances are all that is told of the post itself, the same that is told to
// those who are asked who comes (features.ts).
//
// Each group varies around zero with a spread of its own, and how far each may
// spread is not settled: many explanations make what was seen about as likely,
// one laying it to the words, another to who comes, a third to the hour. None of
// them is chosen and none is dropped. A walk goes through them, staying longer
// where it is likelier, and what is foretold is what they say together. The more
// is seen, the fewer still fit, and the nearer they come to each other. What
// such sums leave over, the other formulas try to say (`formulas.ts`).
import type { Facts, Reading } from "./facts.ts";
import { FINE } from "./fine.ts";
import { consult, stretchesOf, together, type Case, type Fitted, type Formula, type Voice } from "./formulas.ts";
import { ofPost, type Context, type Sketch } from "./sketch.ts";
import { addSquares, cholesky, DAY, descend, dot, fading, forward, forwardBy, type Guess, halfLife, halfOf, mean, normal, random, SIZE, solve, someOf } from "./solve.ts";
import { TEXT_SIZE } from "./text.ts";

const HOUR = 3_600_000;

export const ageOf = (at: number, postedAt: number) => Math.log(Math.max(at - postedAt, HOUR / 60) / HOUR);

/** `told`: which of the variables are the post's, sizes first and then words, and what each usually is; `sizes`: how many are sizes. Those and `crowd` are taken from their middle, so that "usual" is 0. */
type Layout = { metric: string; told: { i: number; middle: number }[]; sizes: number; crowd: number[]; bends: Bend[] };

/** From this age on (on the log scale) a number grows by so much more, or less, than before. */
type Bend = { from: number; more: number };
/** How far a number is by an age from where growing evenly would have it. */
const bentBy = (bends: Bend[], age: number): number => bends.reduce((sum, { from, more }) => sum + more * Math.max(0, age - from), 0);

/**
 * Where a number stops growing as it did: some go on for weeks, some are done
 * within a day. That is told by how the same post was read again and again. How
 * far it may bend is as much as makes what was read likeliest; where nothing
 * speaks for it, it does not bend at all.
 */
export function bendsOf(posts: { age: number; y: number }[][]): Bend[] {
  const again = posts.filter((readings) => readings.length > 1);
  const ages = again.flat().map(({ age }) => age).sort((a, b) => a - b);
  // The first and the last age are no place to bend: there is nothing on the other side.
  const places = [...new Set(Array.from({ length: FINE.bends }, (_, i) => ages[Math.floor(((i + 1) / (FINE.bends + 1)) * ages.length)]!))].filter((from) => from > ages[0]! && from < ages.at(-1)!);
  const count = ages.length - again.length;
  if (places.length === 0 || count < 3) return [];
  const size = places.length + 1;
  // Only what is between readings of one post counts: its own size says nothing about growing.
  const [xx, xy] = [new Float64Array(size * size), new Float64Array(size)];
  let yy = 0;
  for (const readings of again) {
    const rows = readings.map(({ age }) => [...places.map((from) => Math.max(0, age - from)), age]);
    const [middle, usual] = [rows[0]!.map((_, i) => mean(rows.map((row) => row[i]!))), mean(readings.map(({ y }) => y))];
    rows.forEach((row, k) => {
      const [x, y] = [row.map((value, i) => value - middle[i]!), readings[k]!.y - usual];
      yy += y * y;
      for (let i = 0; i < size; i++) { xy[i]! += x[i]! * y; for (let j = 0; j < size; j++) xx[i * size + j]! += x[i]! * x[j]!; }
    });
  }
  /** How unlikely it is that it bends so far, `far` measured by how far readings are off anyway. */
  const ways = Array.from({ length: 25 }, (_, i) => (i === 0 ? 0 : 2 ** (i - 16))).map((far) => {
    const free = far === 0 ? [size - 1] : [...Array(size).keys()];
    const matrix = Float64Array.from(free.flatMap((i) => free.map((j) => xx[i * size + j]! + (i === j && i < size - 1 ? 1 / far : 0))));
    const factor = cholesky(matrix, free.length);
    const b = free.map((i) => xy[i]!);
    const half = forward(factor, free.length, b);
    const logDet = free.reduce((sum, _, i) => sum + 2 * Math.log(factor[i * free.length + i]!), 0) + (free.length - 1) * Math.log(far || 1);
    return { cost: (count - 1) * Math.log(Math.max(yy - dot(half, half), 1e-9 * yy)) + logDet, bends: far === 0 ? [] : [...solve(factor, free.length, b)].slice(0, -1) };
  });
  const { bends } = ways.reduce((best, each) => (each.cost < best.cost ? each : best));
  return bends.map((more, i) => ({ from: places[i]!, more }));
}

/** One explanation of the numbers: how far accounts, posts, readings and each group spread, and what the sum then says, and how surely (`halfOf` a factor). */
type Explanation = { account: number; post: number; noise: number; matters: Float64Array; effects: Float64Array; factor: Float32Array };
/** What is kept of an account: for each number of readings, how many posts were read so often and what they came to, each as much as it still counts; and what its posts are like. */
type Own = { readings: { n: number; count: number; y1: number; a1: number }[]; like: Float64Array };

/** What was learned of how a number goes. */
export type TotalsLore = {
  layout: Layout;
  /** What `describe` tells that ever was anything but nothing. */
  seen: Int32Array;
  /** After how many days what a post came to teaches half as much. */
  days: number;
  /** Each explanation in a word: how far accounts, posts, readings and each group spread, on the log scale. */
  spreads: number[][];
  /** What the formulas make of what the sum leaves over: what each learned and how much of a say it has, and what they say together. */
  said: Voice[];
  beyond: Fitted | null;
  /** How much of what they say came true of posts they had not seen, how unsure that is (a variance), and how much of the luck of single posts is then left. */
  true: number;
  unsure: number;
  left: number;
  /** Account -> its id, where only one has the number at all; nothing can then be said of any other. */
  only: string | null;
};
/** The same with all posts there are, and what they say by each explanation. */
export type Totals = TotalsLore & { explanations: Explanation[]; accounts: Map<number, Own> };

/** The intercept, what is told of the post, who comes (`crowdOf`; null where that is unknown), words, how many more come, and age last. */
function describe(layout: Layout, { told, words }: Sketch, crowd: Float64Array | null, age: number): Float64Array {
  const columns = [
    ...layout.told.map(({ i, middle }) => (told[i] == null ? 0 : told[i]! - middle)),
    ...layout.crowd.slice(1).map((middle, i) => (crowd ? crowd[i + 1]! - middle : 0)),
  ];
  const row = new Float64Array(1 + columns.length + TEXT_SIZE + 2);
  row[0] = 1;
  row.set(columns, 1);
  if (words) row.set(words, 1 + columns.length);
  row[row.length - 2] = crowd?.[0] ?? 0;
  row[row.length - 1] = age;
  return row;
}

/** One post: what is known of it, how often it was read (`n`) and at which ages, added up; and how much it still counts (`weight`, by `fading`). */
type Known = { account: number; post: number; at: number; weight: number; row: Float64Array; n: number; a1: number; a2: number };
/** What those readings came to, added up in the same way. */
type Came = { y1: number; y2: number; ay: number };

type Spreads = [sizes: number, words: number, crowd: number, text: number, more: number];

/**
 * Everything the likelihood needs for given account, post and noise spreads.
 * Those only decide how much a post counts, by how often it was read; so posts
 * read equally often are added up once, whatever the spreads, each as much as it
 * still counts. And what is known
 * of the posts is added up once, whatever is to be said by it: `hear` takes what
 * they came to, and that is quickly done.
 */
function summed(from: Known[], size: number) {
  const last = size - 1;
  const filled = from.map(({ row }) => Int32Array.from([...row.keys()].filter((i) => row[i] !== 0)));
  const alike = new Map([...Map.groupBy(from.keys(), (k) => from[k]!.n)].map(([n, which]) => {
    const all = { which, count: 0, xx: new Float64Array(size * size), xa: new Float64Array(size), aa: 0 };
    for (const k of which) {
      const [{ row, a1, weight }, places] = [from[k]!, filled[k]!];
      for (let a = 0; a < places.length; a++) {
        const [i, own] = [places[a]!, weight * row[places[a]!]!];
        all.xa[i]! += own * a1;
        for (let b = 0; b <= a; b++) all.xx[i * size + places[b]!]! += own * row[places[b]!]!;
      }
      all.count += weight; all.aa += weight * a1 * a1;
    }
    return [n, all];
  }));
  const theirs = [...Map.groupBy(from.keys(), (k) => from[k]!.account).values()].map((mine) => [...Map.groupBy(mine, (k) => from[k]!.n)].map(([n, which]) => {
    const x = new Float64Array(size);
    for (const k of which) for (const i of filled[k]!) x[i]! += from[k]!.weight * from[k]!.row[i]!;
    return { n, which, x, count: which.reduce((sum, k) => sum + from[k]!.weight, 0), a1: which.reduce((sum, k) => sum + from[k]!.weight * from[k]!.a1, 0) };
  }));
  const a2 = from.reduce((sum, { a2, weight }) => sum + weight * a2, 0);

  type Weighed = { m: Float64Array; logDet: number; theirs: { t: Float64Array; shrink: number }[] };
  // The same spreads are come back to again and again while the best are looked for.
  const recent = new Map<string, Weighed>();
  const weigh = (account: number, post: number, noise: number): Weighed => {
    const name = `${account},${post},${noise}`;
    const known = recent.get(name);
    if (known) return known;
    const m = new Float64Array(size * size);
    let logDet = 0;
    m[last * size + last] = a2 / noise;
    for (const [n, each] of alike) {
      const total = noise + n * post;
      logDet += each.count * ((n - 1) * Math.log(noise) + Math.log(total));
      m[last * size + last]! -= (post / total / noise) * each.aa;
      for (let i = 0; i < last; i++) {
        m[last * size + i]! += each.xa[i]! / total;
        for (let j = 0; j <= i; j++) m[i * size + j]! += (n / total) * each.xx[i * size + j]!;
      }
    }
    const [ts, pulls] = [new Float64Array(theirs.length * size), new Float64Array(theirs.length)];
    const weighed = theirs.map((readings, k) => {
      const t = ts.subarray(k * size, (k + 1) * size);
      let one = 0;
      for (const { n, count, x, a1 } of readings) {
        const total = noise + n * post;
        one += (count * n) / total;
        for (let i = 0; i < last; i++) t[i]! += (n / total) * x[i]!;
        t[last]! += a1 / total;
      }
      const shrink = account / (1 + account * one);
      logDet += Math.log(1 + account * one);
      pulls[k] = -shrink;
      return { t, shrink };
    });
    addSquares(m, size, ts, pulls, theirs.length);
    const made = { m, logDet, theirs: weighed };
    recent.set(name, made);
    if (recent.size > FINE.recent) recent.delete(recent.keys().next().value!);
    return made;
  };

  return (came: Came[]) => {
    const heard = new Map([...alike].map(([n, { which }]) => {
      const all = { xy: new Float64Array(size), yy: 0, ay: 0 };
      for (const k of which) {
        const [{ y1 }, { row, a1, weight }] = [came[k]!, from[k]!];
        for (const i of filled[k]!) all.xy[i]! += weight * row[i]! * y1;
        all.yy += weight * y1 * y1; all.ay += weight * a1 * y1;
      }
      return [n, all];
    }));
    const theirY = theirs.map((readings) => readings.map(({ n, which }) => ({ n, y1: which.reduce((sum, k) => sum + from[k]!.weight * came[k]!.y1, 0) })));
    const [y2, ay] = [came.reduce((sum, { y2 }, k) => sum + from[k]!.weight * y2, 0), came.reduce((sum, { ay }, k) => sum + from[k]!.weight * ay, 0)];
    return (account: number, post: number, noise: number) => {
      const { m, logDet, theirs } = weigh(account, post, noise);
      const b = new Float64Array(size);
      let yy = y2 / noise;
      b[last] = ay / noise;
      for (const [n, each] of heard) {
        const total = noise + n * post;
        const k = post / total / noise;
        yy -= k * each.yy;
        b[last]! -= k * each.ay;
        for (let i = 0; i < last; i++) b[i]! += each.xy[i]! / total;
      }
      theirs.forEach(({ t, shrink }, k) => {
        const y = theirY[k]!.reduce((sum, { n, y1 }) => sum + y1 / (noise + n * post), 0);
        yy -= shrink * y * y;
        for (let i = 0; i < size; i++) b[i]! -= shrink * y * t[i]!;
      });
      return { m, b, yy, logDet };
    };
  };
}

/** Where in a row each group begins; the row ends with how many more come, and age. */
function groupsOf(layout: Layout, full: number) {
  const words = full - 2 - TEXT_SIZE;
  const who = words - Math.max(layout.crowd.length - 1, 0);
  return { told: 1 + layout.sizes, who, words };
}

/** Every post as it was when it appeared, and whom it moved of the people of its time (`crowdOf`). */
export type Seen = { sketches: Map<number, Sketch>; crowds: Map<number, Float64Array> };
/** Every post that has the number, as `layout` tells of it, and what it came to. */
function postsWith({ facts }: Context, { sketches, crowds }: Seen, layout: Layout, having: number[], days: number): { known: Known[]; came: Came[] } {
  const [known, came]: [Known[], Came[]] = [[], []];
  for (const i of having) {
    const [post, sketch] = [facts.posts[i]!, sketches.get(i)!];
    const mine: Known = { account: post.account, post: i, at: sketch.at, weight: fading(sketch.at, facts.at, days), row: describe(layout, sketch, crowds.get(i) ?? null, 0), n: 0, a1: 0, a2: 0 };
    const its: Came = { y1: 0, y2: 0, ay: 0 };
    for (const { at, value } of post.numbers.get(layout.metric)!) {
      const age = ageOf(at, sketch.at);
      const y = Math.log1p(value) - bentBy(layout.bends, age);
      mine.n += 1; mine.a1 += age; mine.a2 += age * age;
      its.y1 += y; its.y2 += y * y; its.ay += age * y;
    }
    known.push(mine); came.push(its);
  }
  return { known, came };
}
/** Leaves out what nobody was ever told of: it has nothing to say yet. */
const narrow = (known: Known[], seen: Int32Array): Known[] => known.map((each) => (seen.length === each.row.length ? each : { ...each, row: Float64Array.from(seen, (i) => each.row[i]!) }));
const havingOf = ({ facts }: Context, channel: string, metric: string) => facts.posts.flatMap((post, i) => (post.channel === channel && post.postedAt !== null && post.numbers.has(metric) ? [i] : []));

type Read = { account: number; post: number; noise: number; spreads: Spreads };
/** How far things spread, off the log scale. */
const readSpreads = (x: number[]): Read => { const [account, post, noise, ...spreads] = x.map((value) => Math.exp(value)) as [number, number, number, ...Spreads]; return { account, post, noise, spreads }; };
/** How far the thing at `i` of a row may spread. */
function spreadIn(layout: Layout, full: number): (i: number, spreads: Spreads) => number {
  const { told, who, words } = groupsOf(layout, full);
  return (i, spreads) => (i < told ? spreads[0] : i < who ? spreads[1] : i < words ? spreads[2] : i < full - 2 ? spreads[3] : spreads[4]);
}
/** All that posts say, and how far each thing may spread: the factor of it, and how unlikely such spreads make it. */
function withPrior(m: Float64Array, seen: Int32Array, spreads: Spreads, spreadOf: ReturnType<typeof spreadIn>) {
  const [all, size] = [m.slice(), seen.length];
  let logPrior = 0;
  // A number does not outrun time: twice as old, it is about twice as large at most. So little is known of ages nobody ever read it at, but not nothing.
  all[size * size - 1]! += 1;
  for (let i = 1; i < size - 1; i++) {
    const spread = spreadOf(seen[i]!, spreads);
    all[i * size + i]! += 1 / spread;
    logPrior += Math.log(spread);
  }
  return { factor: cholesky(all, size), logPrior };
}

/** What all these posts say, by each explanation, and what each account has of its own. */
function explained({ layout, seen, spreads }: Pick<Totals, "layout" | "seen" | "spreads">, known: Known[], came: Came[]): Pick<Totals, "explanations" | "accounts"> {
  const [size, full] = [seen.length, seen.at(-1)! + 1];
  const [whole, spreadOf] = [summed(known, size)(came), spreadIn(layout, full)];
  const accounts = new Map([...Map.groupBy(known.keys(), (k) => known[k]!.account)].map(([account, mine]) => {
    const like = new Float64Array(size);
    const all = mine.reduce((sum, k) => sum + known[k]!.weight, 0);
    for (const k of mine) known[k]!.row.forEach((value, i) => (like[i]! += (value * known[k]!.weight) / all));
    const summedUp = (which: number[], of: (k: number) => number) => which.reduce((sum, k) => sum + known[k]!.weight * of(k), 0);
    return [account, { like, readings: [...Map.groupBy(mine, (k) => known[k]!.n)].map(([n, which]) => ({ n, count: summedUp(which, () => 1), y1: summedUp(which, (k) => came[k]!.y1), a1: summedUp(which, (k) => known[k]!.a1) })) }];
  }));
  return { accounts, explanations: spreads.map((x) => {
    const { account, post, noise, spreads } = readSpreads(x);
    const { m, b } = whole(account, post, noise);
    const { factor } = withPrior(m, seen, spreads, spreadOf);
    return { account, post, noise, factor: halfOf(factor, size), effects: solve(factor, size, b), matters: Float64Array.from({ length: full }, (_, i) => spreadOf(i, spreads)) };
  }) };
}

/** Null while there is no second post to hold the first against. */
export function fitTotals(context: Context, all: Seen, channel: string, metric: string, formulas: Formula[]): Totals | null {
  const { facts, features } = context;
  const having = havingOf(context, channel, metric);
  if (having.length < 2) return null;
  const accountsHaving = new Set(having.map((i) => facts.posts[i]!.account));
  // Where a single account has this number there are no others to tell it apart
  // from: it is itself what is usual, and nothing can be said about anyone else.
  const only = accountsHaving.size === 1 ? facts.accounts[facts.posts[having[0]!]!.account]!.id : null;
  // What is the account's is told from what is the post's by those who have it
  // more than once. Where nobody does, the two are one, and just as well known.
  const again = only === null && having.length > accountsHaving.size;

  const mine = features.flatMap((feature, i) => (ofPost(feature) ? [{ i, word: feature.word ?? false }] : [])).sort((a, b) => Number(a.word) - Number(b.word));
  const crowds = having.flatMap((i) => all.crowds.get(i) ?? []);
  const layout: Layout = {
    metric, sizes: mine.filter(({ word }) => !word).length,
    told: mine.map(({ i, word }) => ({ i, middle: word ? 0 : mean(having.flatMap((post) => all.sketches.get(post)!.told[i] ?? [])) })),
    crowd: Array.from(crowds[0] ?? [], (_, i) => mean(crowds.map((crowd) => crowd[i]!))),
    bends: bendsOf(having.map((i) => facts.posts[i]!.numbers.get(metric)!.map(({ at, value }) => ({ age: ageOf(at, facts.posts[i]!.postedAt!), y: Math.log1p(value) })))),
  };

  const posts = postsWith(context, all, layout, having, Infinity);
  const full = posts.known[0]!.row.length;
  const seen = Int32Array.from([...posts.known[0]!.row.keys()].filter((i) => i === full - 1 || posts.known.some(({ row }) => row[i] !== 0)));
  const [known, came, size] = [narrow(posts.known, seen), posts.came, seen.length];
  /** Post by post in the order they came. */
  const order = [...known.keys()].sort((a, b) => known[a]!.at - known[b]!.at);

  const usual = known.map(({ n }, k) => came[k]!.y1 / n);
  const middle = mean(usual);
  const start = Math.log(mean(usual.map((y) => (y - middle) ** 2)) || 1);

  // How far things may spread is told well enough by some of it; what the posts then say is worked out from all of them.
  const few = someOf([...Map.groupBy(known.keys(), (k) => known[k]!.account).values()], FINE.spread);
  const spreadOf = spreadIn(layout, full);
  const shared = (x: number[]) => (again ? x : [-Infinity, ...x.slice(1)]);
  const costBy = (heard: ReturnType<ReturnType<typeof summed>>) => (x: number[]) => {
    // Where no number ever moved, the likeliest spread is nothing at all; this is
    // as near to nothing as arithmetic can still work with.
    if (Math.min(...x) < start - 15) return Infinity;
    const { account, post, noise, spreads } = readSpreads(shared(x));
    const { m, b, yy, logDet } = heard(account, post, noise);
    const { factor, logPrior } = withPrior(m, seen, spreads, spreadOf);
    let logFactor = 0;
    for (let i = 0; i < size; i++) {
      const own = factor[i * size + i]!;
      // Where two things are told alike and may matter without bound, arithmetic can no longer tell them apart either.
      if (own * own < 1e-9 * (m[i * size + i]! + (i > 0 && i < size - 1 ? 1 / spreadOf(seen[i]!, spreads) : 0))) return Infinity;
      logFactor += 2 * Math.log(own);
    }
    const fitted = forward(factor, size, b);
    return logDet + logPrior + logFactor + yy - dot(fitted, fitted);
  };
  /** Some posts as they count at a time, where what they teach grows old so fast. */
  const by = (which: number[], days: number, now: number): [Known[], Came[]] => [which.map((k) => ({ ...known[k]!, weight: fading(known[k]!.at, now, days) })), which.map((k) => came[k]!)];
  const costWith = (days: number) => { const [some, their] = by(few, days, facts.at); return costBy(summed(some, size)(their)); };
  /** What explanations leave over of a post, and how far off they may be by luck. */
  const over = ({ explanations, accounts }: Pick<Totals, "explanations" | "accounts">, k: number) => {
    const { account, row, n, a1 } = known[k]!;
    return {
      y: mean(explanations.map((each) => (came[k]!.y1 - a1 * each.effects[size - 1]!) / n - dot(row, each.effects) - ownOf(accounts.get(account), each).mean)),
      weight: 1 / mean(explanations.map(({ post, noise }) => post + noise / n)),
    };
  };

  const likeliest = descend(costWith(Infinity), [start, start, start - 2, start - 4, start - 4, start - 4, start - 4, start - 4], FINE.gain, 0.5);
  // How fast it grows old: each of the latest stretches is foretold from all that came before it.
  const some = order.filter((_, i) => i % Math.ceil(order.length / FINE.spread) === 0);
  const cuts = stretchesOf(some.length);
  const days = cuts[0]! < 2 || cuts[0] === some.length ? Infinity : halfLife((known[some.at(-1)!]!.at - known[some[0]!]!.at) / DAY, (days) => cuts.slice(1).flatMap((end, i) => {
    if (cuts[i] === end) return [];
    const then = explained({ layout, seen, spreads: [shared(likeliest)] }, ...by(some.slice(0, cuts[i]), days, known[some[cuts[i]!]!]!.at));
    return some.slice(cuts[i], end).map((k) => { const { y, weight } = over(then, k); return weight * SIZE.cost(0, y); });
  }), some.slice(cuts[0]));

  const cost = costWith(days);
  const spreads = plausible(cost, days === Infinity ? likeliest : descend(cost, likeliest, FINE.gain, 0.5), start).map(shared);
  const now = explained({ layout, seen, spreads }, ...by([...known.keys()], days, facts.at));

  // What the sums leave over: do the other formulas see more in it?
  const cases = order.map((k): Case => ({ ...over(now, k), at: known[k]!.at, x: Float32Array.from(known[k]!.row), of: [known[k]!.post, known[k]!.account] }));
  const { said, tested } = consult(formulas, cases.filter((_, i) => i % Math.ceil(cases.length / FINE.contest) === 0), new Array<number>(size).fill(0), SIZE, days);
  // What they say is taken for as much as it came true; with little to go by, for little. Where more came than they said,
  // they had not seen enough of it by then; by now they have learned from that too, so it is never taken for more than it says.
  const [said2, came2, both] = tested.reduce(([a, b, c], { said, y, weight }) => [a + weight * said * said, b + weight * y * y, c + weight * said * y] as const, [0, 0, 0] as readonly [number, number, number]);
  const unsure = 1 / (said2 + 1);
  const share = Math.min(1, Math.max(0, both * unsure));
  const left = came2 > 0 ? 1 - (2 * share * both - share * share * said2) / came2 : 1;
  return lessLuck({ layout, seen, days, spreads, said, beyond: together(formulas, said), true: share, unsure, left, only, ...now });
}

/** What was learned alone. */
export const goesBy = ({ explanations: _, accounts: __, ...lore }: Totals): TotalsLore => lore;

/** What the formulas see in it is no longer the luck of single posts. */
const lessLuck = (totals: Totals): Totals => ({ ...totals, explanations: totals.explanations.map((each) => ({ ...each, post: each.post * totals.left })) });

/** The number of all posts there are by now, read as was learned before. */
export function knowTotals(context: Context, all: Seen, channel: string, lore: TotalsLore): Totals {
  const { known, came } = postsWith(context, all, lore.layout, havingOf(context, channel, lore.layout.metric), lore.days);
  return lessLuck({ ...lore, ...explained(lore, narrow(known, lore.seen), came) });
}

/** What an account has of its own, where things spread so: how much more its posts come to, how unsure that is, and by what in its posts that was told apart. */
function ownOf(own: Own | undefined, { account, post, noise, effects }: Explanation): { mean: number; left: number; t: Float64Array | null } {
  if (!own || account === 0) return { mean: 0, left: account, t: null };
  let [one, y, age] = [0, 0, 0];
  for (const { n, count, y1, a1 } of own.readings) {
    const total = noise + n * post;
    one += (count * n) / total; y += y1 / total; age += a1 / total;
  }
  const left = account / (1 + account * one);
  const t = own.like.map((value) => value * one);
  t[t.length - 1] = age;
  return { mean: left * (y - dot(t, effects)), left, t };
}

/** How much each thing `crowdOf` tells of those who come moves the number, the first being how many more come. */
export function crowdMatters({ layout, seen, explanations }: Totals): Float64Array {
  const place = new Map(Array.from(seen, (i, k) => [i, k]));
  const words = (seen.at(-1)! + 1) - 2 - TEXT_SIZE;
  const of = (i: number) => (place.has(i) ? mean(explanations.map(({ effects }) => effects[place.get(i)!]!)) : 0);
  return Float64Array.from(layout.crowd, (_, k) => of(k === 0 ? seen.at(-1)! - 1 : words - layout.crowd.length + k));
}

/**
 * Explanations that may well be true. From few accounts or posts nobody can say
 * how far they spread, or whether it is the words or the people: the likeliest is
 * only a guess. So a walk is taken through all that make what was seen about as
 * likely, staying longer where it is likelier (Metropolis). That something
 * spreads many times farther than all that was seen is held to be unlikely
 * beforehand (a half-Cauchy on the scale of what was seen, after Gelman).
 */
function plausible(cost: (x: number[]) => number, likeliest: number[], scale: number): number[][] {
  const unlikely = (x: number[]) => cost(x) / 2 - x.reduce((sum, log) => sum + log / 2 - Math.log1p(Math.exp(log - scale)), 0);
  const next = random(1);
  let here = likeliest;
  let now = unlikely(here);
  const every = FINE.plausible / FINE.explanations;
  // Long steps where little is known, short ones where much is: longer after each that was taken, shorter after each that was not.
  const steps = here.map(() => 1);
  return Array.from({ length: FINE.plausible }, () => {
    // Which group comes first makes no difference: each round goes through them all.
    for (let dim = 0; dim < here.length; dim++) {
      const there = here.map((value, i) => (i === dim ? value + steps[dim]! * normal(next) : value));
      const then = unlikely(there);
      const taken = Math.log(1 - next()) < now - then;
      steps[dim]! *= taken ? 1.5 : 0.8;
      if (taken) [here, now] = [there, then];
    }
    return here;
  }).filter((_, round) => (round + 1) % every === 0);
}

/** A post at some age (hours, on the log scale), and whom it moves of the people known by name (`crowdOf`); null when that is unknown. */
export type Asked = { sketch: Sketch; crowd: Float64Array | null; age: number };

/**
 * Posts at some age, on the log scale, by each explanation: what is expected of
 * them, how the errors of what was learned from all move together, how unsure
 * each account is, and the luck of a single post and reading.
 */
export function forecast({ layout, seen, explanations, accounts, beyond, true: share, unsure }: Totals, asked: Asked[]) {
  const known = new Set(seen);
  const n = asked.length;
  const rows = asked.map(({ sketch, crowd, age }) => {
    const all = describe(layout, sketch, crowd, age);
    const row = Float64Array.from(seen, (i) => all[i]!);
    const still = Float32Array.from(row);
    still[still.length - 1] = 0;
    return { account: sketch.account, all, row, bent: bentBy(layout.bends, age), more: beyond?.(still) ?? 0 };
  });
  return explanations.map((each) => {
    const size = seen.length;
    const told = rows.map(({ account, all, row, bent, more }) => {
      const { mean, left, t } = ownOf(accounts.get(account), each);
      return {
        mean: dot(row, each.effects) + bent + mean + share * more, more, left, half: forwardBy(each.factor, t ? row.map((value, i) => value - left * t[i]!) : row),
        // Of what nobody was ever told of, only how far such things may matter is known.
        fresh: all.map((value, i) => (known.has(i) ? 0 : value * Math.sqrt(each.matters[i]!))),
      };
    });
    const shared = new Float64Array(n * n);
    told.forEach((a, i) => told.forEach((b, j) => (shared[i * n + j] = dot(a.half, b.half) + dot(a.fresh, b.fresh) + unsure * a.more * b.more)));
    return { means: told.map(({ mean }) => mean), shared, apart: told.map(({ left }) => left), post: each.post, noise: each.noise };
  });
}

/**
 * One post at some age, on the log scale: what each explanation expects. What it
 * already did (`readings`) tells how much of it is the post itself.
 */
export function onward(totals: Totals, { sketch, crowd }: Omit<Asked, "age">, readings: Reading[], age: number): Guess {
  const seen = readings.map(({ at, value }) => ({ sketch, crowd, age: ageOf(at, sketch.at), y: Math.log1p(value) }));
  const each = forecast(totals, [{ sketch, crowd, age }, ...seen]);
  return {
    centres: Float64Array.from(each, ({ means, post, noise }) => means[0]! + (post / (noise + seen.length * post)) * seen.reduce((sum, { y }, i) => sum + y - means[i + 1]!, 0)),
    spreads: Float64Array.from(each, ({ shared, apart, post, noise }) => Math.sqrt(shared[0]! + apart[0]! + (post * noise) / (noise + seen.length * post) + noise)),
  };
}

/** How much of a number is its age, both on the log scale. */
export function growthOf({ explanations, layout }: Totals): (age: number) => number {
  const slope = mean(explanations.map(({ effects }) => effects.at(-1)!));
  return (age) => slope * age + bentBy(layout.bends, age);
}
