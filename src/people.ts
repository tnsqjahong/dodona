// Who reacts. Each person carries what they did; the chance that this person
// reacts to this post is read from that, and only how much each trace counts
// is learned from everyone together.
//
// Every trace starts from what is usual, held as firmly as if one reaction at
// the usual pace had been seen: a first sighting moves a person a little, many
// make them themselves.
import type { Facts, Post } from "./facts.ts";
import { cholesky, random, solve } from "./solve.ts";
import { TEXT_SIZE, textVector } from "./text.ts";

const DAY = 86_400_000;

export const TRACES = ["often", "tie", "answered", "liking", "hour", "lately"] as const;
export type Trace = (typeof TRACES)[number];

type Self = {
  channels: Map<string, { since: number; reacted: number }>;
  /** Author -> how often this person reacted to them. */
  ties: Map<number, number>;
  taste: Float64Array;
  tasted: number;
  /** Where on the clock they were active, added up as directions. */
  clock: [number, number];
  active: number;
  last: number;
};

/** What everyone did up to a moment, kept as counts. */
export type Memory = {
  selves: Map<number, Self>;
  /** Channel -> posts whose reactors were seen, and reactions among them. */
  channels: Map<string, { posts: number; reactions: number; people: Set<number> }>;
  /** Author -> their posts whose reactors were seen. */
  authors: Map<number, number>;
  usualText: Float64Array;
  texts: number;
  clock: [number, number];
  active: number;
};

export type People = {
  memory: Memory;
  weights: Float64Array;
  /** Post -> its lift, going by what was known when it appeared. */
  lifts: Map<number, number>;
};

/** A post, or a draft, as people meet it. */
export type Encounter = { person: number; channel: string; at: number; text: string | null };

const emptyMemory = (): Memory => ({
  selves: new Map(), channels: new Map(), authors: new Map(),
  usualText: new Float64Array(TEXT_SIZE), texts: 0, clock: [0, 0], active: 0,
});

const direction = (at: number): [number, number] => {
  const turn = (2 * Math.PI * (at % DAY)) / DAY;
  return [Math.cos(turn), Math.sin(turn)];
};

function self(memory: Memory, person: number): Self {
  let found = memory.selves.get(person);
  if (!found) {
    found = {
      channels: new Map(), ties: new Map(), taste: new Float64Array(TEXT_SIZE), tasted: 0,
      clock: [0, 0], active: 0, last: 0,
    };
    memory.selves.set(person, found);
  }
  return found;
}

function arrive(memory: Memory, person: number, channel: string, at: number | null) {
  const me = self(memory, person);
  if (!memory.channels.has(channel)) memory.channels.set(channel, { posts: 0, reactions: 0, people: new Set() });
  const place = memory.channels.get(channel)!;
  if (!me.channels.has(channel)) {
    me.channels.set(channel, { since: place.posts, reacted: 0 });
    place.people.add(person);
  }
  if (at !== null) {
    const [x, y] = direction(at);
    for (const who of [me, memory]) {
      who.clock[0] += x;
      who.clock[1] += y;
      who.active += 1;
    }
    me.last = Math.max(me.last, at);
  }
  return me;
}

/** A post appears. `watched` says whether those reacting to it were seen. */
export function appear(memory: Memory, post: Encounter, watched: boolean) {
  if (post.text !== null) {
    textVector(post.text).forEach((value, i) => (memory.usualText[i]! += value));
    memory.texts += 1;
  }
  arrive(memory, post.person, post.channel, post.at);
  if (watched) {
    memory.channels.get(post.channel)!.posts += 1;
    memory.authors.set(post.person, (memory.authors.get(post.person) ?? 0) + 1);
  }
}

/** Someone reacts. `at` is null when the hour was not seen. `share` is 1 for what happened, less for what is only likely. */
export function react(memory: Memory, person: number, post: Encounter, at: number | null, share: number) {
  const me = arrive(memory, person, post.channel, at);
  me.last = Math.max(me.last, at ?? post.at);
  me.channels.get(post.channel)!.reacted += share;
  me.ties.set(post.person, (me.ties.get(post.person) ?? 0) + share);
  memory.channels.get(post.channel)!.reactions += share;
  if (post.text !== null) {
    textVector(post.text).forEach((value, i) => (me.taste[i]! += share * value));
    me.tasted += share;
  }
}

function traces(memory: Memory, person: number, post: Encounter, vector: Float64Array | null): Float64Array {
  const me = memory.selves.get(person)!;
  const place = memory.channels.get(post.channel)!;
  const here = me.channels.get(post.channel)!;
  const usual = (place.reactions + 1) / ((place.posts + 1) * Math.max(place.people.size, 1));
  const often = (here.reacted + 1) / (place.posts - here.since + 1 / usual);
  const toAuthor = ((me.ties.get(post.person) ?? 0) + 1) / ((memory.authors.get(post.person) ?? 0) + 1 / often);
  const back = memory.selves.get(post.person)?.ties.get(person) ?? 0;
  let liking = 0;
  if (vector && me.tasted > 0) {
    for (let i = 0; i < TEXT_SIZE; i++) {
      liking += vector[i]! * (me.taste[i]! - (me.tasted * memory.usualText[i]!) / Math.max(memory.texts, 1));
    }
    liking /= me.tasted + 1;
  }
  // How much nearer this hour is to theirs than to everyone's.
  const [x, y] = direction(post.at);
  const near = ({ clock, active }: { clock: [number, number]; active: number }) => (x * clock[0] + y * clock[1]) / (active + 1);
  return Float64Array.of(
    1,
    Math.log(often),
    Math.log(toAuthor / often),
    Math.log1p(back),
    liking,
    near(me) - (near(memory) * me.active) / (me.active + 1),
    -Math.log1p(Math.max(post.at - me.last, 0) / DAY),
  );
}

const chance = (weights: Float64Array, x: Float64Array) => {
  let sum = 0;
  for (let i = 0; i < x.length; i++) sum += weights[i]! * x[i]!;
  return 1 / (1 + Math.exp(-sum));
};

/** The same person meeting a post with ordinary words at an ordinary hour. */
const ordinary = (weights: Float64Array, x: Float64Array) => {
  const plain = x.slice();
  plain[1 + TRACES.indexOf("liking")] = 0;
  plain[1 + TRACES.indexOf("hour")] = 0;
  return chance(weights, plain);
};

const encounterOf = (post: Post): Encounter => ({ person: post.person, channel: post.channel, at: post.postedAt!, text: post.text });

/** Null until some post was seen with people reacting to it who were already known. */
export function fitPeople(facts: Facts): People | null {
  const memory = emptyMemory();
  const next = random(1);
  type Row = { x: Float64Array; hit: number; weight: number };
  const rows: Row[] = [];
  const asked = new Map<number, Row[]>();
  // Everything enters the memory when it happened, so no trace knows the future.
  const events: { at: number; happen: () => void }[] = [];
  facts.posts.forEach((post, index) => {
    if (post.postedAt === null) return;
    const met = encounterOf(post);
    events.push({ at: met.at, happen: () => {
      learnFrom(index, post, met);
      appear(memory, met, post.reactors.size > 0);
    } });
    for (const [person, { kinds, at, seenAt }] of post.reactors) {
      // A reply or a quote is itself a post, which already says when they were there.
      const active = kinds.has("reply") || kinds.has("quote") ? null : at;
      events.push({ at: Math.max(at ?? seenAt, met.at), happen: () => react(memory, person, met, active, 1) });
    }
  });
  const learnFrom = (index: number, post: Post, met: Encounter) => {
    const crowd = memory.channels.get(post.channel)?.people;
    if (!crowd) return;
    const known = [...post.reactors.keys()].filter((person) => crowd.has(person));
    const here: Row[] = [];
    const vector = post.text === null ? null : textVector(post.text);
    const add = (person: number, hit: number, weight: number) =>
      here.push({ x: traces(memory, person, met, vector), hit, weight });
    for (const person of known) add(person, 1, 1);
    // Those who did not react are many and alike; a sample stands in for all.
    const others = [...crowd].filter((person) => person !== post.person && !post.reactors.has(person));
    const sample = Math.min(others.length, 100);
    for (let i = 0; i < sample; i++) {
      const pick = i + Math.floor(next() * (others.length - i));
      [others[i], others[pick]] = [others[pick]!, others[i]!];
      add(others[i]!, 0, others.length / sample);
    }
    asked.set(index, here);
    // Where nobody was seen reacting, it is not known that nobody did.
    if (post.reactors.size > 0) rows.push(...here);
  };
  events.sort((a, b) => a.at - b.at);
  for (const { happen } of events) happen();
  if (rows.length === 0) return null;

  // Newton steps for a logistic curve; the unit prior only matters where data says nothing.
  const size = TRACES.length + 1;
  let weights = new Float64Array(size);
  weights[1] = 1;
  for (let round = 0; round < 50; round++) {
    const curve = new Float64Array(size * size);
    const slope = new Float64Array(size);
    for (let i = 1; i < size; i++) {
      curve[i * size + i] = 1;
      slope[i] = (i === 1 ? 1 : 0) - weights[i]!;
    }
    curve[0] = 1e-6;
    for (const { x, hit, weight } of rows) {
      const p = chance(weights, x);
      for (let i = 0; i < size; i++) {
        slope[i]! += weight * (hit - p) * x[i]!;
        for (let j = 0; j <= i; j++) curve[i * size + j]! += weight * p * (1 - p) * x[i]! * x[j]!;
      }
    }
    const change = solve(cholesky(curve, size), size, slope);
    const largest = Math.max(...change.map(Math.abs));
    weights = weights.map((value, i) => value + change[i]! * Math.min(1, 2 / largest));
    if (largest < 1e-6) break;
  }
  const lifts = new Map([...asked].filter(([, here]) => here.length > 0).map(([index, here]) =>
    [index, liftOf(here.map(({ x, weight }) => ({ weight, chance: chance(weights, x), usual: ordinary(weights, x) })))]));
  return { memory, weights, lifts };
}

export type Likely = { person: number; chance: number; usual: number; why: Trace };

/** How much more than an ordinary post this one moves the people known, as a log ratio. */
export function liftOf(people: { chance: number; usual: number; weight?: number }[]): number {
  let [now, usually] = [0, 0];
  for (const { chance, usual, weight = 1 } of people) {
    now += weight * chance;
    usually += weight * usual;
  }
  return Math.log(now / usually);
}

/** Everyone known on the channel, most likely first. */
export function whoReacts({ memory, weights }: People, post: Encounter): Likely[] {
  const vector = post.text === null ? null : textVector(post.text);
  const crowd = memory.channels.get(post.channel)?.people ?? new Set<number>();
  const all: Likely[] = [];
  const middle = new Float64Array(TRACES.length + 1);
  const seen: { person: number; x: Float64Array }[] = [];
  for (const person of crowd) {
    if (person === post.person) continue;
    const x = traces(memory, person, post, vector);
    x.forEach((value, i) => (middle[i]! += value / crowd.size));
    seen.push({ person, x });
  }
  for (const { person, x } of seen) {
    let why = 1;
    const lift = (i: number) => weights[i]! * (x[i]! - middle[i]!);
    for (let i = 2; i < x.length; i++) if (lift(i) > lift(why)) why = i;
    all.push({ person, chance: chance(weights, x), usual: ordinary(weights, x), why: TRACES[why - 1]! });
  }
  return all.sort((a, b) => b.chance - a.chance || a.person - b.person);
}
