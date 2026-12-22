// Where to act: what the world did not foresee, who is waiting for the
// company, and where and when one more post would move most.
import type { Facts, Post } from "./facts.ts";
import { asker } from "./later.ts";
import { followersAt } from "./people.ts";
import type { Followers } from "./passing.ts";
import { above, countTail, striking } from "./solve.ts";
import { outlook, rangeOf, type Change, type Mover, type Range, type World } from "./world.ts";

const HOUR = 3_600_000;
const companyOf = ({ accounts }: Facts) => new Set(accounts.filter(({ company }) => company).map(({ person }) => person));

/** Person -> when something first passed between them and the company: either did something about the other or their posts, or they used a product. */
export function firstMet(facts: Facts): Map<number, number> {
  const company = companyOf(facts);
  const met = new Map<number, number>();
  const meet = (person: number, at: number) => { if (!company.has(person)) met.set(person, Math.min(met.get(person) ?? Infinity, at)); };
  for (const post of facts.posts) {
    for (const [reactor, { at, seenAt }] of post.reactors) {
      if (company.has(post.person)) meet(reactor, at ?? seenAt);
      else if (company.has(reactor)) meet(post.person, at ?? seenAt);
    }
  }
  for (const { from, to, at, seenAt } of facts.bonds) {
    if (company.has(to)) meet(from, at ?? seenAt);
    else if (company.has(from)) meet(to, at ?? seenAt);
  }
  facts.people.forEach(({ did }, person) => did.forEach(({ at, seenAt }) => meet(person, at ?? seenAt)));
  return met;
}

export type News = {
  /** Posts that got more than the earlier world held likely; of those it had seen, more than it held likely to come still. */
  posts: { post: string; metric: string; foretold: Range; actual: number }[];
  /** People who reacted more often than it held likely; of those it had never seen, more often than anyone usually does. */
  people: { accounts: string[]; expected: number; came: number }[];
  /** People who met the company for the first time since. */
  met: { accounts: string[]; at: number }[];
};

/** What happened since `before` that it did not foresee. `facts`: the same raw facts, known further. */
export function newsSince(before: World, facts: Facts): News {
  const since = before.facts.at;
  const ask = asker(before, facts);
  const known = new Set(before.facts.accounts.flatMap(({ id, person }) => (person >= 0 ? [id] : [])));
  const knew = new Set(facts.people.flatMap(({ accounts }, person) => (accounts.some((i) => known.has(facts.accounts[i]!.id)) ? [person] : [])));
  const numbers: (News["posts"][number] & { luck: number })[] = [];
  const crowd = new Map<number, { expected: number; came: number }>();
  const strangers = new Map<number, number>();
  let usual = 0;
  for (const post of facts.posts) {
    if (post.postedAt === null) continue;
    const asked = ask(post as Post & { postedAt: number });
    if (!asked) continue;
    for (const { metric, guess, actual } of asked.numbers) {
      numbers.push({ post: post.id, metric, foretold: rangeOf(guess), actual: Math.expm1(actual), luck: above(guess, actual) });
    }
    // Where nobody was seen reacting, it is not known that nobody did.
    if (!asked.likely?.length || post.reactors.size === 0) continue;
    for (const { person, chance } of asked.likely) {
      if (!crowd.has(person)) crowd.set(person, { expected: 0, came: 0 });
      const row = crowd.get(person)!;
      row.expected += chance;
      if (asked.reacted.has(person)) row.came += 1;
      usual += chance / asked.likely.length;
    }
    for (const person of post.reactors.keys()) if (!knew.has(person)) strangers.set(person, (strangers.get(person) ?? 0) + 1);
  }
  const accountsOf = ({ people, accounts }: Facts, person: number) => people[person]!.accounts.map((i) => accounts[i]!.id);
  const people = [
    ...[...crowd].map(([person, row]) => ({
      accounts: accountsOf(before.facts, person), ...row, luck: countTail(row.came, row.expected, before.facts.people[person]!.reactedTo.length),
    })),
    // That they came at all is why they are looked at; what may be more than luck is each time after.
    ...[...strangers].map(([person, came]) => ({ accounts: accountsOf(facts, person), expected: usual, came, luck: countTail(came - 1, usual, 0) })),
  ];
  return {
    posts: striking(numbers).map(({ luck: _, ...row }) => row),
    people: striking(people).map(({ luck: _, ...row }) => row),
    met: [...firstMet(facts)].filter(([, at]) => at > since)
      .map(([person, at]) => ({ accounts: accountsOf(facts, person), at })).sort((a, b) => b.at - a.at),
  };
}

/** Posts that answer or quote the company and that it has not reacted to, latest first. */
export function waiting(facts: Facts): string[] {
  const company = companyOf(facts);
  const toUs = (index: number | null) => index !== null && company.has(facts.posts[index]!.person);
  return facts.posts.filter((post) => !company.has(post.person) && (toUs(post.replyTo) || toUs(post.quoteOf)) && ![...company].some((person) => post.reactors.has(person)))
    .sort((a, b) => (b.postedAt ?? b.seenAt) - (a.postedAt ?? a.seenAt)).map(({ id }) => id);
}

export type Opening = {
  /** The post to answer; null for a post of one's own. */
  post: string | null;
  at: number;
  /** People known by name expected to react, and how many of them never met the company. */
  named: number;
  fresh: number;
  numbers: Change["numbers"];
  /** The likeliest of them. */
  people: Pick<Mover, "accounts" | "chance" | "why">[];
};

/** What one more post by this account would do, its words left open: at each of these times, or as an answer to each of these posts. `most`: how many of those expected to name. */
export function openings(world: World, account: string, where: { at: number; post: string | null }[], hours: number, most: number): Opening[] {
  const met = firstMet(world.facts);
  // The same people, as far as anyone has looked: who comes along with whom is the same for all of these.
  const actor = world.facts.accounts.find(({ id }) => id === account);
  const followers: Followers = world.people && actor ? followersAt(world.people, actor.channel, world.facts.at) : new Map();
  return where.map(({ at, post }) => {
    const { likely, numbers } = outlook(world, { account, at, text: null, format: null, replyTo: post }, hours, followers);
    return {
      post, at, numbers,
      named: likely.reduce((sum, { chance }) => sum + chance, 0),
      fresh: likely.reduce((sum, { person, chance }) => sum + (met.has(person) ? 0 : chance), 0),
      people: likely.slice(0, most).map(({ person, chance, why }) => ({
        accounts: world.facts.people[person]!.accounts.map((i) => world.facts.accounts[i]!.id), chance, why: why(),
      })),
    };
  });
}

/** Every hour of the day that follows. */
export const hoursFrom = (at: number): { at: number; post: null }[] =>
  Array.from({ length: 24 }, (_, i) => ({ at: Math.ceil(at / HOUR) * HOUR + i * HOUR, post: null }));
