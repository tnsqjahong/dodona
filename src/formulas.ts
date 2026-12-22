// The formulas that may say how what is seen of someone turns into the chance
// that they come. None is held to be the right one: they compete on the latest
// part of what really happened, which they were not shown, and are chosen anew
// whenever more is known. To try another way of thinking, add it to the list.
import { byLuck, dot, fitWeighed, logistic, SURE } from "./solve.ts";

/** One person before one post: what was to be seen, and whether they came. `x[0]` is always 1. */
export type Case = { x: Float64Array; hit: number; weight: number };
/** The log odds that someone comes, from what is to be seen of them. */
export type Fitted = (x: Float64Array) => number;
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

/** Two things together may do more, or less, than each apart. */
type Pairs = { weights: Float64Array; two: [number, number][]; middle: number[]; spread: number[] };
/** What is seen, and after it each of the pairs, multiplied. */
function widened({ two, middle, spread }: Omit<Pairs, "weights">, x: Float64Array): Float64Array {
  const wide = new Float64Array(x.length + two.length);
  wide.set(x);
  two.forEach(([a, b], k) => (wide[x.length + k] = ((x[a]! - middle[a]!) / spread[a]!) * ((x[b]! - middle[b]!) / spread[b]!)));
  return wide;
}
export const pairs: Formula<Pairs> = {
  name: "pairs",
  fit: (cases, prior) => {
    const plain = fitWeighed(cases, prior);
    const total = cases.reduce((all, { weight }) => all + weight, 0);
    const middle = prior.map((_, i) => cases.reduce((all, { x, weight }) => all + weight * x[i]!, 0) / total);
    const spread = prior.map((_, i) => Math.sqrt(cases.reduce((all, { x, weight }) => all + weight * (x[i]! - middle[i]!) ** 2, 0) / total) || 1);
    // Among all pairs only those of the eight that say most on their own; the others, and what hardly varies, have little to add.
    const strong = prior.map((_, i) => i).slice(1).filter((i) => Math.abs(plain[i]! * spread[i]!) > 1e-3).sort((a, b) => Math.abs(plain[b]! * spread[b]!) - Math.abs(plain[a]! * spread[a]!)).slice(0, 8);
    const two = strong.flatMap((a, k) => strong.slice(k).map((b): [number, number] => [a, b]));
    const way = { two, middle, spread };
    return { ...way, weights: fitWeighed(cases.map((each) => ({ ...each, x: widened(way, each.x) })), [...prior, ...two.map(() => 0)]) };
  },
  odds: (learned) => (x) => dot(learned.weights, widened(learned, x)),
};

/** Whatever a sum leaves over, told apart by one question after another ("more than this? and that less than so?"): any shape at all, if there is enough to learn it from. */
type Tree = { at: [number, number, number]; over: [number, number, number]; leaves: [number, number, number, number] };
export const trees: Formula<{ base: Float64Array; made: Tree[] }> = {
  name: "trees",
  fit: (cases, prior) => {
    const base = sum.fit(cases, prior);
    const plain = sum.odds(base);
    const size = prior.length;
    const CUTS = 15;
    const cuts = prior.map((_, i) => {
      const seen = cases.map(({ x }) => x[i]!).sort((a, b) => a - b);
      return [...new Set(Array.from({ length: CUTS }, (_, k) => seen[Math.floor(((k + 1) * seen.length) / (CUTS + 1))]!))];
    });
    const bins = cases.map(({ x }) => Uint8Array.from(cuts, (cut, i) => cut.filter((edge) => x[i]! > edge).length));
    const held = cases.map((_, i) => i % 5 === 0);
    const now = Float64Array.from(cases, ({ x }) => plain(x));
    const made: Tree[] = [];
    const off = () => cases.reduce((all, { hit, weight }, i) => {
      if (!held[i]) return all;
      const p = logistic(now[i]!);
      return all - weight * Math.log(Math.max(hit ? p : 1 - p, 1e-12));
    }, 0);
    let [best, kept] = [off(), 0];
    /** The question that tells these apart best, and what to answer on either side. */
    const ask = (which: number[], slope: Float64Array, curve: Float64Array) => {
      let found = { gain: 0, i: 0, bin: CUTS + 1, low: 0, high: 0 };
      const [allSlope, allCurve] = [which.reduce((s, k) => s + slope[k]!, 0), which.reduce((s, k) => s + curve[k]!, 0)];
      found.low = found.high = allSlope / (allCurve + 1);
      for (let i = 1; i < size; i++) {
        const [s, c] = [new Float64Array(CUTS + 1), new Float64Array(CUTS + 1)];
        for (const k of which) { s[bins[k]![i]!]! += slope[k]!; c[bins[k]![i]!]! += curve[k]!; }
        let [ls, lc] = [0, 0];
        for (let bin = 0; bin < cuts[i]!.length; bin++) {
          ls += s[bin]!; lc += c[bin]!;
          const [hs, hc] = [allSlope - ls, allCurve - lc];
          if (lc < 1 || hc < 1) continue;
          const gain = (ls * ls) / (lc + 1) + (hs * hs) / (hc + 1) - (allSlope * allSlope) / (allCurve + 1);
          if (gain > found.gain) found = { gain, i, bin, low: ls / (lc + 1), high: hs / (hc + 1) };
        }
      }
      return found;
    };
    const taught = cases.map((_, i) => i).filter((i) => !held[i]);
    for (let round = 0; round < 150 && round - kept < 10; round++) {
      const slope = Float64Array.from(cases, ({ hit, weight }, i) => weight * (hit - logistic(now[i]!)));
      const curve = Float64Array.from(cases, ({ weight }, i) => { const p = logistic(now[i]!); return weight * p * (1 - p); });
      const top = ask(taught, slope, curve);
      if (top.gain === 0) break;
      const [low, high] = [false, true].map((over) => ask(taught.filter((k) => bins[k]![top.i]! > top.bin === over), slope, curve)) as [typeof top, typeof top];
      const edge = ({ i, bin }: typeof top) => cuts[i]?.[bin] ?? Infinity;
      const STEP = 0.1;
      made.push({ at: [top.i, low.i, high.i], over: [edge(top), edge(low), edge(high)], leaves: [low.low * STEP, low.high * STEP, high.low * STEP, high.high * STEP] });
      cases.forEach(({ x }, i) => (now[i]! += answer(made.at(-1)!, x)));
      const cost = off();
      if (cost < best) [best, kept] = [cost, made.length];
    }
    made.length = kept;
    return { base, made };
  },
  odds: ({ base, made }) => (x) => made.reduce((all, tree) => all + answer(tree, x), dot(base, x)),
};
const answer = ({ at, over, leaves }: Tree, x: Float64Array) => {
  const side = x[at[0]!]! > over[0]! ? 1 : 0;
  return leaves[2 * side + (x[at[1 + side]!]! > over[1 + side]! ? 1 : 0)]!;
};

export const FORMULAS: Formula[] = [sum, pairs, trees];

/**
 * The formula that says best what came last after learning from what came
 * before. A later one in the list only takes the place of an earlier one if
 * it is better than luck would make it look. `cases` in the order they
 * happened; `missed`: how far off such a chance is from what happened.
 */
export function choose<C extends Case>(formulas: Formula[], cases: C[], prior: number[], missed: (one: C, alone: number) => number): { formula: Formula; marks: { name: string; off: number }[] } {
  const cut = Math.floor(cases.length * 0.75);
  const [before, after] = [cases.slice(0, cut), cases.slice(cut)];
  const told = formulas.map((formula) => {
    const fitted = before.some(({ hit }) => hit) ? formula.odds(formula.fit(before, prior)) : () => 0;
    return { formula, off: after.map((one) => missed(one, logistic(fitted(one.x)))) };
  });
  const best = told.reduce((a, b) => (byLuck(a.off, b.off) * (formulas.length - 1) < 1 - SURE ? b : a));
  const total = after.reduce((all, { weight }) => all + weight, 0) || 1;
  return { formula: best.formula, marks: told.map(({ formula: { name }, off }) => ({ name, off: off.reduce((a, b) => a + b, 0) / total })) };
}
