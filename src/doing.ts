// What people do once they come: like it, answer it, share it, curse it, buy by
// way of it. To be there and to be for it are two things. For each kind there
// is, whether someone who came did it is learned from what they and others do of
// it otherwise, by the same formulas that say who comes. The kinds are those the
// data tells of, by whatever name.
import { consult, together, type Case, type Fitted, type Formula, type Voice } from "./formulas.ts";
import type { Acts } from "./memory.ts";
import { CHANCE, descend, dot, fitPlain, logit, mean } from "./solve.ts";
import { FINE } from "./fine.ts";

/** How much of what is done by this person, about this author, by the one about the other, about such words and such looks is of this kind; and whether the post is an answer. */
export const ACTS = ["own", "author", "tie", "near", "looks", "answer"] as const;
const SIZE = 1 + ACTS.length;

/** What was learned about one kind of thing people do. `effects`: as in `Learned`. */
export type Doing = { kind: string; said: Voice[]; odds: Fitted; effects: number[] };

/** A share seen, held to what is usual as firmly as `firm` sightings of it. */
export const held = (own: number, seen: number, usual: number, firm: number) => (own + firm * usual) / (seen + firm);

/** Reads what was done into `x` for the kind at `k`: first 1, then `ACTS`, and then whatever else is known of person and post (`rest`). */
export function readActs(acts: Acts, k: number, firm: number, answer: number, rest: ArrayLike<number> = []): Float32Array {
  const share = (of: number[], usual: number) => logit(held(Math.min(of[k + 1]!, of[0]!), of[0]!, usual, firm));
  const usual = (Math.min(acts.all[k + 1]!, acts.all[0]!) + 0.5) / (acts.all[0]! + 1);
  const [plain, own] = [logit(usual), share(acts.own, usual)];
  const near = acts.near?.[k];
  const x = new Float32Array(SIZE + rest.length);
  x[0] = 1;
  x[1] = own;
  x[2] = share(acts.author, usual) - plain;
  // Who never did anything about this author does so as anywhere.
  x[3] = acts.tie[0] === 0 ? 0 : share(acts.tie, held(Math.min(acts.own[k + 1]!, acts.own[0]!), acts.own[0]!, usual, firm)) - own;
  x[4] = near ? held(near.own, near.texts, acts.crowd, firm) - acts.crowd : 0;
  for (const look of acts.looks) x[5]! += share(look, usual) - plain;
  x[6] = answer;
  x.set(rest, SIZE);
  return x;
}

/** One person who came to a post. `did`: whether they did each kind, null where nobody could have seen it. */
export type Came = { of: readonly [post: number, person: number]; weight: number; acts: Acts; answer: number; rest: Float32Array; did: (0 | 1 | null)[] };

/** How likely each kind is, for someone who comes: `firm` is how much must be seen before it counts as much as what is usual. */
export function fitDoing(some: Came[], all: Came[], kinds: string[], rest: number, formulas: Formula[]): { doing: Doing[]; firm: number } {
  // What someone does of a kind carries over about one for one, unless the data says otherwise.
  const prior = Array.from({ length: SIZE + rest }, (_, i) => (i === 1 ? 1 : 0));
  const casesOf = (rows: Came[], k: number, firm: number, whole: boolean): Case[] =>
    rows.flatMap(({ of, weight, acts, answer, rest, did }) => (did[k] === null ? [] : [{ of, weight, y: did[k]!, x: readActs(acts, k, firm, answer, whole ? rest : []) }]));
  const cost = (firm: number) => kinds.reduce((sum, _, k) => {
    const cases = casesOf(some, k, firm, false);
    const weights = fitPlain(cases, prior.slice(0, SIZE), CHANCE);
    return sum + cases.reduce((all, { x, y, weight }) => all + weight * CHANCE.cost(dot(weights, x), y), 0);
  }, 0);
  const firm = kinds.length > 1 ? Math.exp(descend(([log]) => (Math.abs(log!) > 9 ? Infinity : cost(Math.exp(log!))), [0], 0.5, 0.5)[0]!) : 1;
  return {
    firm,
    doing: kinds.map((kind, k): Doing => {
      const cases = casesOf(all, k, firm, true);
      const { said } = consult(formulas, cases, prior, CHANCE);
      const odds = together(formulas, said);
      return { kind, said, odds, effects: effectsOf(cases, odds, prior.length) };
    }),
  };
}

/** Of each thing seen: how many times likelier it gets where there is as much more of it as cases usually differ by. */
export function effectsOf(cases: Case[], odds: Fitted, size: number): number[] {
  const total = cases.reduce((sum, { weight }) => sum + weight, 0) || 1;
  const asked = cases.filter((_, i) => i % Math.ceil(cases.length / FINE.shown) === 0);
  return Array.from({ length: size - 1 }, (_, k) => {
    const i = k + 1;
    const middle = cases.reduce((sum, { x, weight }) => sum + weight * x[i]!, 0) / total;
    const spread = Math.sqrt(cases.reduce((sum, { x, weight }) => sum + weight * (x[i]! - middle) ** 2, 0) / total);
    return Math.exp(mean(asked.map(({ x }) => {
      const further = x.slice();
      further[i]! += spread;
      return odds(further) - odds(x);
    })));
  });
}
