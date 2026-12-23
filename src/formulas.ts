// The formulas that may say how what is to be seen turns into what comes of it:
// whether someone comes, what they do, how large a number gets. None is held to
// be the right one: they are asked about the latest part of what really
// happened, which they were not shown, and each has as much of a say as it is
// often right, for each thing foretold apart, and anew whenever more is known.
// To try another way of thinking, add it to the list.
import { FINE } from "./fine.ts";
import { belief, DAY, dot, fading, fitPlain, fitWeighed, halfLife, tail, type Loss } from "./solve.ts";

/** One case: what was to be seen (`x[0]` is always 1) and what came, and when. `of`: the post, and the person or account, it belongs to. */
export type Case = { at: number; x: Float32Array; y: number; weight: number; of: readonly [post: number, who: number] };
/** What is expected, from what is to be seen: log odds of a chance, or a size. */
export type Fitted = (x: Float32Array) => number;
/**
 * `fit` answers what was learned, as plain data that can be kept; `read` reads
 * it. `prior`: the weights to start from in a plain sum; most are 0. `loss`:
 * what it is to be off.
 */
export type Formula<T = any> = { name: string; fit: (cases: Case[], prior: number[], loss: Loss) => T; read: (learned: T) => Fitted };

/** The plain sum the others begin from: for the same cases it is found once. */
const found = new WeakMap<Case[], Float64Array>();
const sumOf = (cases: Case[], prior: number[], loss: Loss): Float64Array => {
  if (!found.has(cases)) found.set(cases, fitWeighed(cases, prior, loss));
  return found.get(cases)!;
};

/** As much of the weights as there is of what is seen. */
const plainly = (weights: ArrayLike<number>, x: Float32Array) => { let all = 0; for (let i = 0; i < x.length; i++) all += weights[i]! * x[i]!; return all; };

/** Everything adds up, each with its own weight. */
export const sum: Formula<Float64Array> = {
  name: "sum",
  fit: sumOf,
  read: (weights) => (x) => plainly(weights, x),
};

type Pairs = { weights: Float64Array; two: [number, number][]; middle: Float64Array; spread: Float64Array };
/** What is seen, and after it each of the pairs, multiplied. */
function widened({ two, middle, spread }: Omit<Pairs, "weights">, x: Float32Array): Float32Array {
  const wide = new Float32Array(x.length + two.length);
  wide.set(x);
  two.forEach(([a, b], k) => (wide[x.length + k] = ((x[a]! - middle[a]!) / spread[a]!) * ((x[b]! - middle[b]!) / spread[b]!)));
  return wide;
}

/** Two things together may do more, or less, than each apart. Every pair is tried on what the sum leaves over, and those there is most evidence for are weighed. */
export const pairs: Formula<Pairs> = {
  name: "pairs",
  fit: (cases, prior, loss) => {
    const plain = sumOf(cases, prior, loss);
    const total = cases.reduce((all, { weight }) => all + weight, 0);
    const [middle, square, none] = [new Float64Array(prior.length), new Float64Array(prior.length), new Float64Array(prior.length)];
    for (const { x, weight } of cases) for (let i = 0; i < x.length; i++) { if (x[i] === 0) none[i]! += weight; else { middle[i]! += (weight * x[i]!) / total; square[i]! += (weight * x[i]! * x[i]!) / total; } }
    // What is not so for most stays nothing where it is not so; anything else is taken from its middle.
    none.forEach((times, i) => { if (times > total / 2) middle[i] = 0; });
    const spread = square.map((all, i) => Math.sqrt(Math.max(all - middle[i]! ** 2, 0)));
    // What differs only as far as numbers can be written down does not differ.
    const varying = prior.flatMap((_, i) => (i > 0 && spread[i]! > 1e-5 * (1 + Math.abs(middle[i]!)) ? [i] : []));
    const n = varying.length;
    // What each pair would add, post by post: those before one post share their luck.
    const [lean, own, here] = [new Float64Array(n * n), new Float64Array(n * n), new Float64Array(n * n)];
    const [z, some] = [new Float64Array(n), new Int32Array(n)];
    for (const post of Map.groupBy(cases, ({ of }) => of[0]).values()) {
      here.fill(0);
      for (const { x, y, weight } of post) {
        const off = weight * loss.slope(dot(plain, x), y);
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
    const way = { two: tried.sort((a, b) => a.luck - b.luck).slice(0, FINE.pairs).map(({ two }) => two), middle, spread };
    return { ...way, weights: way.two.length === 0 ? plain : fitWeighed(cases.map((each) => ({ ...each, x: widened(way, each.x) })), [...prior, ...way.two.map(() => 0)], loss) };
  },
  read: ({ weights, two, middle, spread }) => (x) => {
    let all = plainly(weights, x);
    for (let k = 0; k < two.length; k++) { const a = two[k]![0], b = two[k]![1]; all += weights[x.length + k]! * ((x[a]! - middle[a]!) / spread[a]!) * ((x[b]! - middle[b]!) / spread[b]!); }
    return all;
  },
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
  fit: (cases, prior, loss) => {
    const base = sumOf(cases, prior, loss);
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
    const came = Float64Array.from(cases, ({ y }) => y);
    const weights = Float64Array.from(cases, ({ weight }) => weight);
    const fifth = new Map([...new Set(cases.map(({ of }) => of[0]))].map((post, k) => [post, k % FINE.held === 0]));
    const held = Uint8Array.from(cases, ({ of }) => (fifth.get(of[0]) ? 1 : 0));
    const start = Float64Array.from(cases, ({ x }) => dot(base, x));

    const grown = (depth: number): { made: Tree[]; off: number } => {
      const now = start.slice();
      const off = () => {
        let all = 0;
        for (let row = 0; row < n; row++) if (held[row]) all += weights[row]! * loss.cost(now[row]!, came[row]!);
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
        for (let row = 0; row < n; row++) { slope[row] = weights[row]! * loss.slope(now[row]!, came[row]!); curve[row] = weights[row]! * loss.curve(now[row]!, came[row]!); }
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
        // Where all came alike there would be no end of ever smaller gains.
        if (cost < best - FINE.gain) [best, kept] = [cost, made.length];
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
  read: ({ base, made }) => (x) => { let all = plainly(base, x); for (let k = 0; k < made.length; k++) all += answer(made[k]!, x); return all; },
};

export const FORMULAS: Formula[] = [sum, pairs, trees];

/** One formula's part in what is said: how far off it was on what came last, how much of a say that gives it, and what it learned from all. */
export type Voice = { name: string; off: number; say: number; learned: unknown };

/** What they say together, each as far as it has a say. */
export const together = (formulas: Formula[], said: Voice[]): Fitted => {
  const read = said.flatMap(({ name, say, learned }) => (say > 0 ? [{ say, of: formulas.find((each) => each.name === name)!.read(learned) }] : []));
  return (x) => { let sum = 0; for (let i = 0; i < read.length; i++) sum += read[i]!.say * read[i]!.of(x); return sum; };
};

/** What they said together of one of the cases that came last, before it was shown to them, and what came. */
export type Tested = { said: number; y: number; weight: number };

/** The same cases as they count by the end, where what was learned from them grows old so fast. */
export const aged = <C extends { at: number; weight: number }>(cases: C[], days: number, now = cases.at(-1)?.at ?? 0): C[] =>
  (days === Infinity ? cases : cases.map((each) => ({ ...each, weight: each.weight * fading(each.at, now, days) })));

/** Where each of the latest stretches begins, and where the last one ends. */
export const stretchesOf = (count: number): number[] => Array.from({ length: FINE.stretches + 1 }, (_, i) => Math.round(count * (1 - FINE.latest * (1 - i / FINE.stretches))));

/** How fast what these cases teach grows old, after how many days one counts half: found by foretelling each of the latest stretches from all that came before it. `cases` in the order they happened. */
export function lasting(cases: Case[], prior: number[], loss: Loss): number {
  const some = cases.filter((_, i) => i % Math.ceil(cases.length / FINE.fading) === 0);
  const cuts = stretchesOf(some.length);
  // Where all came alike there is nothing that could have changed.
  if (cuts[0]! < 2 || cuts[0] === some.length || some.every(({ y }) => y === some[0]!.y)) return Infinity;
  let near: ArrayLike<number> = prior;
  return halfLife((some.at(-1)!.at - some[0]!.at) / DAY, (days) => cuts.slice(1).flatMap((end, i) => {
    near = fitPlain(aged(some.slice(0, cuts[i]), days), prior, loss, near);
    return some.slice(cuts[i], end).map(({ x, y, weight }) => weight * loss.cost(dot(near, x), y));
  }), some.slice(cuts[0]).map(({ of }) => of[0]));
}

/**
 * Asks them all: each learns from what came before and is asked about what came
 * last, and then learns from all. `cases` in the order they happened. `days`:
 * how fast what they teach grows old.
 */
export function consult(formulas: Formula[], cases: Case[], prior: number[], loss: Loss, days = lasting(cases, prior, loss)): { said: Voice[]; tested: Tested[]; days: number } {
  const cut = Math.floor(cases.length * (1 - FINE.latest));
  const [before, after, all] = [aged(cases.slice(0, cut), days), cases.slice(cut), aged(cases, days)];
  const enough = before.some(({ y }) => y) && after.length > 0;
  const told = formulas.map((formula) => (enough ? formula.read(formula.fit(before, prior, loss)) : () => 0));
  const off = told.map((fitted) => after.map(({ x, y, weight }) => weight * loss.cost(fitted(x), y)));
  const say = belief(off, after.map((one) => one.of[0]));
  const total = after.reduce((all, { weight }) => all + weight, 0) || 1;
  return {
    days,
    said: formulas.map((formula, i) => ({ name: formula.name, off: off[i]!.reduce((sum, each) => sum + each, 0) / total, say: say[i]!, learned: say[i]! > 0 ? formula.fit(all, prior, loss) : null })),
    tested: after.map(({ x, y, weight }) => ({ y, weight, said: told.reduce((sum, fitted, i) => sum + say[i]! * fitted(x), 0) })),
  };
}
