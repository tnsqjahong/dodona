// What really came of posts, person by person, and what that taught the world.
import type { Facts } from "./facts.ts";
import type { Raw } from "./raw.ts";
import { mean } from "./solve.ts";
import { compare, type Action, type Comparison, type Goal, type World } from "./world.ts";

const DAY = 86_400_000;

export type Came = {
  /** Accounts of this one person. */
  accounts: string[];
  /** How they reacted; none for someone only seen coming by way of the posts. */
  kinds: string[];
  at: number | null;
  /** Whether they were in the world before the posts appeared. */
  known: boolean;
  /** Whether nothing between them and the company was seen before. */
  first: boolean;
  /** What they did with the company's products from then on. `through`: by way of these posts. */
  then: { kind: string; product: string; at: number | null; through: boolean }[];
};

/** Everyone who reacted to these posts or came by way of them. The company itself does not count. */
export function cameOf(facts: Facts, ids: string[]): Came[] {
  const wanted = new Set(ids);
  const posts = new Set(facts.posts.flatMap(({ id }, i) => (wanted.has(id) ? [i] : [])));
  const start = Math.min(...[...posts].map((i) => facts.posts[i]!.postedAt ?? facts.posts[i]!.seenAt));
  const company = new Set(facts.accounts.filter((account) => account.company).map(({ person }) => person));
  const through = (via: number | null) => via !== null && posts.has(via);

  const came = new Map<number, { kinds: Set<string>; at: number | null }>();
  for (const i of posts) {
    for (const [person, { kinds, at }] of facts.posts[i]!.reactors) {
      const before = came.get(person);
      came.set(person, {
        kinds: new Set([...(before?.kinds ?? []), ...kinds]),
        at: before?.at != null && (at === null || before.at < at) ? before.at : at,
      });
    }
  }
  facts.people.forEach(({ did }, person) => {
    if (!came.has(person) && did.some(({ via }) => through(via))) came.set(person, { kinds: new Set(), at: null });
  });

  return [...came].filter(([person]) => !company.has(person)).map(([person, { kinds, at }]) => {
    const { accounts, posts: own, reactedTo, did } = facts.people[person]!;
    const earlier = (row: { at: number | null; seenAt: number }) => (row.at ?? row.seenAt) < start;
    const reacted = reactedTo.map((i) => facts.posts[i]!).filter((post) => earlier(post.reactors.get(person)!));
    const answered = own.some((i) => [...facts.posts[i]!.reactors].some(([other, row]) => company.has(other) && earlier(row)));
    const dealt = did.some(earlier);
    return {
      accounts: accounts.map((i) => facts.accounts[i]!.id), kinds: [...kinds], at,
      known: dealt || reacted.length > 0 || own.some((i) => facts.posts[i]!.seenAt < start),
      first: !dealt && !answered && !reacted.some((post) => company.has(post.person)),
      then: did.filter((deed) => through(deed.via) || (deed.at ?? deed.seenAt) >= (at ?? start))
        .map((deed) => ({ kind: deed.kind, product: deed.product, at: deed.at, through: through(deed.via) })),
    };
  });
}

/** The same raw facts as if nobody had looked yet at what came of these posts. */
export function unseen(raw: Raw, posts: ReadonlySet<string>): Raw {
  const of = (post: string | null) => post !== null && posts.has(post);
  return {
    accounts: raw.accounts,
    posts: raw.posts.map((post) => ({
      ...post, replyTo: of(post.replyTo) ? null : post.replyTo, quoteOf: of(post.quoteOf) ? null : post.quoteOf,
    })),
    interactions: raw.interactions.filter(({ post, via }) => !of(post) && !of(via)),
    observations: raw.observations.filter(({ post }) => !of(post)),
  };
}

export type Lesson = {
  before: Comparison;
  after: Comparison;
  /**
   * For each candidate, the people it moves differently now, the largest
   * change first. `before` is null for someone the results made known.
   */
  people: { accounts: string[]; before: number | null; after: number }[][];
};

/**
 * What results taught: the same question asked of the world without them
 * (`unseen`) and with them. It is asked about days still to come, at the same
 * hours, since both worlds already hold the days that passed.
 */
export function lesson(without: World, world: World, candidates: Action[][], hours: number, goal: Goal | null = null): Lesson {
  const first = Math.min(...candidates.flat().map(({ at }) => at));
  const moved = Math.max(0, Math.ceil((world.facts.at - first) / DAY)) * DAY;
  const asked = candidates.map((actions) => actions.map((action) => ({ ...action, at: action.at + moved })));
  const [before, after] = [compare(without, asked, hours, goal), compare(world, asked, hours, goal)];
  return {
    before, after,
    people: after.changes.map(({ movers }, i) => {
      const was = new Map(before.changes[i]!.movers.flatMap(({ accounts, chance }) => accounts.map((id) => [id, chance])));
      const change = (row: { before: number | null; after: number }) => Math.abs(row.after - (row.before ?? 0));
      return movers.map(({ accounts, chance }) => ({ accounts, before: was.get(accounts[0]!) ?? null, after: chance }))
        .filter((row) => change(row) > 0).sort((a, b) => change(b) - change(a));
    }),
  };
}

/** A number that was foretold and then came. */
export type Kept = { channel: string; metric: string; low: number; middle: number; high: number; actual: number };

/** How foretold numbers have held up: the typical multiple they were off by, and the share within the range. */
export function record(kept: Kept[]): { channel: string; metric: string; count: number; off: number; inRange: number }[] {
  return [...Map.groupBy(kept, ({ channel, metric }) => JSON.stringify([channel, metric])).values()].map((rows) => ({
    channel: rows[0]!.channel, metric: rows[0]!.metric, count: rows.length,
    off: Math.exp(mean(rows.map(({ middle, actual }) => Math.abs(Math.log1p(actual) - Math.log1p(middle))))),
    inRange: mean(rows.map(({ low, high, actual }) => (actual >= low && actual <= high ? 1 : 0))),
  }));
}
