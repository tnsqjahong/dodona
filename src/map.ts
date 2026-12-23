// The people as a map: whoever moves for the same things lies close together,
// be it the same posts, the same people or the same words. Nobody says what
// those things are; what everyone moves for says little, and what few do much.
import type { Facts } from "./facts.ts";
import { FINE } from "./fine.ts";
import { random } from "./solve.ts";

type Spot = { x: number; y: number };
export type Map2D = {
  /** Only how far apart they lie says anything. `did`: how much was seen of them. */
  people: ({ accounts: string[]; company: boolean; did: number } & Spot)[];
  /** What those at a place come for more than others do; the plainest first. */
  words: ({ word: string } & Spot)[];
};

/** Something people moved for: who did, and what it was about, each thing as far as it is that. */
type Thing = { who: number[]; about: { column: number; weight: number }[] };

/** `before`: where accounts lay on an earlier map; they stay about where they were, and whoever is new finds a place among them. */
export function mapOf(facts: Facts, before: ReadonlyMap<string, Spot> = new Map()): Map2D {
  const said = facts.posts.map(({ text }) => wordsOf(text));
  const { things, columns } = thingsOf(facts, said);
  const alike = likenessOf(facts.people.length, things, columns);
  const near = nearestOf(alike);
  const ids = facts.people.map(({ accounts }) => accounts.map((account) => facts.accounts[account]!.id));
  const at = settle(alike, near, ids.map((accounts) => accounts.flatMap((id) => before.get(id) ?? [])[0] ?? null));
  return {
    people: facts.people.map(({ accounts, posts, reactedTo }, i) =>
      ({ accounts: ids[i]!, company: accounts.some((account) => facts.accounts[account]!.company), did: posts.length + reactedTo.length, ...at[i]! })),
    words: spokenOf(said, things.slice(0, facts.posts.length).map(({ who }) => who), near, at),
  };
}

const wordsOf = (text: string | null): string[] => [...new Set(text?.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])];
const middle = (spots: Spot[]): Spot => ({ x: spots.reduce((sum, { x }) => sum + x, 0) / spots.length, y: spots.reduce((sum, { y }) => sum + y, 0) / spots.length });

/** A post is about itself, whoever made it, its words, and whatever else is told of it in words; what is done about a person is about that person. */
function thingsOf({ posts, bonds }: Facts, said: string[][]): { things: Thing[]; columns: number } {
  const known = new Map<string, number>();
  const column = (...name: (string | number)[]) => { const key = JSON.stringify(name); if (!known.has(key)) known.set(key, known.size); return known.get(key)!; };
  const shared = (names: (string | number)[][]) => names.map((name) => ({ column: column(...name), weight: 1 / names.length }));
  const things = posts.map(({ person, reactors, format, traits }, i): Thing => ({
    who: [...new Set([person, ...reactors.keys()])],
    about: [
      ...shared([["post", i]]), ...shared([["person", person]]), ...shared(said[i]!.map((word) => ["word", word])),
      ...shared(Object.entries({ ...traits, ...(format !== null && { format }) }).flatMap(([name, value]) => (typeof value === "string" ? [["trait", name, value]] : []))),
    ],
  }));
  for (const { from, to } of bonds) things.push({ who: [from, to], about: shared([["person", to]]) });
  return { things, columns: known.size };
}

/**
 * Everyone as a few numbers, such that two people have like ones who move for
 * like things (the leading singular vectors of who moved for what, each thing
 * counted for less the more often it is met).
 */
function likenessOf(people: number, things: Thing[], columns: number): Float64Array[] {
  const [did, met] = [new Float64Array(people), new Float64Array(columns)];
  for (const { who, about } of things) {
    const all = about.reduce((sum, { weight }) => sum + weight, 0);
    for (const person of who) did[person]! += all;
    for (const { column, weight } of about) met[column]! += weight * who.length;
  }
  const less = did.map((each) => (each ? 1 / Math.sqrt(each) : 0));
  /** What people alike to these move for, and back to who moves for that. */
  const spread = (from: Float64Array) => {
    const [through, to] = [new Float64Array(columns), new Float64Array(people)];
    for (const { who, about } of things) {
      const sum = who.reduce((all, person) => all + from[person]! * less[person]!, 0);
      for (const { column, weight } of about) through[column]! += weight * sum;
    }
    for (const { who, about } of things) {
      const sum = about.reduce((all, { column, weight }) => all + (weight * through[column]!) / met[column]!, 0);
      for (const person of who) to[person]! += sum * less[person]!;
    }
    return to;
  };
  const next = random(1);
  // The first only says who does much, and is left out.
  let found = [did.map((each) => Math.sqrt(each)), ...Array.from({ length: FINE.alike }, () => new Float64Array(people).map(() => next() - 0.5))];
  let sizes: number[] = [];
  for (let round = 0; round < FINE.sharpen; round++) {
    apart(found);
    found = found.map(spread);
    sizes = found.map((each) => lengthOf(each));
  }
  apart(found);
  return Array.from({ length: people }, (_, person) => {
    const own = Float64Array.from(found.slice(1), (each, k) => each[person]! * sizes[k + 1]!);
    const length = lengthOf(own);
    return length ? own.map((value) => value / length) : own;
  });
}
const lengthOf = (values: Float64Array): number => Math.sqrt(values.reduce((sum, value) => sum + value * value, 0));
/** Makes each say only what none before it does (Gram and Schmidt). */
function apart(all: Float64Array[]): void {
  all.forEach((each, i) => {
    for (const other of all.slice(0, i)) {
      const both = each.reduce((sum, value, k) => sum + value * other[k]!, 0);
      for (let k = 0; k < each.length; k++) each[k]! -= both * other[k]!;
    }
    const length = lengthOf(each) || 1;
    for (let k = 0; k < each.length; k++) each[k]! /= length;
  });
}

/** For everyone, those most alike to them. */
function nearestOf(people: Float64Array[]): number[][] {
  const told = people.map((each) => each.some(Boolean));
  return people.map((mine, i) => {
    if (!told[i]) return [];
    const nearest: { other: number; like: number }[] = [];
    for (let other = 0; other < people.length; other++) {
      if (other === i || !told[other]) continue;
      const theirs = people[other]!;
      let like = 0;
      for (let k = 0; k < mine.length; k++) like += mine[k]! * theirs[k]!;
      if (nearest.length === FINE.near && like <= nearest.at(-1)!.like) continue;
      const place = nearest.findIndex((each) => each.like < like);
      nearest.splice(place < 0 ? nearest.length : place, 0, { other, like });
      if (nearest.length > FINE.near) nearest.pop();
    }
    return nearest.map(({ other }) => other);
  });
}

/** Those alike pull each other close, everyone pushes away whoever they happen on, and it cools until it rests (McInnes, Healy and Melville). */
function settle(alike: Float64Array[], near: number[][], before: (Spot | null)[]): Spot[] {
  const next = random(2);
  const old = before.some(Boolean);
  // Everyone starts where they are roughly: by the two things that tell people apart most. A little off, so that no two are in one place.
  const at = before.map((spot, i): Spot => (spot ? { ...spot } : { x: 10 * alike[i]![0]! + next() - 0.5, y: 10 * alike[i]![1]! + next() - 0.5 }));
  if (old) before.forEach((spot, i) => {
    const known = near[i]!.flatMap((other) => before[other] ?? []);
    if (!spot && known.length) { const { x, y } = middle(known); at[i] = { x: x + next() - 0.5, y: y + next() - 0.5 }; }
  });
  for (let round = 0; round < FINE.rest; round++) {
    // Whoever has a place already only shifts a little.
    const warmth = (old ? FINE.shift : 1) * (1 - round / FINE.rest);
    near.forEach((others, i) => {
      const mine = at[i]!;
      for (const other of others) {
        const theirs = at[other]!;
        const [x, y] = [mine.x - theirs.x, mine.y - theirs.y];
        const pull = (0.5 * warmth) / (1 + x * x + y * y);
        mine.x -= x * pull; mine.y -= y * pull;
        theirs.x += x * pull; theirs.y += y * pull;
        for (let k = 0; k < FINE.pushes; k++) {
          const someone = at[Math.floor(next() * at.length)]!;
          const [x, y] = [mine.x - someone.x, mine.y - someone.y];
          const far = x * x + y * y;
          const push = Math.min(4, warmth / ((0.01 + far) * (1 + far)));
          mine.x += x * push; mine.y += y * push;
        }
      }
    });
  }
  return at;
}

/**
 * The words that tell a place apart: those alike there came to posts with them
 * more often than people anywhere do. Each is told where that is plainest, if it
 * is plainer than the plainest of so many places would be by chance. Several of
 * them at one post say no more than one does.
 */
function spokenOf(said: string[][], posts: number[][], near: number[][], at: Spot[]): Map2D["words"] {
  const came = near.map((): number[] => []);
  posts.forEach((who, post) => { for (const person of who) came[person]!.push(post); });
  const usual = new Map<string, number>();
  let all = 0;
  posts.forEach((who, post) => { all += who.length; for (const word of said[post]!) usual.set(word, (usual.get(word) ?? 0) + who.length); });
  const best = new Map<string, { plain: number; here: number[] }>();
  near.forEach((others, person) => {
    const here = [person, ...others];
    const times = here.flatMap((each) => came[each]!);
    const counts = new Map<string, number>();
    for (const post of times) for (const word of said[post]!) counts.set(word, (counts.get(word) ?? 0) + 1);
    const apart = new Set(times).size / times.length;
    for (const [word, count] of counts) {
      const expected = (times.length * usual.get(word)!) / all;
      if (count <= expected) continue;
      const plain = apart * (count * Math.log(count / expected) - count + expected);
      if (plain > (best.get(word)?.plain ?? Math.log(near.length))) best.set(word, { plain, here });
    }
  });
  return [...best].sort(([a, x], [b, y]) => y.plain - x.plain || a.localeCompare(b)).map(([word, { here }]) => ({ word, ...middle(here.map((each) => at[each]!)) }));
}
