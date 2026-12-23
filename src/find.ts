// The world as it can be asked: everyone and every post by whatever is known of
// them, each thing under its name. What matters, and what comes first, is for
// whoever asks to say; nothing is chosen for them here.
import type { Facts } from "./facts.ts";
import type { Map2D } from "./map.ts";
import { firstMet } from "./openings.ts";

/** `has`: a text with this in it, or a list with such a one. `known`: whether it is known at all (`value` true or false). Any other condition is not met by what is not known. */
export type Condition = { name: string; is: "=" | "!=" | ">" | "<" | ">=" | "<=" | "has" | "known"; value: string | number | boolean };
export type Question = {
  of: "people" | "posts";
  /** All of these must hold. */
  where?: Condition[] | undefined;
  /** Without it they come in no order that means anything. */
  sort?: { by: string; down?: boolean | undefined } | undefined;
  /** An account: everyone is then also told by how far from it they lie on the map (`away`). */
  near?: string | undefined;
  count?: number | undefined; from?: number | undefined;
};

type Account = { id: string; channel: string; handle: string };
export type FoundPerson = {
  accounts: Account[]; company: boolean;
  /** Whether anything ever passed between them and the company. */
  met: boolean;
  /** Whatever was last told of them: followers, country, bio. */
  told: Record<string, number | string>;
  posts: number;
  /** How many posts they did something about, how often each kind of thing, and how many people did something about theirs. */
  reactions: number; did: Record<string, number>; drew: number;
  /** When they last did something, and when something of their own was last seen; null if that never was. */
  last: string | null; looked: string | null;
  away?: number;
};
export type FoundPost = {
  id: string; channel: string; at: string | null; text: string | null; format: string | null; traits: Record<string, number | string>;
  by: Account & { company: boolean };
  /** The posts it answers and quotes. */
  answers: string | null; quotes: string | null;
  /** What was last read of it, how often it was read, and when last. */
  numbers: Record<string, number>; readings: number; looked: string;
  /** How many people did something about it, and how many each kind of thing. */
  reactors: number; did: Record<string, number>;
};
export type Found = { total: number; found: (FoundPerson | FoundPost)[] };

const iso = (at: number | null) => (at === null ? null : new Date(at).toISOString());
/** What can be asked for but is too long to be told of everyone. */
const quietly = <T extends object>(row: T, more: Record<string, () => unknown>): T => {
  for (const [name, get] of Object.entries(more)) Object.defineProperty(row, name, { get, enumerable: false });
  return row;
};
const tallied = (kinds: Iterable<string>) => { const counts: Record<string, number> = {}; for (const kind of kinds) counts[kind] = (counts[kind] ?? 0) + 1; return counts; };

function peopleOf({ accounts, people, posts, bonds }: Facts, met: Map<number, number>): FoundPerson[] {
  const bound = Map.groupBy(bonds, ({ from }) => from);
  return people.map((person, i) => {
    const mine = person.accounts.map((account) => accounts[account]!);
    const did = person.reactedTo.map((post) => posts[post]!.reactors.get(i)!);
    const told = Object.fromEntries(mine.flatMap(({ numbers, words }) => [...[...numbers].map(([name, all]) => [name, all.at(-1)!.value] as const), ...[...words].map(([name, all]) => [name, all.at(-1)!.value] as const)]));
    const when = [...person.posts.map((post) => posts[post]!.postedAt), ...did.map(({ at }) => at), ...person.did.map(({ at }) => at)].filter((at) => at !== null);
    const seen = [...person.posts.map((post) => posts[post]!.seenAt), ...mine.flatMap(({ numbers, words }) => [...numbers.values(), ...words.values()].map((all) => all.at(-1)!.at))];
    const latest = (all: number[]) => (all.length ? all.reduce((a, b) => Math.max(a, b)) : null);
    return quietly<FoundPerson>({
      accounts: mine.map(({ id, channel, handle }) => ({ id, channel, handle })), company: mine.some(({ company }) => company), met: met.has(i), told,
      posts: person.posts.length, reactions: person.reactedTo.length,
      did: tallied([...did.flatMap(({ kinds }) => [...kinds.keys()]), ...person.did.map(({ kind }) => kind), ...(bound.get(i) ?? []).map(({ kind }) => kind)]),
      drew: new Set(person.posts.flatMap((post) => [...posts[post]!.reactors.keys()])).size, last: iso(latest(when)), looked: iso(latest(seen)),
    }, {
      id: () => mine.map(({ id }) => id), handle: () => mine.map(({ handle }) => handle), channel: () => mine.map(({ channel }) => channel),
      wrote: () => person.posts.flatMap((post) => posts[post]!.text ?? []), cameFor: () => person.reactedTo.flatMap((post) => posts[post]!.text ?? []),
      about: () => [...person.posts, ...person.reactedTo].flatMap((post) => posts[post]!.text ?? []),
      cameTo: () => [...new Set(person.reactedTo.map((post) => posts[post]!.account))].flatMap((account) => [accounts[account]!.id, accounts[account]!.handle]),
    });
  });
}

function postsOf({ accounts, people, posts }: Facts): FoundPost[] {
  return posts.map(({ id, account, channel, postedAt, seenAt, text, format, traits, replyTo, quoteOf, numbers, reactors }) => {
    const { id: by, handle, company } = accounts[account]!;
    const read = [...new Set([...numbers.values()].flatMap((all) => all.map(({ at }) => at)))];
    return quietly<FoundPost>({
      id, channel, at: iso(postedAt), text, format, traits, by: { id: by, channel, handle, company },
      answers: replyTo === null ? null : posts[replyTo]!.id, quotes: quoteOf === null ? null : posts[quoteOf]!.id,
      numbers: Object.fromEntries([...numbers].map(([metric, all]) => [metric, all.at(-1)!.value])), readings: read.length, looked: iso(read.reduce((a, b) => Math.max(a, b), seenAt))!,
      reactors: reactors.size, did: tallied([...reactors.values()].flatMap(({ kinds }) => [...kinds.keys()])),
    }, { who: () => [...reactors.keys()].flatMap((person) => people[person]!.accounts.flatMap((each) => [accounts[each]!.id, accounts[each]!.handle])) });
  });
}

/** What is told under a name; "numbers.views" is the views among the numbers. */
function under(row: object, name: string): unknown {
  const dot = name.indexOf(".");
  const [head, rest] = dot < 0 ? [name, null] : [name.slice(0, dot), name.slice(dot + 1)];
  const value = Object.hasOwn(row, head) ? (row as Record<string, unknown>)[head] : undefined;
  return rest === null ? value : value !== null && typeof value === "object" && Object.hasOwn(value, rest) ? (value as Record<string, unknown>)[rest] : undefined;
}
/** All the names under which anything is told. */
const namesIn = (rows: object[]): Set<string> => new Set(rows.flatMap((row) => Object.getOwnPropertyNames(row).flatMap((name) => {
  const value = Object.getOwnPropertyDescriptor(row, name)!.value as unknown;
  return value !== null && typeof value === "object" && !Array.isArray(value) ? Object.keys(value).map((each) => `${name}.${each}`) : [name];
})));

/** Numbers by size, times by which came first, words by their letters. */
function against(a: unknown, b: unknown): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  const [x, y] = [Date.parse(String(a)), Date.parse(String(b))];
  return typeof a === "string" && /^\d{4}-\d\d-\d\d/.test(a) && !Number.isNaN(x) && !Number.isNaN(y) ? x - y : String(a).localeCompare(String(b));
}
function holds(row: object, { name, is, value }: Condition): boolean {
  const told = under(row, name);
  const known = told !== undefined && told !== null && !(Array.isArray(told) && told.length === 0);
  if (is === "known") return known === value;
  if (!known) return false;
  const each = Array.isArray(told) ? told : [told];
  if (is === "has") return each.some((one) => String(one).toLowerCase().includes(String(value).toLowerCase()));
  if (is === "!=") return each.every((one) => one !== value);
  return each.some((one) => { const far = against(one, value); return is === "=" ? one === value : is === ">" ? far > 0 : is === "<" ? far < 0 : is === ">=" ? far >= 0 : far <= 0; });
}

/** `map`: needed only to ask who lies near someone. */
export function find(facts: Facts, { of, where = [], sort, near, count = 100, from = 0 }: Question, map?: Pick<Map2D, "people">): Found {
  const rows: (FoundPerson | FoundPost)[] = of === "people" ? peopleOf(facts, firstMet(facts)) : postsOf(facts);
  if (near !== undefined) {
    const spots = new Map(map?.people.flatMap((spot) => spot.accounts.map((id) => [id, spot] as const)));
    const here = spots.get(near);
    if (!here || of !== "people") throw new Error(here ? "only people lie near someone" : `not on the map: ${near}`);
    for (const row of rows as FoundPerson[]) { const spot = spots.get(row.accounts[0]!.id); if (spot) row.away = Math.hypot(spot.x - here.x, spot.y - here.y); }
  }
  const names = namesIn(rows);
  for (const name of [...where.map((each) => each.name), ...(sort ? [sort.by] : [])]) if (rows.length && !names.has(name)) throw new Error(`nothing is told of ${of} under "${name}"; there is ${[...names].sort().join(", ")}`);
  const found = rows.filter((row) => where.every((each) => holds(row, each)));
  if (sort) {
    const told = new Map(found.map((row) => [row, under(row, sort.by)] as const));
    // What is not known comes last, whichever way it goes.
    found.sort((a, b) => { const [x, y] = [told.get(a) ?? null, told.get(b) ?? null]; return x === null || y === null ? Number(x === null) - Number(y === null) : against(x, y) * (sort.down ? -1 : 1); });
  }
  return { total: found.length, found: found.slice(from, from + count) };
}
