// All that may matter of a post and of whoever meets it, each a variable of its
// own: what every post has, and whatever the data tells of posts, people and the
// world, by whatever name it came. All that is asked goes by this one list.
// Nothing here knows what any of it means: whether it matters, for what, and how
// much, is for the data to say.
import { spansOf, type Facts, type Seen } from "./facts.ts";
import { FINE } from "./fine.ts";
import type { Traits } from "./raw.ts";
import type { Given } from "./sketch.ts";
import { hashOf } from "./text.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/**
 * One thing that may matter. `read` answers null where it was not seen, for a
 * post and someone who may meet it; who that is matters only where it varies by it.
 * `varies`: from person to person, from post to post, or from both to both.
 * `word`: whether something is so or not, so that 0 is nothing at all; any
 * other number is taken from its middle.
 */
export type Feature = { name: string; varies: "person" | "post" | "author" | "both"; word?: boolean; read: (given: Given, person: number) => number | null };

/** Sizes differ by multiples, and some things fall below zero. */
const scaled = (value: number) => Math.asinh(value);
/** What was seen last by then. What was only seen later may be what came of the post itself, and says nothing here. */
const by = <T extends { at: number }>(readings: T[] | undefined, at: number): T | null => readings?.findLast((reading) => reading.at <= at) ?? null;

const is = (word: string | null | undefined, wanted: string) => (word == null ? null : word === wanted ? 1 : 0);

/** A word, under the name it was told of; and all of them for each way of varying, in the order in which they get a place. */
type Word = [name: string, said: string];
export type Places = Map<Feature["varies"], Word[]>;
const called = ([name, said]: Word) => `${name}: ${said}`;

/** A length of time, in words. */
const inWords = (span: number) => (span < 2 * DAY ? `${span / HOUR} hours` : `${Math.round(span / DAY)} days`);

/** What every post has, whatever the data. */
function ofEveryPost({ posts }: Facts, spans: number[]): Feature[] {
  const size = (name: string, read: Feature["read"]): Feature => ({ name, varies: "post", read });
  const word = (name: string, read: (given: Given) => boolean): Feature => ({ name, varies: "post", word: true, read: (given) => (read(given) ? 1 : 0) });
  /** Something a post may have or not: that it has it at all says something of its own. */
  const some = (name: string, read: (given: Given) => number | null): Feature[] => [size(name, read), word(`${name}: any`, (given) => read(given) !== null)];
  const round = (name: string, length: number): Feature[] => [Math.cos, Math.sin].map((way) => size(`${name} ${way.name}`, ({ at }) => way((2 * Math.PI * (at % length)) / length)));
  return [
    ...some("length", ({ text }) => (text === null ? null : Math.log1p([...text].length))),
    ...round("day", DAY), ...round("week", 7 * DAY),
    // How things drift, in months.
    size("drift", ({ at }) => at / (30 * DAY)),
    ...some("gap", ({ at, last }) => (last === null ? null : Math.log1p((at - last.at) / HOUR))),
    ...some("again", ({ again }) => again),
    ...spans.map((span, i) => size(`air, ${inWords(span)}`, ({ air }) => air[i]!)),
    word("answer", ({ answers }) => answers), word("quote", ({ quotes }) => quotes),
    ...some("waited", ({ at, original }) => (original?.postedAt == null ? null : Math.log1p(Math.max(at - original.postedAt, 0) / HOUR))),
    // How large the original was by then.
    ...[...new Set(posts.flatMap(({ numbers }) => [...numbers.keys()]))].sort()
      .flatMap((metric) => some(`original ${metric}`, ({ at, original }) => { const seen = by(original?.numbers.get(metric), at); return seen && Math.log1p(seen.value); })),
  ];
}

/** `spans`: over which times it is told how the world moved. `places`: filled with the words that get a place, or, where it is filled already, those that got one before. */
export function featuresIn(facts: Facts, spans: number[] = spansOf(facts), places: Places = new Map()): Feature[] {
  const features: Feature[] = ofEveryPost(facts, spans);
  const add = (name: string, varies: Feature["varies"], read: Feature["read"]) => features.push({ name, varies, read });
  const told: Told[] = [];
  const { accounts, posts, people, world } = facts;

  // Of the post itself: its format and whatever else was told of it.
  const looks = posts.map(({ format, traits }) => ({ ...traits, ...(format !== null && { format }) }) as Traits);
  const look = ({ format, traits }: Given, name: string) => (name === "format" ? format : traits[name]) ?? null;
  for (const name of new Set(looks.flatMap((traits) => Object.keys(traits)))) {
    const values = looks.flatMap((traits) => traits[name] ?? []);
    if (values.some((value) => typeof value === "number")) {
      add(`post ${name}`, "post", (given) => { const value = look(given, name); return typeof value === "number" ? scaled(value) : null; });
      // What cost something is another thing than what cost nothing.
      features.push({ name: `post ${name}: any`, varies: "post", word: true, read: (given) => (typeof look(given, name) === "number" ? 1 : 0) });
    }
    told.push({ name: `post ${name}`, varies: "post", seen: values.filter((value) => typeof value === "string"), read: (given) => { const value = look(given, name); return typeof value === "string" ? value : null; } });
  }

  // Of whoever writes, and of whoever may react: the latter on this channel if they are there, else anywhere.
  const inOrder = new Map<string, Seen[]>();
  const seenOf = ({ channel }: Given, person: number): Seen[] => {
    const key = `${person} ${channel}`;
    if (!inOrder.has(key)) inOrder.set(key, people[person]!.accounts.map((i) => accounts[i]!).sort((a, b) => Number(b.channel === channel) - Number(a.channel === channel)));
    return inOrder.get(key)!;
  };
  const known = (kind: keyof Seen) => new Set(accounts.flatMap((account) => [...account[kind].keys()]));
  for (const name of known("numbers")) {
    add(`author ${name}`, "author", ({ account, at }) => { const seen = by(accounts[account]!.numbers.get(name), at); return seen && scaled(seen.value); });
    add(`person ${name}`, "person", (given, person) => { const seen = seenOf(given, person).map(({ numbers }) => by(numbers.get(name), given.at)).find(Boolean); return seen ? scaled(seen.value) : null; });
  }
  for (const name of known("words")) {
    const author = ({ account, at }: Given) => by(accounts[account]!.words.get(name), at)?.value ?? null;
    const personal = (given: Given, person: number) => seenOf(given, person).map(({ words }) => by(words.get(name), given.at)?.value).find(Boolean) ?? null;
    const values = accounts.flatMap(({ words }) => words.get(name)?.at(-1)?.value ?? []);
    told.push({ name: `author ${name}`, varies: "author", seen: values, read: author }, { name: `person ${name}`, varies: "person", seen: values, read: personal });
    add(`person and author: same ${name}`, "person", (given, person) => { const theirs = author(given); return theirs === null ? null : is(personal(given, person), theirs); });
    if (looks.some((traits) => typeof traits[name] === "string")) {
      add(`person and post: same ${name}`, "both", (given, person) => { const its = look(given, name); return typeof its === "string" ? is(personal(given, person), its) : null; });
    }
  }

  // Of the world at large: how it stands, and how it moved over an hour, a day, a season.
  for (const [name, readings] of world.numbers) {
    const then = (at: number) => { const seen = by(readings, at); return seen ? scaled(seen.value) : null; };
    add(`world ${name}`, "post", ({ at }) => then(at));
    for (const span of spans) {
      add(`world ${name}: change in ${inWords(span)}`, "post", ({ at }) => {
        const [now, before] = [then(at), then(at - span)];
        return now === null || before === null ? null : now - before;
      });
    }
  }
  for (const [name, readings] of world.words) {
    told.push({ name: `world ${name}`, varies: "post", seen: readings.map(({ value }) => value), read: ({ at }) => by(readings, at)?.value ?? null });
  }
  return [...features, ...placed(told, places)];
}

/** A word that may be told: `seen` is every time it was. */
type Told = { name: string; varies: Feature["varies"]; seen: string[]; read: (given: Given, person: number) => string | null };

/**
 * Every word is a variable, however rare: whether it was seen often enough to
 * say anything is found out when it is weighed. While there is room each has a
 * place of its own; beyond that the rarest share places, each with a sign of its
 * own, so that they get in each other's way as little as can be.
 */
function placed(told: Told[], places: Places): Feature[] {
  return Array.from(Map.groupBy(told, ({ varies }) => varies), ([varies, all]) => {
    if (!places.has(varies)) {
      const times = new Map<string, { word: Word; times: number }>();
      for (const { name, seen } of all) {
        for (const said of seen) {
          const key = JSON.stringify([name, said]);
          times.set(key, { word: [name, said], times: (times.get(key)?.times ?? 0) + 1 });
        }
      }
      places.set(varies, [...times.values()].sort((a, b) => b.times - a.times || called(a.word).localeCompare(called(b.word))).map(({ word }) => word));
    }
    const sorted = places.get(varies)!;
    const own = sorted.length <= FINE.words ? sorted : sorted.slice(0, FINE.words / 2);
    const readOf = new Map(all.map(({ name, read }) => [name, read]));
    const features: Feature[] = own.map(([name, said]) => ({ name: called([name, said]), varies, word: true, read: (given, person) => is(readOf.get(name)?.(given, person), said) }));
    if (own.length < sorted.length) {
      const free = FINE.words - own.length;
      const where = new Map(sorted.slice(own.length).map((word) => { const hash = hashOf(called(word)); return [called(word), { place: (hash >>> 1) % free, sign: hash & 1 ? 1 : -1 }]; }));
      for (let place = 0; place < free; place++) {
        features.push({ name: `${varies}: rare words ${place + 1}`, varies, word: true, read: (given, person) => all.reduce((sum, { name, read }) => {
          const said = read(given, person);
          const rare = said === null ? undefined : where.get(called([name, said]));
          return rare?.place === place ? sum + rare.sign : sum;
        }, 0) });
      }
    }
    return features;
  }).flat();
}
