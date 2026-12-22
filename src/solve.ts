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

/** Lowers `cost` one coordinate at a time, halving the step until it is fine. */
export function descend(cost: (x: number[]) => number, start: number[]): number[] {
  let x = start;
  let best = cost(x);
  for (let step = 2; step > 0.1; step /= 2) {
    for (let moved = true; moved; ) {
      moved = false;
      for (let i = 0; i < x.length; i++) {
        for (const way of [step, -step]) {
          const next = x.map((value, j) => (j === i ? value + way : value));
          const found = cost(next);
          if (found < best - 1e-3) {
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
