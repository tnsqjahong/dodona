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
// Circumstances are whether it answers or quotes, how long it is, the hour and
// the weekday, how things have drifted since, how long the account was silent,
// how much this repeats what it said last, how much like it others have lately
// said, and for an answer how large the answered post was and how long it had
// been up; and then whatever else the data tells of posts, accounts and the
// world (features.ts).
//
// Each group varies around zero with a spread of its own, and how far each may
// spread is not settled: many explanations make what was seen about as likely,
// one laying it to the words, another to who comes, a third to the hour. None of
// them is chosen and none is dropped. A walk goes through them, staying longer
// where it is likelier, and what is foretold is what they say together. The more
// is seen, the fewer still fit, and the nearer they come to each other. What
// such sums leave over, the other formulas try to say (`formulas.ts`).
import type { Air } from "./air.ts";
import { lastBefore, type Facts, type Post, type Reading, type Said } from "./facts.ts";
import type { Feature } from "./features.ts";
import { FINE } from "./fine.ts";
import { consult, together, type Case, type Fitted, type Formula, type Voice } from "./formulas.ts";
import type { Traits } from "./raw.ts";
import { addSquares, cholesky, descend, dot, forward, forwardBy, halfOf, mean, normal, random, SIZE, solve, someOf, type Guess } from "./solve.ts";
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
  /** Whom it moves of the people known by name (`crowdOf`); null when that is unknown. */
  crowd: Float64Array | null;
};
/** A post, or a draft, before it is sketched. */
export type Meant = Pick<Sketch, "account" | "at" | "text" | "reply" | "quote" | "answers"> & { channel: string; format: string | null; traits: Traits };

export function sketchOf({ said, air, features }: Context, { channel, format, traits, ...post }: Meant, crowd: Float64Array | null): Sketch {
  const { account, at, text } = post;
  const words = text === null ? null : textVector(text);
  const last = lastBefore(said.get(account), at);
  return {
    ...post, words, crowd, last, again: words && last?.text != null ? dot(words, textVector(last.text)) : 0, air: air(channel, account, at, words),
    told: features.map(({ read }) => read({ at, channel, account, format, traits, person: null })),
  };
}

export const ageOf = (at: number, postedAt: number) => Math.log(Math.max(at - postedAt, HOUR / 60) / HOUR);

/** Log values are taken from their middle, so that "usual" is 0; how things have drifted, from the time they were learned (`at`). */
type Layout = { metric: string; at: number; gap: number; length: number; answered: { size: number; wait: number }; told: number[]; crowd: number[] };

/** One explanation of the numbers: how far accounts, posts, readings and each group spread, and what the sum then says, and how surely (`halfOf` a factor). */
type Explanation = { account: number; post: number; noise: number; matters: Float64Array; effects: Float64Array; factor: Float32Array };
/** What is kept of an account: for each number of readings, how many posts were read so often and what they came to; and what its posts are like. */
type Own = { readings: { n: number; count: number; y1: number; a1: number }[]; like: Float64Array };

/** What was learned of how a number goes. */
export type TotalsLore = {
  layout: Layout;
  /** What `describe` tells that ever was anything but nothing. */
  seen: Int32Array;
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

/** The intercept, circumstances, whatever else was told, who comes, words, how many more come, and age last. */
function describe(layout: Layout, sketch: Sketch, age: number): Float64Array {
  const { size, wait } = answered(layout.metric, sketch);
  const { words } = sketch;
  const gap = gapOf(sketch);
  const columns = [
    sketch.text === null ? 0 : lengthOf(sketch.text) - layout.length,
    ...[DAY, 7 * DAY].flatMap((round) => [Math.cos((2 * Math.PI * (sketch.at % round)) / round), Math.sin((2 * Math.PI * (sketch.at % round)) / round)]),
    // In months.
    (sketch.at - layout.at) / (30 * DAY),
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
    ...layout.crowd.slice(1).map((middle, i) => (sketch.crowd ? sketch.crowd[i + 1]! - middle : 0)),
  ];
  const row = new Float64Array(1 + columns.length + TEXT_SIZE + 2);
  row[0] = 1;
  row.set(columns, 1);
  if (words) row.set(words, 1 + columns.length);
  row[row.length - 2] = sketch.crowd?.[0] ?? 0;
  row[row.length - 1] = age;
  return row;
}

/** One post: what is known of it, how often it was read (`n`) and at which ages, added up. */
type Known = { account: number; post: number; row: Float64Array; n: number; a1: number; a2: number };
/** What those readings came to, added up in the same way. */
type Came = { y1: number; y2: number; ay: number };

/** Every post whose hour is known, as it was before anyone did anything about it. `crowds`: post -> whom it moved. */
export const sketchesOf = (context: Context, crowds: Map<number, Float64Array>): Map<number, Sketch> => new Map(context.facts.posts.flatMap((post, i) => (post.postedAt === null ? [] : [[i, sketchOf(context, {
  account: post.account, channel: post.channel, at: post.postedAt, text: post.text, format: post.format, traits: post.traits,
  reply: post.replyTo !== null, quote: post.quoteOf !== null, answers: post.replyTo === null ? null : context.facts.posts[post.replyTo]!,
}, crowds.get(i) ?? null)] as const])));

type Spreads = [circumstances: number, told: number, crowd: number, words: number, more: number];

/**
 * Everything the likelihood needs for given account, post and noise spreads.
 * Those only decide how much a post counts, by how often it was read; so posts
 * read equally often are added up once, whatever the spreads. And what is known
 * of the posts is added up once, whatever is to be said by it: `hear` takes what
 * they came to, and that is quickly done.
 */
function summed(from: Known[], size: number) {
  const last = size - 1;
  const filled = from.map(({ row }) => Int32Array.from([...row.keys()].filter((i) => row[i] !== 0)));
  const alike = new Map([...Map.groupBy(from.keys(), (k) => from[k]!.n)].map(([n, which]) => {
    const all = { which, xx: new Float64Array(size * size), xa: new Float64Array(size), aa: 0 };
    for (const k of which) {
      const [{ row, a1 }, places] = [from[k]!, filled[k]!];
      for (let a = 0; a < places.length; a++) {
        const i = places[a]!;
        all.xa[i]! += row[i]! * a1;
        for (let b = 0; b <= a; b++) all.xx[i * size + places[b]!]! += row[i]! * row[places[b]!]!;
      }
      all.aa += a1 * a1;
    }
    return [n, all];
  }));
  const theirs = [...Map.groupBy(from.keys(), (k) => from[k]!.account).values()].map((mine) => [...Map.groupBy(mine, (k) => from[k]!.n)].map(([n, which]) => {
    const x = new Float64Array(size);
    for (const k of which) for (const i of filled[k]!) x[i]! += from[k]!.row[i]!;
    return { n, which, x, a1: which.reduce((sum, k) => sum + from[k]!.a1, 0) };
  }));
  const a2 = from.reduce((sum, row) => sum + row.a2, 0);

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
      logDet += each.which.length * ((n - 1) * Math.log(noise) + Math.log(total));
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
      for (const { n, which, x, a1 } of readings) {
        const total = noise + n * post;
        one += (which.length * n) / total;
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
        const { y1 } = came[k]!;
        for (const i of filled[k]!) all.xy[i]! += from[k]!.row[i]! * y1;
        all.yy += y1 * y1; all.ay += from[k]!.a1 * y1;
      }
      return [n, all];
    }));
    const theirY = theirs.map((readings) => readings.map(({ n, which }) => ({ n, y1: which.reduce((sum, k) => sum + came[k]!.y1, 0) })));
    const [y2, ay] = [came.reduce((sum, { y2 }) => sum + y2, 0), came.reduce((sum, { ay }) => sum + ay, 0)];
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
  return { told: who - layout.told.length, who, words };
}

/** Every post that has the number, as `layout` tells of it, and what it came to. */
function postsWith({ facts }: Context, all: Map<number, Sketch>, layout: Layout, having: number[]): { known: Known[]; came: Came[] } {
  const [known, came]: [Known[], Came[]] = [[], []];
  for (const i of having) {
    const post = facts.posts[i]!;
    const [mine, its]: [Known, Came] = [{ account: post.account, post: i, row: describe(layout, all.get(i)!, 0), n: 0, a1: 0, a2: 0 }, { y1: 0, y2: 0, ay: 0 }];
    for (const { at, value } of post.numbers.get(layout.metric)!) {
      const [age, y] = [ageOf(at, post.postedAt!), Math.log1p(value)];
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
    for (const k of mine) known[k]!.row.forEach((value, i) => (like[i]! += value / mine.length));
    return [account, { like, readings: [...Map.groupBy(mine, (k) => known[k]!.n)].map(([n, which]) => ({
      n, count: which.length, y1: which.reduce((sum, k) => sum + came[k]!.y1, 0), a1: which.reduce((sum, k) => sum + known[k]!.a1, 0),
    })) }];
  }));
  return { accounts, explanations: spreads.map((x) => {
    const { account, post, noise, spreads } = readSpreads(x);
    const { m, b } = whole(account, post, noise);
    const { factor } = withPrior(m, seen, spreads, spreadOf);
    return { account, post, noise, factor: halfOf(factor, size), effects: solve(factor, size, b), matters: Float64Array.from({ length: full }, (_, i) => spreadOf(i, spreads)) };
  }) };
}

/** Null while there is no second post to hold the first against. */
export function fitTotals(context: Context, all: Map<number, Sketch>, channel: string, metric: string, formulas: Formula[]): Totals | null {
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

  const sketches = having.map((i) => all.get(i)!);
  const parents = sketches.map((sketch) => answered(metric, sketch));
  const layout: Layout = {
    metric, at: facts.at,
    answered: { size: mean(parents.flatMap(({ size }) => size ?? [])), wait: mean(parents.flatMap(({ wait }) => wait ?? [])) },
    gap: mean(sketches.flatMap((sketch) => gapOf(sketch) ?? [])),
    length: mean(sketches.flatMap(({ text }) => (text === null ? [] : [lengthOf(text)]))),
    told: features.map(({ word }, i) => (word ? 0 : mean(sketches.flatMap(({ told }) => told[i] ?? [])))),
    crowd: Array.from(sketches.find(({ crowd }) => crowd)?.crowd ?? [], (_, i) => mean(sketches.flatMap(({ crowd }) => crowd?.[i] ?? []))),
  };

  const posts = postsWith(context, all, layout, having);
  const full = posts.known[0]!.row.length;
  const seen = Int32Array.from([...posts.known[0]!.row.keys()].filter((i) => i === full - 1 || posts.known.some(({ row }) => row[i] !== 0)));
  const [known, came, size] = [narrow(posts.known, seen), posts.came, seen.length];

  const usual = known.map(({ n }, k) => came[k]!.y1 / n);
  const middle = mean(usual);
  const start = Math.log(mean(usual.map((y) => (y - middle) ** 2)) || 1);

  // How far things may spread is told well enough by some of it; what the posts then say is worked out from all of them.
  const few = someOf([...Map.groupBy(known.keys(), (k) => known[k]!.account).values()], FINE.spread);
  const heard = summed(few.map((k) => known[k]!), size)(few.map((k) => came[k]!));
  const spreadOf = spreadIn(layout, full);
  const shared = (x: number[]) => (again ? x : [-Infinity, ...x.slice(1)]);
  const cost = (x: number[]) => {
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
  const spreads = plausible(cost, descend(cost, [start, start, start - 2, start - 4, start - 4, start - 4, start - 4, start - 4], FINE.gain, 0.5), start).map(shared);
  const { explanations, accounts } = explained({ layout, seen, spreads }, known, came);

  // What the sums leave over, post by post in the order they came: do the other formulas see more in it?
  const order = [...known.keys()].sort((a, b) => facts.posts[having[a]!]!.postedAt! - facts.posts[having[b]!]!.postedAt!);
  const cases = order.map((k): Case => {
    const { account: whose, post: index, row, n, a1 } = known[k]!;
    const y = mean(explanations.map((each) => (came[k]!.y1 - a1 * each.effects[size - 1]!) / n - dot(row, each.effects) - ownOf(accounts.get(whose), each).mean));
    return { x: Float32Array.from(row), y, weight: 1 / mean(explanations.map(({ post, noise }) => post + noise / n)), of: [index, whose] };
  });
  const { said, tested } = consult(formulas, cases.filter((_, i) => i % Math.ceil(cases.length / FINE.contest) === 0), new Array<number>(size).fill(0), SIZE);
  // What they say is taken for as much as it came true; with little to go by, for little. Where more came than they said,
  // they had not seen enough of it by then; by now they have learned from that too, so it is never taken for more than it says.
  const [said2, came2, both] = tested.reduce(([a, b, c], { said, y, weight }) => [a + weight * said * said, b + weight * y * y, c + weight * said * y] as const, [0, 0, 0] as readonly [number, number, number]);
  const unsure = 1 / (said2 + 1);
  const share = Math.min(1, Math.max(0, both * unsure));
  const left = came2 > 0 ? 1 - (2 * share * both - share * share * said2) / came2 : 1;
  return lessLuck({ layout, seen, spreads, said, beyond: together(formulas, said), true: share, unsure, left, only, explanations, accounts });
}

/** What was learned alone. */
export const goesBy = ({ explanations: _, accounts: __, ...lore }: Totals): TotalsLore => lore;

/** What the formulas see in it is no longer the luck of single posts. */
const lessLuck = (totals: Totals): Totals => ({ ...totals, explanations: totals.explanations.map((each) => ({ ...each, post: each.post * totals.left })) });

/** The number of all posts there are by now, read as was learned before. */
export function knowTotals(context: Context, all: Map<number, Sketch>, channel: string, lore: TotalsLore): Totals {
  const { known, came } = postsWith(context, all, lore.layout, havingOf(context, channel, lore.layout.metric));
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

/**
 * Posts at some age, on the log scale, by each explanation: what is expected of
 * them, how the errors of what was learned from all move together, how unsure
 * each account is, and the luck of a single post and reading.
 */
export function forecast({ layout, seen, explanations, accounts, beyond, true: share, unsure }: Totals, asked: { sketch: Sketch; age: number }[]) {
  const known = new Set(seen);
  const n = asked.length;
  const rows = asked.map(({ sketch, age }) => {
    const all = describe(layout, sketch, age);
    const row = Float64Array.from(seen, (i) => all[i]!);
    const still = Float32Array.from(row);
    still[still.length - 1] = 0;
    return { account: sketch.account, all, row, more: beyond?.(still) ?? 0 };
  });
  return explanations.map((each) => {
    const size = seen.length;
    const told = rows.map(({ account, all, row, more }) => {
      const { mean, left, t } = ownOf(accounts.get(account), each);
      return {
        mean: dot(row, each.effects) + mean + share * more, more, left, half: forwardBy(each.factor, t ? row.map((value, i) => value - left * t[i]!) : row),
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
export function onward(totals: Totals, sketch: Sketch, readings: Reading[], age: number): Guess {
  const seen = readings.map(({ at, value }) => ({ sketch, age: ageOf(at, sketch.at), y: Math.log1p(value) }));
  const each = forecast(totals, [{ sketch, age }, ...seen]);
  return {
    centres: Float64Array.from(each, ({ means, post, noise }) => means[0]! + (post / (noise + seen.length * post)) * seen.reduce((sum, { y }, i) => sum + y - means[i + 1]!, 0)),
    spreads: Float64Array.from(each, ({ shared, apart, post, noise }) => Math.sqrt(shared[0]! + apart[0]! + (post * noise) / (noise + seen.length * post) + noise)),
  };
}

/** By how much a number grows with age, on the log scale. */
export const growthOf = ({ explanations }: Totals): number => mean(explanations.map(({ effects }) => effects.at(-1)!));
/** How much the words of a post move its number, as a typical multiple: a text vector has length one, so this is the spread of its effect. */
export const wordsMatter = ({ explanations }: Totals): number => Math.exp(mean(explanations.map(({ matters }) => Math.sqrt(matters.at(-3)!))));
