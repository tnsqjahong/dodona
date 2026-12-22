// The little linear algebra and chance the models need.
import { FINE } from "./fine.ts";

/** Lower Cholesky factor of a symmetric positive matrix, row by row. */
export function cholesky(matrix: Float64Array, n: number): Float64Array {
  const l = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = matrix[i * n + j]!;
      for (let k = 0; k < j; k++) sum -= l[i * n + k]! * l[j * n + k]!;
      l[i * n + j] = i === j ? Math.sqrt(Math.max(sum, 1e-12)) : sum / l[j * n + j]!;
    }
  }
  return l;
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

/** How far off `f` is from what came, `y`: `cost` itself, how it falls (`slope`) and how that bends (`curve`). */
export type Loss = { cost: (f: number, y: number) => number; slope: (f: number, y: number) => number; curve: (f: number, y: number) => number };
/** Whether something happened: `f` are its log odds, `y` 1 or 0. */
export const CHANCE: Loss = {
  cost: (f, y) => { const against = y ? -f : f; return against > 30 ? against : Math.log1p(Math.exp(against)); },
  slope: (f, y) => y - logistic(f),
  curve: (f) => { const p = logistic(f); return p * (1 - p); },
};
/** How large something is, where being off either way is as bad; `weight` is then one over how far such things spread. */
export const SIZE: Loss = { cost: (f, y) => (y - f) ** 2 / 2, slope: (f, y) => y - f, curve: () => 1 };

/** What was to be seen, and what came. `of`: what this belongs to, the same post or the same person: those share their luck. */
type Case = { x: ArrayLike<number>; y: number; weight: number; of?: readonly number[] };

/** What the cases say at some weights: how far off they are, which way is better (`slope`) and how sharply (`curve`, lower half). */
type Told = { weights: Float64Array; cost: number; slope: Float64Array; curve: Float64Array };
function hear(rows: Case[], loss: Loss, weights: Float64Array): Told {
  const size = weights.length;
  const [filled, slope, curve] = [new Int32Array(size), new Float64Array(size), new Float64Array(size * size)];
  let cost = 0;
  for (const { x, y, weight } of rows) {
    let [n, f] = [0, 0];
    for (let i = 0; i < size; i++) if (x[i] !== 0) { filled[n++] = i; f += weights[i]! * x[i]!; }
    cost += weight * loss.cost(f, y);
    const [off, sharp] = [weight * loss.slope(f, y), weight * loss.curve(f, y)];
    for (let a = 0; a < n; a++) {
      const [i, value] = [filled[a]!, x[filled[a]!]!];
      slope[i]! += off * value;
      const [scaled, line] = [sharp * value, i * size];
      for (let b = 0; b <= a; b++) curve[line + filled[b]!]! += scaled * x[filled[b]!]!;
    }
  }
  return { weights, cost, slope, curve };
}

/**
 * The weights that make what came likeliest, by Newton steps. Each weight but the
 * first is drawn to `prior`, as far as its `spread` lets it; that matters most
 * where the data says little. `begin`: what the cases say where to look first.
 * `factor`: how sharply all speaks for them.
 */
function newton(rows: Case[], prior: number[], loss: Loss, spread: ArrayLike<number>, begin: Told): { told: Told; factor: Float64Array } {
  const size = prior.length;
  const pull = (i: number) => (i === 0 ? 1e-6 : 1 / spread[i]!);
  const drawn = (weights: Float64Array, i: number) => weights[i]! - (i === 0 ? 0 : prior[i]!);
  const costOf = ({ weights, cost }: Told) => weights.reduce((sum, _, i) => sum + (pull(i) * drawn(weights, i) ** 2) / 2, cost);
  for (let [told, cost] = [begin, costOf(begin)]; ; ) {
    const [slope, curve] = [told.slope.slice(), told.curve.slice()];
    for (let i = 0; i < size; i++) { slope[i]! -= pull(i) * drawn(told.weights, i); curve[i * size + i]! += pull(i); }
    const factor = cholesky(curve, size);
    const change = solve(factor, size, slope);
    const enough = 1e-9 * Math.abs(cost);
    // The full step where that is better, else half of it, and so on: it never gets worse, so it always arrives.
    let next: Told | null = null;
    for (let step = 1; !next && (step * dot(change, slope)) / 2 > enough; step /= 2) {
      const there = hear(rows, loss, told.weights.map((value, i) => value + step * change[i]!));
      if (costOf(there) < cost) next = there;
    }
    if (!next) return { told, factor };
    [told, cost] = [next, costOf(next)];
  }
}

export const fitPlain = (rows: Case[], prior: number[], loss: Loss, start: ArrayLike<number> = prior): Float64Array =>
  newton(rows, prior, loss, prior.map(() => 1), hear(rows, loss, Float64Array.from(start))).told.weights;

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
  let { told, factor } = newton(rows, prior, loss, spread, hear(rows, loss, Float64Array.from(start)));
  for (let moved = Infinity; ; ) {
    const shared = sharedLuck(rows, loss, told.weights);
    const before = told.weights;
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
    ({ told, factor } = newton(rows, prior, loss, spread, told));
    // Until what still moves is little against what is not known anyway, or comes no nearer.
    for (let i = 0; i < size; i++) far = Math.max(far, Math.abs(told.weights[i]! - before[i]!) * factor[i * size + i]!);
    if (far < 0.05 || far >= moved) return told.weights;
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
  const size = weights.length;
  const [sharp, spread] = [new Float64Array(size), new Float64Array(size)];
  const kinds = rows[0]?.of?.length ?? 0;
  const bundles = Array.from({ length: kinds }, () => new Map<number, { lean: number; own: number; sharp: number; x: Float64Array }>());
  for (const { x, y, weight, of } of rows) {
    const f = dot(weights, x);
    const [off, bend] = [weight * loss.slope(f, y), weight * loss.curve(f, y)];
    const mine = bundles.map((each, kind) => {
      const id = of![kind]!;
      if (!each.has(id)) each.set(id, { lean: 0, own: 0, sharp: 0, x: new Float64Array(size) });
      const bundle = each.get(id)!;
      bundle.lean += off; bundle.own += off * off; bundle.sharp += bend;
      return bundle.x;
    });
    for (let i = 0; i < size; i++) {
      const value = x[i]!;
      if (value === 0) continue;
      sharp[i]! += bend * value * value;
      spread[i]! += off * off * value * value;
      for (const sums of mine) sums[i]! += bend * value;
    }
  }
  for (const each of bundles) {
    let [together, all] = [0, 0];
    for (const { lean, own, sharp } of each.values()) { together += lean * lean - own; all += sharp * sharp; }
    const luck = Math.max(0, together / (all || 1));
    for (const { x } of each.values()) x.forEach((value, i) => (spread[i]! += luck * value * value));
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
