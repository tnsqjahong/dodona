// The little linear algebra and chance the models need.
import { FINE } from "./fine.ts";

/** Lower Cholesky factor of a symmetric positive matrix, row by row. */
export function cholesky(matrix: Float64Array, n: number): Float64Array {
  const l = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      // Four sums side by side, for the processor to work on at once.
      const [mine, other, whole] = [i * n, j * n, j - (j % 4)];
      let [a, b, c, d] = [0, 0, 0, 0];
      for (let k = 0; k < whole; k += 4) {
        a += l[mine + k]! * l[other + k]!; b += l[mine + k + 1]! * l[other + k + 1]!;
        c += l[mine + k + 2]! * l[other + k + 2]!; d += l[mine + k + 3]! * l[other + k + 3]!;
      }
      let sum = matrix[i * n + j]! - (a + b + c + d);
      for (let k = whole; k < j; k++) sum -= l[mine + k]! * l[other + k]!;
      l[i * n + j] = i === j ? Math.sqrt(Math.max(sum, 1e-12)) : sum / l[j * n + j]!;
    }
  }
  return l;
}

/** Adds up `n` rows, each times itself and as much as `sharp` says, into the lower half of `into`: four at a time, which goes through memory once where one by one would four times. */
export function addSquares(into: Float64Array, size: number, x: Float32Array | Float64Array, sharp: ArrayLike<number>, n: number) {
  const whole = n - (n % 4);
  for (let k = 0; k < whole; k += 4) {
    const [a, b, c, d] = [k * size, (k + 1) * size, (k + 2) * size, (k + 3) * size];
    const [e, f, g, h] = [sharp[k]!, sharp[k + 1]!, sharp[k + 2]!, sharp[k + 3]!];
    for (let i = 0; i < size; i++) {
      const [p, q, r, s] = [e * x[a + i]!, f * x[b + i]!, g * x[c + i]!, h * x[d + i]!];
      if (p === 0 && q === 0 && r === 0 && s === 0) continue;
      const line = i * size;
      for (let j = 0; j <= i; j++) into[line + j]! += p * x[a + j]! + q * x[b + j]! + r * x[c + j]! + s * x[d + j]!;
    }
  }
  for (let k = whole; k < n; k++) {
    for (let i = 0; i < size; i++) {
      const p = sharp[k]! * x[k * size + i]!;
      if (p !== 0) for (let j = 0; j <= i; j++) into[i * size + j]! += p * x[k * size + j]!;
    }
  }
}

/** L⁻¹ b: its squared length is bᵀ M⁻¹ b. */
export function forward(l: Float64Array, n: number, b: ArrayLike<number>): Float64Array {
  const x = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let sum = b[i]!;
    for (let k = 0; k < i; k++) sum -= l[i * n + k]! * x[k]!;
    x[i] = sum / l[i * n + i]!;
  }
  return x;
}

/** Only the half of a factor that is anything, row after row, to be kept: there are many, and they are most of what a world weighs. */
export function halfOf(l: Float64Array, n: number): Float32Array {
  const half = new Float32Array((n * (n + 1)) / 2);
  for (let i = 0, at = 0; i < n; i++) for (let j = 0; j <= i; j++) half[at++] = l[i * n + j]!;
  return half;
}
/** `forward`, from what was kept. */
export function forwardBy(half: Float32Array, b: ArrayLike<number>): Float64Array {
  const x = new Float64Array(b.length);
  for (let i = 0, at = 0; i < x.length; i++) {
    let sum = b[i]!;
    for (let k = 0; k < i; k++) sum -= half[at++]! * x[k]!;
    x[i] = sum / half[at++]!;
  }
  return x;
}

export function solve(l: Float64Array, n: number, b: ArrayLike<number>): Float64Array {
  const x = forward(l, n, b);
  for (let i = n - 1; i >= 0; i--) {
    let sum = x[i]!;
    for (let k = i + 1; k < n; k++) sum -= l[k * n + i]! * x[k]!;
    x[i] = sum / l[i * n + i]!;
  }
  return x;
}

export function dot(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i]! * b[i]!;
  return sum;
}

/** Repeatable randomness: the same question always gets the same answer. */
export function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function normal(next: () => number): number {
  return Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
}

/** Lowers `cost` one coordinate at a time, halving the step until it is as fine as `fine`; less than `least` is no gain. */
export function descend(cost: (x: number[]) => number, start: number[], least = 1e-3, fine = 0.125): number[] {
  let x = start;
  let best = cost(x);
  for (let step = 2; step >= fine; step /= 2) {
    for (let moved = true; moved; ) {
      moved = false;
      for (let i = 0; i < x.length; i++) {
        for (const way of [step, -step]) {
          const next = x.map((value, j) => (j === i ? value + way : value));
          const found = cost(next);
          if (found < best - least) {
            [x, best, moved] = [next, found, true];
            break;
          }
        }
      }
    }
  }
  return x;
}

export const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / (values.length || 1);

/** The share of a normal curve beyond `z`. */
export function tail(z: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const beyond = (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp((-z * z) / 2)) / 2;
  return z >= 0 ? beyond : 1 - beyond;
}

/**
 * The chance of `count` or more where `expected` are expected, going by someone
 * seen doing it `seen` times: the less was seen, the less sure what is usual
 * for them (a Poisson count whose pace is itself only known so well).
 */
export function countTail(count: number, expected: number, seen = 1e9): number {
  const firm = seen + 1;
  // Kept as logarithms: where much is expected, none at all is too unlikely to write down.
  let [term, below] = [-firm * Math.log1p(expected / firm), 0];
  for (let i = 0; i < count; i++) {
    below += Math.exp(term);
    term += Math.log((i + firm) / (i + 1)) + Math.log(expected / (expected + firm));
  }
  return Math.max(0, 1 - below);
}

export const logistic = (x: number) => 1 / (1 + Math.exp(-x));
export const logit = (p: number) => Math.log(p / (1 - p));

/** How far off `f` is from what came, `y`: `cost` itself, how it falls (`slope`) and how that bends (`curve`). `even`: it bends alike wherever one is. */
export type Loss = { even?: true; cost: (f: number, y: number) => number; slope: (f: number, y: number) => number; curve: (f: number, y: number) => number };
/** Whether something happened: `f` are its log odds, `y` 1 or 0. */
export const CHANCE: Loss = {
  cost: (f, y) => { const against = y ? -f : f; return against > 30 ? against : Math.log1p(Math.exp(against)); },
  slope: (f, y) => y - logistic(f),
  curve: (f) => { const p = logistic(f); return p * (1 - p); },
};
/** How large something is, where being off either way is as bad; `weight` is then one over how far such things spread. */
export const SIZE: Loss = { even: true, cost: (f, y) => (y - f) ** 2 / 2, slope: (f, y) => y - f, curve: () => 1 };

export const DAY = 86_400_000;
/** How much something seen at a time still counts later on, where it counts half after so many days. This is the one way in which the past grows old. */
export const fading = (then: number, now: number, days: number): number => 2 ** ((then - now) / DAY / days);
/**
 * After how many days something counts half, for whatever it is taken for;
 * Infinity where it never grows old. From never, by halves of all that was seen
 * (`span`, in days), it is tried how far off each is, case by case (`missed`).
 * Each is believed as far as it foretells better than the others, and that it
 * fades at all as far as there is evidence for it. `of`: as in `belief`.
 */
export function halfLife(span: number, missed: (days: number) => number[], of: ArrayLike<number>): number {
  const total = (list: number[]) => list.reduce((sum, value) => sum + value, 0);
  const tries = [{ days: Infinity, missed: missed(Infinity) }];
  // The same cases are asked about each time, so that two ways differ by nothing else; past its best it only gets worse.
  for (let days = span; days > 1 / 24; days /= 2) {
    tries.push({ days, missed: missed(days) });
    const costs = tries.map((each) => total(each.missed));
    if (costs.length > 3 && costs.at(-1)! > costs.at(-2)! && costs.at(-2)! > costs.at(-3)!) break;
  }
  const believed = belief(tries.map((each) => each.missed), of);
  return 1 / tries.reduce((sum, { days, missed }, i) => sum + (believed[i]! * evidence(tries[0]!.missed, missed, of)) / days, 0);
}

/** What was to be seen, and what came. `of`: what this belongs to, the same post or the same person: those share their luck. */
type Case = { x: ArrayLike<number>; y: number; weight: number; of?: readonly number[] };

/**
 * The same cases in one flat piece: they are gone through again and again.
 * `from`: where the entries of each row begin that are not 0; `which` they are.
 * `of`: for each way in which cases belong together, how many bundles there are
 * and in which each case is. `even`: how sharply all speaks, where that is the
 * same for whatever weights.
 */
type Table = { n: number; size: number; x: Float32Array; y: Float64Array; weight: Float64Array; from: Int32Array; which: Int32Array; of: { count: number; at: Int32Array }[]; even: Float64Array | null };
const laidOut = new WeakMap<Case[], Table>();
function layOut(rows: Case[], size: number): Table {
  const known = laidOut.get(rows);
  if (known) return known;
  const [n, x, from] = [rows.length, new Float32Array(rows.length * size), new Int32Array(rows.length + 1)];
  let count = 0;
  rows.forEach((row, k) => { for (let i = 0; i < size; i++) if ((x[k * size + i] = row.x[i]!) !== 0) count++; from[k + 1] = count; });
  const which = new Int32Array(count);
  for (let k = 0, at = 0; k < n; k++) for (let i = 0; i < size; i++) if (x[k * size + i] !== 0) which[at++] = i;
  const of = Array.from(rows[0]?.of ?? [], (_, kind) => {
    const place = new Map<number, number>();
    const at = Int32Array.from(rows, ({ of }) => { const id = of![kind]!; if (!place.has(id)) place.set(id, place.size); return place.get(id)!; });
    return { count: place.size, at };
  });
  const table = { n, size, x, y: Float64Array.from(rows, ({ y }) => y), weight: Float64Array.from(rows, ({ weight }) => weight), from, which, of, even: null };
  laidOut.set(rows, table);
  return table;
}

/** Each case's own sum at some weights. */
function sumsOf({ n, size, x, from, which }: Table, weights: Float64Array): Float64Array {
  const sums = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    let f = 0;
    for (let a = from[k]!, end = from[k + 1]!, row = k * size; a < end; a++) f += weights[which[a]!]! * x[row + which[a]!]!;
    sums[k] = f;
  }
  return sums;
}

/** What the cases say at some weights: how far off they are, and which way is better (`slope`). */
type Told = { weights: Float64Array; cost: number; slope: Float64Array };
function hear(rows: Case[], loss: Loss, weights: Float64Array): Told {
  const table = layOut(rows, weights.length);
  const { n, size, x, y, weight, from, which } = table;
  const [slope, sums] = [new Float64Array(size), sumsOf(table, weights)];
  let cost = 0;
  for (let k = 0; k < n; k++) {
    cost += weight[k]! * loss.cost(sums[k]!, y[k]!);
    const off = weight[k]! * loss.slope(sums[k]!, y[k]!);
    for (let a = from[k]!, end = from[k + 1]!, row = k * size; a < end; a++) slope[which[a]!]! += off * x[row + which[a]!]!;
  }
  return { weights, cost, slope };
}

/** How sharply they say so (lower half). */
function sharpness(rows: Case[], loss: Loss, weights: Float64Array): Float64Array {
  const table = layOut(rows, weights.length);
  if (table.even) return table.even;
  const { n, size, x, y, weight, from, which } = table;
  const sharp = sumsOf(table, weights).map((f, k) => weight[k]! * loss.curve(f, y[k]!));
  const curve = new Float64Array(size * size);
  if (from[n]! > 0.5 * n * size) addSquares(curve, size, x, sharp, n);
  else {
    // Most of it is nothing, and is passed over.
    for (let k = 0; k < n; k++) {
      const [row, start, end] = [k * size, from[k]!, from[k + 1]!];
      for (let a = start; a < end; a++) {
        const [i, p] = [which[a]!, sharp[k]! * x[row + which[a]!]!];
        const line = i * size;
        for (let b = start; b <= a; b++) curve[line + which[b]!]! += p * x[row + which[b]!]!;
      }
    }
  }
  if (loss.even) table.even = curve;
  return curve;
}

/** Where a search stands: what the cases say there, and how sharply they did at the weights where that was looked at last (`by`). */
type Stand = { told: Told; curve: Float64Array; by: Float64Array };
const begin = (rows: Case[], loss: Loss, start: ArrayLike<number>): Stand => { const by = Float64Array.from(start); return { told: hear(rows, loss, by), curve: sharpness(rows, loss, by), by }; };

/**
 * The weights that make what came likeliest, by Newton steps. Each weight but the
 * first is drawn to `prior`, as far as its `spread` lets it; that matters most
 * where the data says little. `factor`: how sharply all speaks for them. How
 * sharply is by far the most work to find out and changes little from step to
 * step, so it is looked at again only where steps no longer lead on fast.
 */
function newton(rows: Case[], prior: number[], loss: Loss, spread: ArrayLike<number>, { told, curve, by }: Stand): Stand & { factor: Float64Array } {
  const size = prior.length;
  const pull = (i: number) => (i === 0 ? 1e-6 : 1 / spread[i]!);
  const drawn = (weights: Float64Array, i: number) => weights[i]! - (i === 0 ? 0 : prior[i]!);
  const costOf = ({ weights, cost }: Told) => weights.reduce((sum, _, i) => sum + (pull(i) * drawn(weights, i) ** 2) / 2, cost);
  const factorOf = (curve: Float64Array) => { const all = curve.slice(); for (let i = 0; i < size; i++) all[i * size + i]! += pull(i); return cholesky(all, size); };
  let [factor, cost, last] = [factorOf(curve), costOf(told), Infinity];
  for (;;) {
    const slope = told.slope.map((value, i) => value - pull(i) * drawn(told.weights, i));
    const change = solve(factor, size, slope);
    const gain = dot(change, slope) / 2;
    // So little that no weight would move by what can be told apart.
    const fresh = by === told.weights || loss.even;
    if (gain <= FINE.gain / 10) return { told, curve, by, factor };
    let next: Told | null = null;
    if (fresh || gain < last / 10) {
      // The full step where that is better, else half of it, and so on: it never gets worse, so it always arrives.
      for (let step = 1; !next && step * gain > FINE.gain / 10; step /= 2) {
        const there = hear(rows, loss, told.weights.map((value, i) => value + step * change[i]!));
        if (costOf(there) < cost) next = there;
        else if (!fresh) break;
      }
    }
    if (next) [told, cost, last] = [next, costOf(next), gain];
    else if (fresh) return { told, curve, by, factor };
    else { curve = sharpness(rows, loss, by = told.weights); factor = factorOf(curve); }
  }
}

export const fitPlain = (rows: Case[], prior: number[], loss: Loss, start: ArrayLike<number> = prior): Float64Array =>
  newton(rows, prior, loss, prior.map(() => 1), begin(rows, loss, start)).told.weights;

/**
 * How much of each of many findings to believe. `stands`: how far each stands out
 * from what is not known. None is held to be nothing, for whether a faint one is
 * chance nobody can say yet; it is believed faintly, and the more it is seen again
 * the more it stands out. How many of such things turn out to be something, and
 * how large, is learned from all of them together: where a hundred were looked at
 * and most are nothing, a faint one is worth less than where most were something
 * (adaptive shrinkage, after Stephens).
 */
export function believed(stands: number[]): number[] {
  // How large such things may be, against what is not known: from nothing to all but certain.
  const sizes = [0, 0.25, 1, 4, 16, 64, 256, 1024];
  const fits = stands.map((z) => sizes.map((size) => Math.exp(-(z * z) / (1 + size) / 2 + Math.min(z * z, 1400) / (1 + sizes.at(-1)!) / 2) / Math.sqrt(1 + size)));
  let share = sizes.map(() => 1 / sizes.length);
  const parts = () => fits.map((each) => { const all = each.reduce((sum, fit, k) => sum + share[k]! * fit, 0) || 1e-300; return each.map((fit, k) => (share[k]! * fit) / all); });
  for (let round = 0; round < 100; round++) {
    const next = sizes.map(() => 1 / (stands.length + sizes.length));
    for (const each of parts()) each.forEach((part, k) => (next[k]! += part / (stands.length + sizes.length)));
    const moved = Math.max(...next.map((value, k) => Math.abs(value - share[k]!)));
    share = next;
    if (moved < 1e-4) break;
  }
  return parts().map((each) => each.reduce((sum, part, k) => sum + (part * sizes[k]!) / (1 + sizes[k]!), 0));
}

/**
 * The same, where each weight is believed as far as there is evidence for it
 * (`believed`). A hundred people before one post are not a hundred times having
 * seen what the post is like: how much luck they share is worked out too.
 */
export function fitWeighed(rows: Case[], prior: number[], loss: Loss, start: ArrayLike<number> = prior): Float64Array {
  const size = prior.length;
  let spread = Float64Array.from(prior, () => 1);
  let at = newton(rows, prior, loss, spread, begin(rows, loss, start));
  for (let moved = Infinity; ; ) {
    const { told: { weights: before }, factor } = at;
    const shared = sharedLuck(rows, loss, before);
    let far = 0;
    const seen = Array.from(spread, (wide, i) => {
      if (i === 0) return { noise: 1, stands: 0 };
      const unit = new Float64Array(size);
      unit[i] = 1;
      const unsure = solve(factor, size, unit)[i]!;
      // What the data alone would say of it.
      const noise = 1 / Math.max(1 / unsure - 1 / wide, 1e-12);
      const alone = ((before[i]! - prior[i]!) * (wide + noise)) / wide;
      return { noise, stands: alone / Math.sqrt(noise * shared[i]!) };
    });
    const kept = believed(seen.slice(1).map(({ stands }) => stands));
    spread = spread.map((wide, i) => (i === 0 ? wide : Math.max((seen[i]!.noise * kept[i - 1]!) / (1 - kept[i - 1]!), 1e-12)));
    at = newton(rows, prior, loss, spread, at);
    const { weights } = at.told;
    // Until what still moves is little against what is not known anyway, or comes no nearer.
    for (let i = 0; i < size; i++) far = Math.max(far, Math.abs(weights[i]! - before[i]!) * at.factor[i * size + i]!);
    if (far < 0.05 || far >= moved) return weights;
    moved = far;
  }
}

/**
 * For each weight, how many times more unsure it is than if every case were a
 * proof of its own: cases that stand for several count once, and those of one
 * post, or of one person, lean the same way by as much as is seen (a random
 * effect, its size by the method of moments).
 */
function sharedLuck(rows: Case[], loss: Loss, weights: Float64Array): Float64Array {
  const table = layOut(rows, weights.length);
  const { n, size, x, y, weight, from, which, of } = table;
  const [sharp, spread, sums] = [new Float64Array(size), new Float64Array(size), sumsOf(table, weights)];
  const [off, bend] = [new Float64Array(n), new Float64Array(n)];
  for (let k = 0; k < n; k++) {
    off[k] = weight[k]! * loss.slope(sums[k]!, y[k]!);
    bend[k] = weight[k]! * loss.curve(sums[k]!, y[k]!);
    for (let a = from[k]!, end = from[k + 1]!, row = k * size; a < end; a++) {
      const [i, value] = [which[a]!, x[row + which[a]!]!];
      sharp[i]! += bend[k]! * value * value;
      spread[i]! += off[k]! * off[k]! * value * value;
    }
  }
  for (const { count, at } of of) {
    // How each bundle leans, how much of that its cases do alone, and all that is seen in it.
    const [lean, own, all, seen] = [new Float64Array(count), new Float64Array(count), new Float64Array(count), new Float64Array(count * size)];
    for (let k = 0; k < n; k++) {
      const bundle = at[k]!;
      lean[bundle]! += off[k]!; own[bundle]! += off[k]! * off[k]!; all[bundle]! += bend[k]!;
      for (let a = from[k]!, end = from[k + 1]!, row = k * size, place = bundle * size; a < end; a++) seen[place + which[a]!]! += bend[k]! * x[row + which[a]!]!;
    }
    let [together, square] = [0, 0];
    for (let b = 0; b < count; b++) { together += lean[b]! * lean[b]! - own[b]!; square += all[b]! * all[b]!; }
    const luck = Math.max(0, together / (square || 1));
    if (luck > 0) for (let b = 0; b < count; b++) for (let i = 0; i < size; i++) spread[i]! += luck * seen[b * size + i]! * seen[b * size + i]!;
  }
  // Never surer than if every case were a proof of its own: less is chance, and most of all where little was seen.
  return spread.map((value, i) => Math.max(value / (sharp[i]! || 1), 1));
}

/**
 * How sure is sure enough, for all that is said: how often a range holds, how
 * likely the best must be to be called so, and how seldom a finding may be luck.
 */
export const SURE = 0.8;
/** The same, in standard deviations to either side. */
export const WIDE = (() => {
  let [low, high] = [0, 8];
  while (high - low > 1e-6) {
    const z = (low + high) / 2;
    if (2 * tail(z) > 1 - SURE) low = z;
    else high = z;
  }
  return low;
})();

/** What is held likely of a size: several explanations, each with where it would lie and how far off it may be, each as likely as the next. */
export type Guess = { centres: Float64Array; spreads: Float64Array };
/** How likely it is this much or more. */
export const above = ({ centres, spreads }: Guess, value: number): number => mean(Array.from(centres, (centre, i) => tail((value - centre) / spreads[i]!)));
/** What it stays under with this chance. */
export function under({ centres, spreads }: Guess, chance: number): number {
  let [low, high] = [Math.min(...centres.map((centre, i) => centre - 8 * spreads[i]!)), Math.max(...centres.map((centre, i) => centre + 8 * spreads[i]!))];
  while (high - low > 1e-6 * (1 + Math.abs(high))) {
    const value = (low + high) / 2;
    if (above({ centres, spreads }, value) > 1 - chance) low = value;
    else high = value;
  }
  return (low + high) / 2;
}

/**
 * Of many findings some look striking by luck alone. This keeps as many of the
 * least likely as can be kept with no more than `1 - SURE` of them being luck
 * (Benjamini and Hochberg). `luck`: how likely each would be if there were
 * nothing to it.
 */
export function striking<T extends { luck: number }>(rows: T[]): T[] {
  const sorted = rows.toSorted((a, b) => a.luck - b.luck);
  return sorted.slice(0, sorted.findLastIndex(({ luck }, i) => luck <= ((i + 1) / rows.length) * (1 - SURE)) + 1);
}

/**
 * How much evidence there is that things are better foretold with something than
 * without it, from 0, none, to 1: what is left of it once the chance that it only
 * looks so is taken off. `of`: as in `belief`.
 */
export function evidence(without: ArrayLike<number>, withIt: ArrayLike<number>, of: ArrayLike<number>): number {
  const better = new Map<number, number>();
  for (let i = 0; i < without.length; i++) better.set(of[i]!, (better.get(of[i]!) ?? 0) + without[i]! - withIt[i]!);
  let [gain, spread] = [0, 0];
  for (const each of better.values()) { gain += each; spread += each * each; }
  return spread === 0 ? 0 : Math.max(0, 1 - 2 * tail(gain / Math.sqrt(spread)));
}

/**
 * How much each of several ways of foretelling is to be believed, going by how
 * far each was off case by case: how often it would have been the best, had
 * things come a little otherwise (a Bayesian bootstrap). With little seen they are
 * believed about alike; the more often one is right, the more it is. `of`: what
 * each case belongs to; those of one post are right or wrong together.
 */
export function belief(off: ArrayLike<number>[], of: ArrayLike<number>): number[] {
  const place = new Map<number, number>();
  for (const id of Array.from(of)) if (!place.has(id)) place.set(id, place.size);
  const sums = off.map((each) => { const all = new Float64Array(place.size); for (let i = 0; i < each.length; i++) all[place.get(of[i]!)!]! += each[i]!; return all; });
  const next = random(1);
  const best = off.map(() => 0);
  for (let draw = 0; draw < FINE.plausible; draw++) {
    const costs = off.map(() => 0);
    for (let k = 0; k < place.size; k++) {
      const weight = -Math.log(1 - next());
      for (let i = 0; i < off.length; i++) costs[i]! += weight * sums[i]![k]!;
    }
    const least = Math.min(...costs);
    const tied = costs.flatMap((cost, i) => (cost - least <= 1e-9 * Math.abs(least) ? [i] : []));
    for (const i of tied) best[i]! += 1 / tied.length / FINE.plausible;
  }
  return best;
}

/** Some of many groups, about `enough` in all: large groups give fewer, one after another, before small ones are left out. */
export function someOf<T>(groups: T[][], enough: number): T[] {
  let most = Math.max(...groups.map((group) => group.length), 0);
  const left = () => groups.reduce((sum, group) => sum + Math.min(group.length, most), 0);
  while (left() > enough && most > groups.length) most = Math.floor(most / 2);
  const every = Math.max(1, Math.ceil(left() / enough));
  return groups.filter((_, i) => i % every === 0).flatMap((group) => group.slice(-most));
}
