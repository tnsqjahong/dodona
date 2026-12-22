// The formulas that may say how what is seen of someone turns into the chance
// that they come. None is held to be the right one: they compete on the latest
// part of what really happened, which they were not shown, and are chosen anew
// whenever more is known. To try another way of thinking, add it to the list.
import { FINE } from "./fine.ts";
import { byLuck, dot, fitWeighed, logistic, striking, SURE, tail } from "./solve.ts";

/** One person before one post: what was to be seen, and whether they came. `x[0]` is always 1. `of`: the post, and the person. */
export type Case = { x: Float32Array; hit: number; weight: number; of: readonly [post: number, person: number] };
/** The log odds that someone comes, from what is to be seen of them. */
export type Fitted = (x: Float32Array) => number;
/**
 * `fit` answers what was learned, as plain data that can be kept; `odds` reads
 * it. `prior`: the weights to start from in a plain sum; most are 0.
 */
export type Formula<T = any> = { name: string; fit: (cases: Case[], prior: number[]) => T; odds: (learned: T) => Fitted };

/** Everything adds up, each with its own weight. */
export const sum: Formula<Float64Array> = {
  name: "sum",
  fit: (cases, prior) => fitWeighed(cases, prior),
  odds: (weights) => (x) => dot(weights, x),
};

type Pairs = { weights: Float64Array; two: [number, number][]; middle: Float64Array; spread: Float64Array };
/** What is seen, and after it each of the pairs, multiplied. */
function widened({ two, middle, spread }: Omit<Pairs, "weights">, x: Float32Array): Float32Array {
  const wide = new Float32Array(x.length + two.length);
  wide.set(x);
  two.forEach(([a, b], k) => (wide[x.length + k] = ((x[a]! - middle[a]!) / spread[a]!) * ((x[b]! - middle[b]!) / spread[b]!)));
  return wide;
}

/** Two things together may do more, or less, than each apart. Every pair is tried on what the sum leaves over; those that say more than luck would are weighed. */
export const pairs: Formula<Pairs> = {
  name: "pairs",
  fit: (cases, prior) => {
    const plain = fitWeighed(cases, prior);
    const total = cases.reduce((all, { weight }) => all + weight, 0);
    const [middle, square, none] = [new Float64Array(prior.length), new Float64Array(prior.length), new Float64Array(prior.length)];
    for (const { x, weight } of cases) for (let i = 0; i < x.length; i++) { if (x[i] === 0) none[i]! += weight; else { middle[i]! += (weight * x[i]!) / total; square[i]! += (weight * x[i]! * x[i]!) / total; } }
    // What is not so for most stays nothing where it is not so; anything else is taken from its middle.
    none.forEach((times, i) => { if (times > total / 2) middle[i] = 0; });
    const spread = square.map((all, i) => Math.sqrt(Math.max(all - middle[i]! ** 2, 0)));
    const varying = prior.flatMap((_, i) => (i > 0 && spread[i]! > 1e-9 ? [i] : []));
    const n = varying.length;
    // What each pair would add, post by post: those before one post share their luck.
    const [lean, own, here] = [new Float64Array(n * n), new Float64Array(n * n), new Float64Array(n * n)];
    const [z, some] = [new Float64Array(n), new Int32Array(n)];
    for (const post of Map.groupBy(cases, ({ of }) => of[0]).values()) {
      here.fill(0);
      for (const { x, hit, weight } of post) {
        const off = weight * (hit - logistic(dot(plain, x)));
        let count = 0;
        for (let k = 0; k < n; k++) { const i = varying[k]!; if (x[i] !== middle[i]) { z[count] = (x[i]! - middle[i]!) / spread[i]!; some[count++] = k; } }
        for (let a = 0; a < count; a++) {
          const [scaled, line] = [off * z[a]!, some[a]! * n];
          for (let b = 0; b <= a; b++) here[line + some[b]!]! += scaled * z[b]!;
        }
      }
      for (let k = 0; k < here.length; k++) { lean[k]! += here[k]!; own[k]! += here[k]! * here[k]!; }
    }
    const tried = varying.flatMap((i, a) => varying.slice(0, a + 1).map((j, b) => {
      const at = a * n + b;
      return { two: [j, i] as [number, number], luck: own[at] === 0 ? 1 : 2 * tail(Math.abs(lean[at]!) / Math.sqrt(own[at]!)) };
    }));
    const way = { two: striking(tried).map(({ two }) => two), middle, spread };
    return { ...way, weights: way.two.length === 0 ? plain : fitWeighed(cases.map((each) => ({ ...each, x: widened(way, each.x) })), [...prior, ...way.two.map(() => 0)]) };
  },
  odds: (learned) => (x) => dot(learned.weights, widened(learned, x)),
};

/** Questions in the order they are asked: after the one at `k` comes `2k + 1` for no and `2k + 2` for yes, and after the last of them an answer. */
type Tree = { at: number[]; over: number[]; leaves: number[] };
const answer = ({ at, over, leaves }: Tree, x: Float32Array) => {
  let k = 0;
  while (k < at.length) k = 2 * k + (x[at[k]!]! > over[k]! ? 2 : 1);
  return leaves[k - at.length]!;
};

/**
 * Whatever a sum leaves over, told apart by one question after another ("more
 * than this? and that less than so?"): any shape at all, if there is enough to
 * learn it from. How many questions in a row, and how many trees, is what
 * foretells best the posts it was not shown.
 */
export const trees: Formula<{ base: Float64Array; made: Tree[] }> = {
  name: "trees",
  fit: (cases, prior) => {
    const base = sum.fit(cases, prior);
    const size = prior.length;
    const cuts = prior.map((_, i) => {
      const seen = Float64Array.from(cases, ({ x }) => x[i]!).sort();
      return [...new Set(Array.from({ length: FINE.cuts }, (_, k) => seen[Math.floor(((k + 1) * seen.length) / (FINE.cuts + 1))]!))].filter((cut) => cut < seen.at(-1)!);
    });
    const wide = FINE.cuts + 1;
    const n = cases.length;
    // Where each stands among the cuts; most of what may be told is not so for most, and only what differs from nothing is gone through.
    const bins = new Uint8Array(n * size);
    const binOf = (value: number, i: number) => { let bin = 0; while (bin < cuts[i]!.length && value > cuts[i]![bin]!) bin++; return bin; };
    const nothing = cuts.map((_, i) => binOf(0, i));
    const marks: number[] = [];
    const from = new Int32Array(n + 1);
    cases.forEach(({ x }, row) => {
      for (let i = 1; i < size; i++) {
        const bin = (bins[row * size + i] = binOf(x[i]!, i));
        if (bin !== nothing[i]) marks.push(i * wide + bin);
      }
      from[row + 1] = marks.length;
    });
    const mark = Int32Array.from(marks);
    const hits = Float64Array.from(cases, ({ hit }) => hit);
    const weights = Float64Array.from(cases, ({ weight }) => weight);
    const fifth = new Map([...new Set(cases.map(({ of }) => of[0]))].map((post, k) => [post, k % FINE.held === 0]));
    const held = Uint8Array.from(cases, ({ of }) => (fifth.get(of[0]) ? 1 : 0));
    const start = Float64Array.from(cases, ({ x }) => dot(base, x));

    const grown = (depth: number): { made: Tree[]; off: number } => {
      const now = start.slice();
      const off = () => {
        let all = 0;
        for (let row = 0; row < n; row++) if (held[row]) { const p = logistic(now[row]!); all -= weights[row]! * Math.log(Math.max(hits[row] ? p : 1 - p, 1e-12)); }
        return all;
      };
      const made: Tree[] = [];
      let [best, kept] = [off(), 0];
      const inner = 2 ** depth - 1;
      const [node, slope, curve] = [new Int32Array(n), new Float64Array(n), new Float64Array(n)];
      // Each tree is believed only so far; as many more are tried before it is given up as would make a whole one.
      while (made.length - kept < 1 / FINE.step) {
        const tree: Tree = { at: new Array(inner).fill(0), over: new Array(inner).fill(Infinity), leaves: [] };
        const cut = new Uint8Array(inner).fill(255);
        for (let row = 0; row < n; row++) { const p = logistic(now[row]!); slope[row] = weights[row]! * (hits[row]! - p); curve[row] = weights[row]! * p * (1 - p); }
        node.fill(0);
        for (let level = 0; level < depth; level++) {
          const [first, count, block] = [2 ** level - 1, 2 ** level, size * wide];
          const [s, c] = [new Float64Array(count * block), new Float64Array(count * block)];
          const [allS, allC] = [new Float64Array(count), new Float64Array(count)];
          for (let row = 0; row < n; row++) {
            if (held[row]) continue;
            const [k, off, bend] = [node[row]! - first, slope[row]!, curve[row]!];
            allS[k]! += off; allC[k]! += bend;
            const base = k * block;
            for (let m = from[row]!, end = from[row + 1]!; m < end; m++) { const place = base + mark[m]!; s[place]! += off; c[place]! += bend; }
          }
          for (let k = 0; k < count; k++) {
            let gain = 1e-9;
            for (let i = 1; i < size; i++) {
              if (cuts[i]!.length === 0) continue;
              const base = k * block + i * wide;
              let [restS, restC] = [allS[k]!, allC[k]!];
              for (let bin = 0; bin < wide; bin++) { restS -= s[base + bin]!; restC -= c[base + bin]!; }
              s[base + nothing[i]!]! += restS; c[base + nothing[i]!]! += restC;
              let [lowS, lowC] = [0, 0];
              for (let bin = 0; bin < cuts[i]!.length; bin++) {
                lowS += s[base + bin]!; lowC += c[base + bin]!;
                const [highS, highC] = [allS[k]! - lowS, allC[k]! - lowC];
                const found = (lowS * lowS) / (lowC + 1) + (highS * highS) / (highC + 1) - (allS[k]! * allS[k]!) / (allC[k]! + 1);
                if (found > gain) { gain = found; tree.at[first + k] = i; tree.over[first + k] = cuts[i]![bin]!; cut[first + k] = bin; }
              }
            }
          }
          for (let row = 0; row < n; row++) { const k = node[row]!; node[row] = 2 * k + (bins[row * size + tree.at[k]!]! > cut[k]! ? 2 : 1); }
        }
        const [s, c] = [new Float64Array(inner + 1), new Float64Array(inner + 1)];
        for (let row = 0; row < n; row++) if (!held[row]) { s[node[row]! - inner]! += slope[row]!; c[node[row]! - inner]! += curve[row]!; }
        tree.leaves = Array.from(s, (value, k) => (FINE.step * value) / (c[k]! + 1));
        made.push(tree);
        for (let row = 0; row < n; row++) now[row]! += tree.leaves[node[row]! - inner]!;
        const cost = off();
        if (cost < best) [best, kept] = [cost, made.length];
      }
      made.length = kept;
      return { made, off: best };
    };
    let best = grown(1);
    for (let depth = 2; ; depth++) {
      const next = grown(depth);
      if (next.off >= best.off) return { base, made: best.made };
      best = next;
    }
  },
  odds: ({ base, made }) => (x) => made.reduce((all, tree) => all + answer(tree, x), dot(base, x)),
};

export const FORMULAS: Formula[] = [sum, pairs, trees];

/**
 * The formula that says best what came last after learning from what came
 * before. A later one in the list only takes the place of an earlier one if
 * it is better than luck would make it look. `cases` in the order they
 * happened; `missed`: how far off such a chance is from what happened.
 */
export function choose<C extends Case>(formulas: Formula[], cases: C[], prior: number[], missed: (one: C, alone: number) => number): { formula: Formula; marks: { name: string; off: number }[] } {
  const cut = Math.floor(cases.length * (1 - FINE.latest));
  const [before, after] = [cases.slice(0, cut), cases.slice(cut)];
  const told = formulas.map((formula) => {
    const fitted = before.some(({ hit }) => hit) ? formula.odds(formula.fit(before, prior)) : () => 0;
    return { formula, off: after.map((one) => missed(one, logistic(fitted(one.x)))) };
  });
  const of = after.map((one) => one.of[0]);
  const best = told.reduce((a, b) => (byLuck(a.off, b.off, of) * (formulas.length - 1) < 1 - SURE ? b : a));
  const total = after.reduce((all, { weight }) => all + weight, 0) || 1;
  return { formula: best.formula, marks: told.map(({ formula: { name }, off }) => ({ name, off: off.reduce((a, b) => a + b, 0) / total })) };
}
