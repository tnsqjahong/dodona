// The people as a map: whoever reacts to each other more than chance would have
// it lies close together. That everyone reacts to a famous account now and then
// says little; that someone does so three times as often as others says much.
import type { Facts } from "./facts.ts";
import { FINE } from "./fine.ts";
import { countTail, striking } from "./solve.ts";
import { stepsFromCompany } from "./watch.ts";

export type Map2D = {
  /** `x` and `y` between 0 and 1. `steps`: 0 is the company, 1 someone it met, null someone no path leads to. */
  people: { accounts: string[]; x: number; y: number; steps: number | null; did: number }[];
  /** Pairs of places in `people` who reacted to each other more than chance would have it: how often, and how many times as often as by chance. */
  ties: { a: number; b: number; times: number; over: number }[];
};

/** The `count` people nearest to the company; among equals those who do more. */
export function mapOf(facts: Facts, count: number): Map2D {
  const steps = stepsFromCompany(facts);
  const did = facts.people.map(({ posts, reactedTo }) => posts.length + reactedTo.length);
  const chosen = facts.people.map((_, person) => person)
    .sort((a, b) => (steps.get(a) ?? Infinity) - (steps.get(b) ?? Infinity) || did[b]! - did[a]! || a - b).slice(0, count);
  const place = new Map(chosen.map((person, i) => [person, i]));
  const times = new Map<string, { a: number; b: number; times: number }>();
  // How often each does something about others and others about them at all, to say what chance alone would tie.
  const [gave, got] = [facts.people.map(() => 0), facts.people.map(() => 0)];
  let all = 0;
  const pass = (from: number, to: number) => {
    gave[from]! += 1;
    got[to]! += 1;
    all += 1;
    const [one, other] = [place.get(from), place.get(to)];
    if (one === undefined || other === undefined) return;
    const [a, b] = one < other ? [one, other] : [other, one];
    const tie = times.get(`${a} ${b}`);
    if (tie) tie.times += 1;
    else times.set(`${a} ${b}`, { a, b, times: 1 });
  };
  for (const { person, reactors } of facts.posts) for (const reactor of reactors.keys()) pass(reactor, person);
  for (const { from, to } of facts.bonds) pass(from, to);
  const ties = striking([...times.values()].map((tie) => {
    const [a, b] = [chosen[tie.a]!, chosen[tie.b]!];
    const byChance = (gave[a]! * got[b]! + gave[b]! * got[a]!) / all;
    return { ...tie, over: tie.times / byChance, luck: countTail(tie.times, byChance) };
  })).map(({ luck: _, ...tie }) => tie);
  const at = settle(chosen.length, ties);
  return {
    people: chosen.map((person, i) => ({
      accounts: facts.people[person]!.accounts.map((account) => facts.accounts[account]!.id), ...at[i]!, steps: steps.get(person) ?? null, did: did[person]!,
    })),
    ties,
  };
}

/** Everyone pushes everyone away, ties pull together, and it cools until it rests (Fruchterman and Reingold). Always the same for the same people. */
function settle(n: number, ties: Map2D["ties"]): { x: number; y: number }[] {
  const rest = 1 / Math.sqrt(Math.max(n, 1));
  // A sunflower to start from: evenly spread, no two in one place.
  const at = Array.from({ length: n }, (_, i) => ({ x: Math.sqrt(i / n) * Math.cos(i * 2.399963), y: Math.sqrt(i / n) * Math.sin(i * 2.399963) }));
  const rounds = FINE.rest;
  for (let round = 0; round < rounds; round++) {
    const push = at.map(() => ({ x: 0, y: 0 }));
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < i; j++) {
        const [x, y] = [at[i]!.x - at[j]!.x, at[i]!.y - at[j]!.y];
        const force = (rest * rest) / Math.max(x * x + y * y, 1e-6);
        push[i]!.x += x * force; push[i]!.y += y * force;
        push[j]!.x -= x * force; push[j]!.y -= y * force;
      }
      // A pull to the middle, as strong as all the pushing is at the rim, keeps those without ties on the map.
      push[i]!.x -= at[i]!.x; push[i]!.y -= at[i]!.y;
    }
    for (const { a, b, over } of ties) {
      const [x, y] = [at[a]!.x - at[b]!.x, at[a]!.y - at[b]!.y];
      const force = (Math.hypot(x, y) / rest) * Math.log(over) * 0.3;
      push[a]!.x -= x * force; push[a]!.y -= y * force;
      push[b]!.x += x * force; push[b]!.y += y * force;
    }
    const warmth = 0.1 * (1 - round / rounds);
    at.forEach((spot, i) => {
      const length = Math.hypot(push[i]!.x, push[i]!.y) || 1;
      spot.x += (push[i]!.x / length) * Math.min(length, warmth);
      spot.y += (push[i]!.y / length) * Math.min(length, warmth);
    });
  }
  const [xs, ys] = [at.map(({ x }) => x), at.map(({ y }) => y)];
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  const span = Math.max(Math.max(...xs) - left, Math.max(...ys) - top) || 1;
  return at.map(({ x, y }) => ({ x: (x - left) / span, y: (y - top) / span }));
}
