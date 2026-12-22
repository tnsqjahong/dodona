// What happened, arranged around people. Nothing here is a guess.
import type { RawAt } from "./raw.ts";

export type Reading = { at: number; value: number };

export type Post = {
  id: string;
  account: number;
  person: number;
  channel: string;
  seenAt: number;
  postedAt: number | null;
  text: string | null;
  format: string | null;
  replyTo: number | null;
  quoteOf: number | null;
  /** Metric -> what was read off it, oldest first. */
  numbers: Map<string, Reading[]>;
  /** People seen reacting to it, whatever the reaction was. `at` is when, if that was seen; `seenAt` when it was noticed. */
  reactors: Map<number, { kinds: Set<string>; at: number | null; seenAt: number }>;
};

export type Account = {
  id: string;
  channel: string;
  handle: string;
  company: boolean;
  person: number;
  numbers: Map<string, Reading[]>;
};

/** Something done with one of the company's products. `via`: the post it came by way of. */
export type Deed = { kind: string; product: string; via: number | null; at: number | null; seenAt: number };

/** One person: every account they said is theirs. */
export type Person = { accounts: number[]; posts: number[]; reactedTo: number[]; did: Deed[] };

export type Facts = { at: number; accounts: Account[]; people: Person[]; posts: Post[] };

/** The interaction by which a person says another account is theirs too. */
const SAME_PERSON = "same_as";

export function build(raw: RawAt): Facts {
  const accountIndex = new Map(raw.accounts.map((account, i) => [account.id, i]));
  const postIndex = new Map(raw.posts.map((post, i) => [post.id, i]));
  const account = (id: string) => accountIndex.get(id)!;

  const root = raw.accounts.map((_, i) => i);
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i]!)));
  for (const { kind, actor, account: other } of raw.interactions) {
    if (kind === SAME_PERSON && other !== null) root[find(account(other))] = find(account(actor));
  }
  // Besides the company itself, only those seen by this time are in the world.
  const seen = new Set(raw.accounts.flatMap(({ company }, i) => (company ? [i] : [])));
  for (const post of raw.posts) seen.add(account(post.author));
  for (const { actor, account: other } of raw.interactions) {
    seen.add(account(actor));
    if (other !== null) seen.add(account(other));
  }

  const people: Person[] = [];
  const personOf = new Map<number, number>();
  const accounts: Account[] = raw.accounts.map((stated, i) => {
    if (!seen.has(i)) return { ...stated, person: -1, numbers: new Map() };
    const top = find(i);
    if (!personOf.has(top)) personOf.set(top, people.push({ accounts: [], posts: [], reactedTo: [], did: [] }) - 1);
    const person = personOf.get(top)!;
    people[person]!.accounts.push(i);
    return { ...stated, person, numbers: new Map() };
  });

  const posts: Post[] = raw.posts.map((post, i) => {
    const author = accounts[account(post.author)]!;
    people[author.person]!.posts.push(i);
    return {
      id: post.id,
      account: account(post.author),
      person: author.person,
      channel: author.channel,
      seenAt: post.observedAt,
      postedAt: post.postedAt,
      text: post.text,
      format: post.format,
      replyTo: post.replyTo === null ? null : (postIndex.get(post.replyTo) ?? null),
      quoteOf: post.quoteOf === null ? null : (postIndex.get(post.quoteOf) ?? null),
      numbers: new Map(),
      reactors: new Map(),
    };
  });

  const react = (person: number, target: number, kind: string, at: number | null, seenAt: number) => {
    const post = posts[target]!;
    if (person === post.person) return;
    const before = post.reactors.get(person);
    if (before) {
      before.kinds.add(kind);
      if (at !== null && (before.at === null || at < before.at)) before.at = at;
      before.seenAt = Math.min(before.seenAt, seenAt);
    } else {
      post.reactors.set(person, { kinds: new Set([kind]), at, seenAt });
      people[person]!.reactedTo.push(target);
    }
  };
  for (const post of posts) {
    if (post.replyTo !== null) react(post.person, post.replyTo, "reply", post.postedAt, post.seenAt);
    if (post.quoteOf !== null) react(post.person, post.quoteOf, "quote", post.postedAt, post.seenAt);
  }
  for (const { actor, kind, post, product, via, at, observedAt } of raw.interactions) {
    const { person } = accounts[account(actor)]!;
    if (post !== null && postIndex.has(post)) react(person, postIndex.get(post)!, kind, at, observedAt);
    if (product !== null) people[person]!.did.push({ kind, product, via: via === null ? null : (postIndex.get(via) ?? null), at, seenAt: observedAt });
  }

  for (const { post, account: of, metric, value, observedAt } of raw.observations) {
    if (post !== null && !postIndex.has(post)) continue;
    const numbers = post !== null ? posts[postIndex.get(post)!]!.numbers : accounts[account(of!)]!.numbers;
    if (!numbers.has(metric)) numbers.set(metric, []);
    numbers.get(metric)!.push({ at: observedAt, value });
  }
  for (const { numbers } of [...posts, ...accounts]) {
    for (const readings of numbers.values()) readings.sort((a, b) => a.at - b.at);
  }
  return { at: raw.at, accounts, people, posts };
}
