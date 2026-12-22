// What happened, arranged around people. Nothing here is a guess.
import type { RawAt, Traits } from "./raw.ts";

export type Reading = { at: number; value: number };
/** What was seen of something under any name, oldest first: numbers, and words. */
export type Seen = { numbers: Map<string, Reading[]>; words: Map<string, { at: number; value: string }[]> };

/** When something was done, if that was seen, and when it was noticed. */
export type When = { at: number | null; seenAt: number };

export type Post = {
  id: string;
  account: number;
  person: number;
  channel: string;
  seenAt: number;
  postedAt: number | null;
  text: string | null;
  format: string | null;
  traits: Traits;
  replyTo: number | null;
  quoteOf: number | null;
  /** Metric -> what was read off it, oldest first. */
  numbers: Map<string, Reading[]>;
  /** People seen doing something about it: what they did, each kind with when; and when they first did anything. Buying by way of it is one of those things. */
  reactors: Map<number, When & { kinds: Map<string, When> }>;
};

export type Account = {
  id: string;
  channel: string;
  handle: string;
  company: boolean;
  person: number;
} & Seen;

/** Something done with one of the company's products, from this account. `via`: the post it came by way of. */
export type Deed = When & { kind: string; product: string; via: number | null; account: number };
/** Something one person did about another, not about a post: followed them, mentioned them. */
export type Bond = When & { from: number; to: number; kind: string; channel: string };

/** One person: every account they said is theirs. */
export type Person = { accounts: number[]; posts: number[]; reactedTo: number[]; did: Deed[] };

/** `deeds`: the kinds of things done with the products that were ever seen coming by way of a post. They are among the numbers of the company's posts. */
export type Facts = { at: number; accounts: Account[]; people: Person[]; posts: Post[]; bonds: Bond[]; deeds: Set<string>; world: Seen };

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
    if (!seen.has(i)) return { ...stated, person: -1, numbers: new Map(), words: new Map() };
    const top = find(i);
    if (!personOf.has(top)) personOf.set(top, people.push({ accounts: [], posts: [], reactedTo: [], did: [] }) - 1);
    const person = personOf.get(top)!;
    people[person]!.accounts.push(i);
    return { ...stated, person, numbers: new Map(), words: new Map() };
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
      traits: post.traits ?? {},
      replyTo: post.replyTo === null ? null : (postIndex.get(post.replyTo) ?? null),
      quoteOf: post.quoteOf === null ? null : (postIndex.get(post.quoteOf) ?? null),
      numbers: new Map(),
      reactors: new Map(),
    };
  });

  const earlier = (a: When, b: When): When => ({ at: a.at === null ? b.at : b.at === null ? a.at : Math.min(a.at, b.at), seenAt: Math.min(a.seenAt, b.seenAt) });
  const react = (person: number, target: number, kind: string, when: When) => {
    const post = posts[target]!;
    if (person === post.person) return;
    const before = post.reactors.get(person);
    if (!before) people[person]!.reactedTo.push(target);
    const kinds = before?.kinds ?? new Map<string, When>();
    kinds.set(kind, kinds.has(kind) ? earlier(kinds.get(kind)!, when) : when);
    post.reactors.set(person, { ...(before ? earlier(before, when) : when), kinds });
  };
  for (const post of posts) {
    if (post.replyTo !== null) react(post.person, post.replyTo, "reply", { at: post.postedAt, seenAt: post.seenAt });
    if (post.quoteOf !== null) react(post.person, post.quoteOf, "quote", { at: post.postedAt, seenAt: post.seenAt });
  }
  const bonds: Bond[] = [];
  for (const { actor, kind, post, account: other, product, via, at, observedAt } of raw.interactions) {
    const { person, channel } = accounts[account(actor)]!;
    const when = { at, seenAt: observedAt };
    if (post !== null && postIndex.has(post)) react(person, postIndex.get(post)!, kind, when);
    if (other !== null && kind !== SAME_PERSON) {
      const to = accounts[account(other)]!.person;
      if (to !== person) bonds.push({ from: person, to, kind, channel, ...when });
    }
    if (product !== null) {
      const by = via === null ? null : (postIndex.get(via) ?? null);
      people[person]!.did.push({ kind, product, via: by, account: account(actor), ...when });
      if (by !== null) react(person, by, kind, when);
    }
  }

  const world: Seen = { numbers: new Map(), words: new Map() };
  const note = <T>(on: Map<string, T[]>, name: string, reading: T) => {
    if (!on.has(name)) on.set(name, []);
    on.get(name)!.push(reading);
  };
  const of = (id: string | null) => (id === null ? world : accounts[account(id)]!);
  for (const { post, account: whose, metric, value, observedAt } of raw.observations) {
    if (post === null) note(of(whose).numbers, metric, { at: observedAt, value });
    else if (postIndex.has(post)) note(posts[postIndex.get(post)!]!.numbers, metric, { at: observedAt, value });
  }
  for (const { account: whose, name, value, observedAt } of raw.words ?? []) note(of(whose).words, name, { at: observedAt, value });
  // A person goes by the account they do most with.
  const does = accounts.map(() => 0);
  for (const post of posts) does[post.account]! += 1;
  for (const { actor, post } of raw.interactions) if (post !== null) does[account(actor)]! += 1;
  for (const person of people) person.accounts.sort((a, b) => does[b]! - does[a]!);
  const deeds = countDeeds(posts, people, (post) => accounts[post.account]!.company && !raw.unwatched?.has(post.id));
  for (const { numbers } of [...posts, ...accounts, world]) for (const readings of numbers.values()) readings.sort((a, b) => a.at - b.at);
  for (const { words } of [...accounts, world]) for (const readings of words.values()) readings.sort((a, b) => a.at - b.at);
  return { at: raw.at, accounts, people, posts, bonds, deeds, world };
}

/**
 * Counts, on each of the company's posts, what was done with the products by
 * way of it, each time the company told of such things. A post nobody came by
 * way of has a real zero from the first such telling after it.
 */
function countDeeds(posts: Post[], people: Person[], own: (post: Post) => boolean): Set<string> {
  const did = people.flatMap(({ did }) => did);
  const through = Map.groupBy(did.filter(({ via }) => via !== null), ({ via }) => via!);
  const kinds = new Set([...through].flatMap(([post, rows]) => (own(posts[post]!) ? rows.map(({ kind }) => kind) : [])));
  // That one kind of thing was told says nothing of another.
  const told = new Map([...kinds].map((kind) => [kind, [...new Set(did.filter((deed) => deed.kind === kind).map(({ seenAt }) => seenAt))].sort((a, b) => a - b)]));
  posts.forEach((post, i) => {
    if (!own(post) || post.postedAt === null) return;
    for (const kind of kinds) {
      const since = told.get(kind)!.filter((at) => at >= post.postedAt!);
      const seen = (through.get(i) ?? []).filter((deed) => deed.kind === kind).map(({ seenAt }) => seenAt);
      const readings = since.map((at) => ({ at, value: seen.filter((time) => time <= at).length }));
      // Between two changes the first and the last telling say it all.
      const kept = readings.filter(({ value }, k) => value !== readings[k - 1]?.value || value !== readings[k + 1]?.value);
      if (kept.length > 0) post.numbers.set(kind, kept);
    }
  });
  return kinds;
}

/** The people seen at a post by some time: whoever wrote it and whoever had reacted. */
export const thereAt = ({ person, reactors }: Post, time: number): Set<number> =>
  new Set([person, ...[...reactors].flatMap(([reactor, { at, seenAt }]) => ((at ?? seenAt) <= time ? [reactor] : []))]);

/** Something an account said, and when. */
export type Said = { at: number; text: string | null };

/** Account -> all it said, oldest first. */
export function saidBy(facts: Facts): Map<number, Said[]> {
  const times = new Map<number, Said[]>();
  for (const post of facts.posts) {
    if (post.postedAt === null) continue;
    if (!times.has(post.account)) times.set(post.account, []);
    times.get(post.account)!.push({ at: post.postedAt, text: post.text });
  }
  for (const list of times.values()) list.sort((a, b) => a.at - b.at);
  return times;
}

export const lastBefore = (said: Said[] | undefined, time: number): Said | null => said?.findLast(({ at }) => at < time) ?? null;

/** Times to look back over, from an hour to as long as anything was seen, each four times the one before. Which of them matters is for the data to say. */
export function spansOf({ posts }: Facts): number[] {
  const times = posts.flatMap(({ postedAt }) => postedAt ?? []);
  const whole = times.reduce((last, time) => Math.max(last, time), -Infinity) - times.reduce((first, time) => Math.min(first, time), Infinity);
  const spans: number[] = [];
  for (let span = 3_600_000; span <= whole; span *= 4) spans.push(span);
  return spans;
}
