// When it is time to learn anew. What is known changes with every look at the
// world, but how people and numbers go is learned from all of it together, and a
// little more of the same hardly moves that. So what was learned holds until so
// much more was seen of any one kind of thing that it could be another.
import type { Facts } from "./facts.ts";
import { FINE } from "./fine.ts";

/** How often a count has grown by so much again. */
export const step = (count: number): number => (count === 0 ? 0 : 1 + Math.floor(Math.log(count) / Math.log1p(FINE.anew) + 1e-9));

/** How far each kind of thing has grown, in a word: while it is the same, there is nothing to learn anew. */
export function stageOf({ accounts, posts, people, bonds, world }: Facts): string {
  const counts = new Map<string, number>();
  const count = (kind: string[], times = 1) => { const name = JSON.stringify(kind); counts.set(name, (counts.get(name) ?? 0) + times); };
  for (const { channel, format, traits, numbers, reactors } of posts) {
    count(["post", channel]);
    if (format !== null) count(["trait", "format"]);
    for (const name of Object.keys(traits)) count(["trait", name]);
    for (const [metric, readings] of numbers) count(["number", channel, metric], readings.length);
    for (const { kinds } of reactors.values()) for (const kind of kinds.keys()) count(["did", channel, kind]);
  }
  for (const { channel, kind } of bonds) count(["bond", channel, kind]);
  for (const { did } of people) for (const { kind } of did) count(["product", kind]);
  for (const [who, seen] of [...accounts.map((account) => ["account", account] as const), ["world", world] as const]) {
    for (const [name, readings] of [...seen.numbers, ...seen.words]) count([who, name], readings.length);
  }
  return [...counts].map(([name, times]) => `${name} ${step(times)}`).sort().join(" ");
}
