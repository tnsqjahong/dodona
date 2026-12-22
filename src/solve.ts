// The little linear algebra and chance the models need.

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

/** `of`: what this belongs to, the same post or the same person: those share their luck. */
type Case = { x: ArrayLike<number>; hit: number; weight: number; of?: readonly number[] };

/**
 * The weights of a logistic curve, by Newton steps. Each weight but the first
 * is drawn to `prior`, as far as its `spread` lets it; that matters most where
 * the data says little. `start`: where to look first, when a near answer is
 * known. `curve`: how sharply the data speaks for them.
 */
function newton(rows: Case[], prior: number[], spread: ArrayLike<number>, start: ArrayLike<number>): { weights: Float64Array; curve: Float64Array } {
  const size = prior.length;
  const filled = new Int32Array(size);
  const at = (weights: Float64Array) => {
    // The less likely what happened is with these weights, the more it costs.
    let cost = (1e-6 * weights[0]! ** 2) / 2;
    const curve = new Float64Array(size * size);
    const slope = new Float64Array(size);
    curve[0] = 1e-6;
    slope[0] = -1e-6 * weights[0]!;
    for (let i = 1; i < size; i++) {
      const away = weights[i]! - prior[i]!;
      cost += (away * away) / spread[i]! / 2;
      curve[i * size + i] = 1 / spread[i]!;
      slope[i] = -away / spread[i]!;
    }
    for (const { x, hit, weight } of rows) {
      const log = dot(weights, x);
      const p = logistic(log);
      const against = hit ? -log : log;
      cost += weight * (against > 30 ? against : Math.log1p(Math.exp(against)));
      const [off, sharp] = [weight * (hit - p), weight * p * (1 - p)];
      let n = 0;
      for (let i = 0; i < size; i++) if (x[i] !== 0) filled[n++] = i;
      for (let a = 0; a < n; a++) {
        const i = filled[a]!;
        slope[i]! += off * x[i]!;
        const scaled = sharp * x[i]!;
        for (let b = 0; b <= a; b++) curve[i * size + filled[b]!]! += scaled * x[filled[b]!]!;
      }
    }
    return { weights, cost, slope, factor: cholesky(curve, size) };
  };
  let here = at(Float64Array.from(start));
  for (;;) {
    const change = solve(here.factor, size, here.slope);
    const enough = 1e-9 * Math.abs(here.cost);
    // The full step where that is better, else half of it, and so on: it never gets worse, so it always arrives.
    let next = here;
    for (let step = 1; next === here && (step * dot(change, here.slope)) / 2 > enough; step /= 2) {
      const there = at(here.weights.map((value, i) => value + step * change[i]!));
      if (there.cost < here.cost) next = there;
    }
    if (next === here) return { weights: here.weights, curve: here.factor };
    here = next;
  }
}

export const fitLogistic = (rows: Case[], prior: number[], start: ArrayLike<number> = prior): Float64Array =>
  newton(rows, prior, prior.map(() => 1), start).weights;

/**
 * The same, where the data also says how far each weight may go: as far as it
 * goes beyond what chance alone would make of it, and nowhere if not (the
 * spread that makes what was seen likeliest). A trace that says nothing falls
 * silent instead of adding noise. A hundred people before one post are not a
 * hundred proofs of what the post is like: how much luck they share is worked
 * out too, and what was seen with few posts or people is believed that much less.
 */
export function fitWeighed(rows: Case[], prior: number[], start: ArrayLike<number> = prior): Float64Array {
  const size = prior.length;
  const NOWHERE = 1e-8;
  let spread = Float64Array.from(prior, () => 1);
  let { weights, curve } = newton(rows, prior, spread, start);
  let [silent, moved] = [0, Infinity];
  for (;;) {
    const shared = sharedLuck(rows, weights);
    spread = spread.map((far, i) => {
      if (i === 0 || far <= NOWHERE) return far;
      const unit = new Float64Array(size);
      unit[i] = 1;
      const unsure = solve(curve, size, unit)[i]!;
      // What the data alone would say, and how unsure of it.
      const noise = 1 / Math.max(1 / unsure - 1 / far, 1e-12);
      const alone = ((weights[i]! - prior[i]!) * (far + noise)) / far;
      return Math.max((alone * alone) / shared[i]! - noise, NOWHERE);
    });
    const before = weights;
    ({ weights, curve } = newton(rows, prior, spread, weights));
    // Until it has settled, or comes no nearer.
    const [quiet, change] = [spread.filter((far) => far <= NOWHERE).length, Math.max(...weights.map((value, i) => Math.abs(value - before[i]!)))];
    if (change < 1e-3 || (quiet === silent && change >= moved)) return weights;
    [silent, moved] = [quiet, change];
  }
}

/**
 * For each weight, how many times more unsure it is than if every case were a
 * proof of its own: cases that stand for several count once, and those of one
 * post, or of one person, lean the same way by as much as is seen (a random
 * effect, its size by the method of moments).
 */
function sharedLuck(rows: Case[], weights: Float64Array): Float64Array {
  const size = weights.length;
  const [sharp, spread] = [new Float64Array(size), new Float64Array(size)];
  const kinds = rows[0]?.of?.length ?? 0;
  const bundles = Array.from({ length: kinds }, () => new Map<number, { lean: number; own: number; sharp: number; x: Float64Array }>());
  for (const { x, hit, weight, of } of rows) {
    const p = logistic(dot(weights, x));
    const [off, bend] = [weight * (hit - p), weight * p * (1 - p)];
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

/** How likely something is further off than `far` to one side, where its spread is one of these, each as likely as the next. */
export const beyond = (spreads: ArrayLike<number>, far: number): number => mean(Array.from(spreads, (spread) => tail(far / spread)));
/** How far to either side it lies as often as `SURE` says. */
export function within(spreads: ArrayLike<number>): number {
  let [low, high] = [0, WIDE * Math.max(...Array.from(spreads))];
  while (high - low > 1e-4 * high) {
    const far = (low + high) / 2;
    if (2 * beyond(spreads, far) > 1 - SURE) low = far;
    else high = far;
  }
  return high;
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
 * How likely luck alone would make one way of foretelling look so much better
 * than another, going by how far each was off case by case (Vuong). `of`: what
 * each case belongs to; those of one post are right or wrong together.
 */
export function byLuck(before: ArrayLike<number>, after: ArrayLike<number>, of: ArrayLike<number>): number {
  const better = new Map<number, number>();
  for (let i = 0; i < before.length; i++) better.set(of[i]!, (better.get(of[i]!) ?? 0) + before[i]! - after[i]!);
  let [gain, spread] = [0, 0];
  for (const each of better.values()) { gain += each; spread += each * each; }
  return spread === 0 ? 1 : tail(gain / Math.sqrt(spread));
}

/** Some of many groups, about `enough` in all: large groups give fewer, one after another, before small ones are left out. */
export function someOf<T>(groups: T[][], enough: number): T[] {
  let most = Math.max(...groups.map((group) => group.length), 0);
  const left = () => groups.reduce((sum, group) => sum + Math.min(group.length, most), 0);
  while (left() > enough && most > groups.length) most = Math.floor(most / 2);
  const every = Math.max(1, Math.ceil(left() / enough));
  return groups.filter((_, i) => i % every === 0).flatMap((group) => group.slice(-most));
}
