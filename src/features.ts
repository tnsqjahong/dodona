// Whatever the data tells of posts, people and the world becomes a variable, by
// whatever name it came. Nothing here knows what any of it means: whether it
// matters, and how much, is for the data to say.
import { spansOf, type Facts, type Seen } from "./facts.ts";
import { FINE } from "./fine.ts";
import type { Traits } from "./raw.ts";
import { hashOf } from "./text.ts";

const HOUR = 3_600_000;

/** A post, or a draft, and someone who may meet it; `person` is null when it is about the post alone. */
export type Given = { at: number; channel: string; account: number; format: string | null; traits: Traits; person: number | null };
/**
 * One thing that may matter. `read` answers null where it was not seen.
 * `varies`: from person to person, from post to post, or from both to both.
 * `word`: whether something is so or not, so that 0 is nothing at all; any
 * other number is taken from its middle.
 */
export type Feature = { name: string; varies: "person" | "post" | "author" | "both"; word?: boolean; read: (given: Given) => number | null };

/** Sizes differ by multiples, and some things fall below zero. */
const scaled = (value: number) => Math.asinh(value);
/** What was seen last by then. What was only seen later may be what came of the post itself, and says nothing here. */
const by = <T extends { at: number }>(readings: T[] | undefined, at: number): T | null => readings?.findLast((reading) => reading.at <= at) ?? null;

const is = (word: string | null | undefined, wanted: string) => (word == null ? null : word === wanted ? 1 : 0);

/** A word, under the name it was told of; and all of them for each way of varying, in the order in which they get a place. */
type Word = [name: string, said: string];
export type Places = Map<Feature["varies"], Word[]>;
const called = ([name, said]: Word) => `${name}: ${said}`;

/** `spans`: over which times it is told how the world moved. `places`: filled with the words that get a place, or, where it is filled already, those that got one before. */
export function featuresIn(facts: Facts, spans: number[] = spansOf(facts), places: Places = new Map()): Feature[] {
  const features: Feature[] = [];
  const add = (name: string, varies: Feature["varies"], read: Feature["read"]) => features.push({ name, varies, read });
  const told: Told[] = [];
  const { accounts, posts, people, world } = facts;

  // Of the post itself: its format and whatever else was told of it.
  const looks = posts.map(({ format, traits }) => ({ ...traits, ...(format !== null && { format }) }) as Traits);
  const look = ({ format, traits }: Given, name: string) => (name === "format" ? format : traits[name]) ?? null;
  for (const name of new Set(looks.flatMap((traits) => Object.keys(traits)))) {
    const values = looks.flatMap((traits) => traits[name] ?? []);
    const sizes = values.filter((value) => typeof value === "number").length;
    if (sizes > 0) add(`post ${name}`, "post", (given) => { const value = look(given, name); return typeof value === "number" ? scaled(value) : null; });
    // Where only some have it, that they do says something of its own: what cost something is another thing than what cost nothing.
    if (sizes > 0 && sizes < posts.length) features.push({ name: `post ${name}: any`, varies: "post", word: true, read: (given) => (typeof look(given, name) === "number" ? 1 : 0) });
    told.push({ name: `post ${name}`, varies: "post", seen: values.filter((value) => typeof value === "string"), read: (given) => { const value = look(given, name); return typeof value === "string" ? value : null; } });
  }

  // Of whoever writes, and of whoever may react: the latter on this channel if they are there, else anywhere.
  const inOrder = new Map<string, Seen[]>();
  const seenOf = ({ person, channel }: Given): Seen[] => {
    const key = `${person} ${channel}`;
    if (!inOrder.has(key)) inOrder.set(key, people[person!]!.accounts.map((i) => accounts[i]!).sort((a, b) => Number(b.channel === channel) - Number(a.channel === channel)));
    return inOrder.get(key)!;
  };
  const known = (kind: keyof Seen) => new Set(accounts.flatMap((account) => [...account[kind].keys()]));
  for (const name of known("numbers")) {
    add(`author ${name}`, "author", ({ account, at }) => { const seen = by(accounts[account]!.numbers.get(name), at); return seen && scaled(seen.value); });
    add(`person ${name}`, "person", (given) => { const seen = seenOf(given).map(({ numbers }) => by(numbers.get(name), given.at)).find(Boolean); return seen ? scaled(seen.value) : null; });
  }
  for (const name of known("words")) {
    const author = ({ account, at }: Given) => by(accounts[account]!.words.get(name), at)?.value ?? null;
    const person = (given: Given) => seenOf(given).map(({ words }) => by(words.get(name), given.at)?.value).find(Boolean) ?? null;
    const values = accounts.flatMap(({ words }) => words.get(name)?.at(-1)?.value ?? []);
    told.push({ name: `author ${name}`, varies: "author", seen: values, read: author }, { name: `person ${name}`, varies: "person", seen: values, read: person });
    add(`person and author: same ${name}`, "person", (given) => { const theirs = author(given); return theirs === null ? null : is(person(given), theirs); });
    if (looks.some((traits) => typeof traits[name] === "string")) {
      add(`person and post: same ${name}`, "both", (given) => { const its = look(given, name); return typeof its === "string" ? is(person(given), its) : null; });
    }
  }

  // Of the world at large: how it stands, and how it moved over an hour, a day, a season.
  for (const [name, readings] of world.numbers) {
    const then = (at: number) => { const seen = by(readings, at); return seen ? scaled(seen.value) : null; };
    add(`world ${name}`, "post", ({ at }) => then(at));
    for (const span of spans) {
      add(`world ${name}: change in ${span < 48 * HOUR ? `${span / HOUR} hours` : `${Math.round(span / (24 * HOUR))} days`}`, "post", ({ at }) => {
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
type Told = { name: string; varies: Feature["varies"]; seen: string[]; read: (given: Given) => string | null };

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
    const features: Feature[] = own.map(([name, said]) => ({ name: called([name, said]), varies, word: true, read: (given) => is(readOf.get(name)?.(given), said) }));
    if (own.length < sorted.length) {
      const free = FINE.words - own.length;
      const where = new Map(sorted.slice(own.length).map((word) => { const hash = hashOf(called(word)); return [called(word), { place: (hash >>> 1) % free, sign: hash & 1 ? 1 : -1 }]; }));
      for (let place = 0; place < free; place++) {
        features.push({ name: `${varies}: rare words ${place + 1}`, varies, word: true, read: (given) => all.reduce((sum, { name, read }) => {
          const said = read(given);
          const rare = said === null ? undefined : where.get(called([name, said]));
          return rare?.place === place ? sum + rare.sign : sum;
        }, 0) });
      }
    }
    return features;
  }).flat();
}
