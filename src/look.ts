// People as someone reads them: what they did, and apart from it what is guessed.
import type { Facts } from "./facts.ts";
import { paceAgainstUsual } from "./people.ts";
import { SURE } from "./solve.ts";
import type { World } from "./world.ts";

type Name = { id: string; channel: string; handle: string };
export type Listed = { accounts: Name[]; company: boolean; posts: number; reactions: number; reactedToThem: number; lastSeen: string | null };

const byPost = (facts: Facts) => (a: number, b: number) => (facts.posts[b]!.postedAt ?? 0) - (facts.posts[a]!.postedAt ?? 0);
const iso = (at: number | null) => (at === null ? null : new Date(at).toISOString());
const named = (facts: Facts, person: number): Name[] =>
  facts.people[person]!.accounts.map((i) => facts.accounts[i]!)
    .map(({ id, channel, handle }) => ({ id, channel, handle }));

/** Everyone, those who do most first. */
export function peopleIn(facts: Facts): Listed[] {
  return facts.people.map(({ accounts, posts, reactedTo }, person) => ({
    accounts: named(facts, person),
    company: accounts.some((i) => facts.accounts[i]!.company),
    posts: posts.length,
    reactions: reactedTo.length,
    reactedToThem: posts.reduce((sum, post) => sum + facts.posts[post]!.reactors.size, 0),
    lastSeen: iso([...posts, ...reactedTo].reduce<number | null>((last, post) => {
      const at = facts.posts[post]!.postedAt;
      return at !== null && (last === null || at > last) ? at : last;
    }, null)),
  }))
    .sort((a, b) => b.posts + b.reactions - a.posts - a.reactions || a.accounts[0]!.handle.localeCompare(b.accounts[0]!.handle));
}

export type Portrait = {
  accounts: Name[];
  facts: {
    /** `numbers`: what was last read of it. */
    posts: { id: string; at: string | null; text: string | null; channel: string; reactors: number; numbers: Record<string, number> }[];
    reactedTo: { id: string; at: string | null; text: string | null; author: Name; kinds: string[] }[];
    /** About whose posts they do something, and who does about theirs. */
    ties: { person: Name; theirs: number; back: number }[];
    /** Whom they follow or mention, by what it is called, and who does so to them. */
    bonds: { kind: string; to: Name[]; from: Name[] }[];
  };
  guesses: {
    /** Channel -> how many times as often as the usual person they react. */
    pace: { channel: string; times: number }[];
    /** Hour of the day (UTC) around which they are active; null when spread out or unseen. */
    hour: number | null;
  };
};

export function whoIs({ facts, people }: World, account: string): Portrait | null {
  const found = facts.accounts.find(({ id }) => id === account);
  if (!found || found.person < 0) return null;
  const { posts, reactedTo } = facts.people[found.person]!;
  const name = (person: number) => named(facts, person)[0]!;
  const ties = new Map<number, { theirs: number; back: number }>();
  const tie = (person: number, side: "theirs" | "back") => {
    if (!ties.has(person)) ties.set(person, { theirs: 0, back: 0 });
    ties.get(person)![side] += 1;
  };
  for (const post of reactedTo) tie(facts.posts[post]!.person, "theirs");
  for (const post of posts) for (const person of facts.posts[post]!.reactors.keys()) tie(person, "back");

  const self = people?.memory.selves.get(found.person);
  const pace = [...(self?.channels.keys() ?? [])].map((channel) => ({ channel, times: paceAgainstUsual(people!, found.person, channel) }));
  const [x, y] = self?.day ?? [0, 0];
  // Whether they keep to an hour more than luck would have it, were they there at any hour alike (Rayleigh).
  const steady = self && self.active > 0 && Math.exp(-(x * x + y * y) / self.active) < 1 - SURE;
  return {
    accounts: named(facts, found.person),
    facts: {
      posts: posts.toSorted(byPost(facts)).map((i) => facts.posts[i]!).map(({ id, postedAt, text, channel, reactors, numbers }) =>
        ({ id, at: iso(postedAt), text, channel, reactors: reactors.size, numbers: Object.fromEntries([...numbers].map(([metric, readings]) => [metric, readings.at(-1)!.value])) })),
      reactedTo: reactedTo.toSorted(byPost(facts)).map((i) => {
        const { id, text, person, reactors } = facts.posts[i]!;
        const { kinds, at } = reactors.get(found.person)!;
        return { id, at: iso(at), text, author: name(person), kinds: [...kinds.keys()] };
      }),
      ties: [...ties].map(([person, counts]) => ({ person: name(person), ...counts })).sort((a, b) => b.theirs + b.back - a.theirs - a.back || a.person.handle.localeCompare(b.person.handle)),
      bonds: Array.from(Map.groupBy(facts.bonds.filter(({ from, to }) => from === found.person || to === found.person), ({ kind }) => kind), ([kind, all]) => ({
        kind, to: [...new Set(all.filter(({ from }) => from === found.person).map(({ to }) => to))].map(name), from: [...new Set(all.filter(({ to }) => to === found.person).map(({ from }) => from))].map(name),
      })),
    },
    guesses: { pace, hour: steady ? Math.round(((Math.atan2(y, x) / (2 * Math.PI)) * 24 + 24) % 24) % 24 : null },
  };
}
