// Whom to look at next, so that the same people are seen again and again:
// those nearest to the company first, going from person to person along
// reactions; among equals, whoever does more.
import type { Facts } from "./facts.ts";

export type Watched = { account: string; channel: string; handle: string; steps: number | null; did: number };

/** Person -> how many steps from the company, going from person to person along what they do about each other and their posts. Whoever no path leads to is not in it. */
export function stepsFromCompany(facts: Facts): Map<number, number> {
  const ties = facts.people.map(() => new Set<number>());
  for (const { person, reactors } of facts.posts) {
    for (const reactor of reactors.keys()) {
      ties[person]!.add(reactor);
      ties[reactor]!.add(person);
    }
  }
  for (const { from, to } of facts.bonds) {
    ties[from]!.add(to);
    ties[to]!.add(from);
  }
  const steps = new Map<number, number>();
  for (const { company, person } of facts.accounts) if (company) steps.set(person, 0);
  for (const [person, distance] of steps) {
    for (const other of ties[person]!) if (!steps.has(other)) steps.set(other, distance + 1);
  }
  return steps;
}

export function watch(facts: Facts): Watched[] {
  const steps = stepsFromCompany(facts);
  return facts.accounts
    .filter(({ person }) => person >= 0)
    .map(({ id, channel, handle, person }) => {
      const { posts, reactedTo } = facts.people[person]!;
      return { account: id, channel, handle, steps: steps.get(person) ?? null, did: posts.length + reactedTo.length };
    })
    .sort((a, b) => (a.steps ?? Infinity) - (b.steps ?? Infinity) || b.did - a.did
      || a.channel.localeCompare(b.channel) || a.handle.localeCompare(b.handle));
}
