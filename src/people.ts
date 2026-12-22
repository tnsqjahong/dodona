// Who reacts. The world keeps nothing of a person but counts of what they did.
// How those counts are read is not set by hand anywhere: how much must be seen
// of someone before they count as themselves rather than as people in general,
// how fast what was seen grows old, how strongly others bring them along, how
// much each trace weighs, and by which formula they come together. Each is
// whatever makes what happened likeliest. Every count is taken just before the
// moment it is asked about, so that what is fitted is always how well the past
// foretold what came next; with every new thing seen all of it is weighed again.
import { lastBefore, saidBy, thereAt, type Facts, type Post, type Said } from "./facts.ts";
import type { Feature, Given } from "./features.ts";
import { choose, type Fitted, type Formula } from "./formulas.ts";
import { FINE } from "./fine.ts";
import { cameAlong, fitFollow, passOn, type Followers } from "./passing.ts";
import type { Traits } from "./raw.ts";
import { byLuck, descend, dot, fitLogistic, fitWeighed, logistic, mean, random, SURE } from "./solve.ts";
import { TEXT_SIZE, textVector } from "./text.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

/** What sets one person apart from another before the same post, whatever the data. */
const TRACES = ["often", "tie", "answered", "liking", "hour", "weekday", "lately", "there"] as const;
/** What is the same for everyone: whether the post answers another, and how long its author had been silent. */
const OF_POST = ["answer", "gap"] as const;
type Base = (typeof TRACES)[number] | (typeof OF_POST)[number];
const BASE: Base[] = [...TRACES, ...OF_POST];
const BASE_SIZE = 1 + BASE.length;

/** How counts are read. */
export type Shape = {
  /** How much must be seen of someone before it counts as much as what is usual: reactions at all, to one author, to words, at hours, to looks. */
  pace: number; tie: number; taste: number; rhythm: number; looks: number;
  /** Days after which something seen counts half, or Infinity if it never grows old: for what someone does and with whom, and for what they like. */
  habit: number; liking: number;
  /** How the pull of someone who came grows with how often one reacts to them: 0 not at all, 1 in step. */
  reach: number;
};
type Lasting = Pick<Shape, "habit" | "liking">;
const FIRM = ["pace", "tie", "taste", "rhythm", "looks"] as const;

type Turn = [number, number];
type Self = {
  /** `since`: how many posts had been there when they were first seen. */
  channels: Map<string, { since: number; reacted: number }>;
  /** Author -> how often this person reacted to them. */
  ties: Map<number, number>;
  taste: Float64Array;
  tasted: number;
  /** What the posts they reacted to looked like: "format: video" and the like -> how often. */
  looks: Map<string, number>;
  done: number;
  /** Where in the day and in the week they were active, added up as directions. */
  day: Turn;
  week: Turn;
  active: number;
  last: number;
};

/** What everyone did up to a moment, kept as counts. Something newer counts for more by as much as something older has faded. */
export type Memory = {
  selves: Map<number, Self>;
  /** Channel -> posts whose reactors were seen, and reactions among them. */
  channels: Map<string, { posts: number; reactions: number; people: Set<number> }>;
  /** Author -> their posts whose reactors were seen. */
  authors: Map<number, number>;
  /** All that was posted, and all that was reacted to. */
  posted: { words: Float64Array; texts: number; looks: Map<string, number>; count: number };
  loved: { words: Float64Array; texts: number; looks: Map<string, number>; count: number };
  day: Turn;
  week: Turn;
  active: number;
  /** Days after which something seen counts half. */
  lasting: Lasting;
  from: number;
  /** How far this was seen. What came after was not seen, so it is taken neither for silence nor for time that fades. */
  until: number;
};

export type People = {
  memory: Memory;
  shape: Shape;
  /** The names of all that is read of someone before a post, `x[0]` left out. */
  names: string[];
  /** What the data tells besides, and what each usually is. */
  features: Feature[];
  middles: number[];
  /** The kinds of looks posts have, by name. */
  looks: string[];
  /** The usual silence of an author before a post, on the log scale. */
  usualGap: number;
  /** The formula that won, how far off each was on what came last, and what the winner learned from all. */
  formula: string;
  tried: { name: string; off: number }[];
  weights: unknown;
  odds: Fitted;
  /** How many times likelier someone comes who has as much more of a trace as people usually differ by. */
  effects: number[];
  /** Post -> its lift, going by what was known when it appeared. */
  lifts: Map<number, number>;
  /** Whether anyone known was seen at a post and then at an answer to it. */
  answers: boolean;
  /** How strongly those who come bring along those who react to them; null while it was never seen who came first. */
  follow: number | null;
};

/** A post, or a draft, as people meet it. */
export type Encounter = {
  person: number; channel: string; at: number;
  /** Its text as numbers. */
  words: Float64Array | null;
  /** What it looks like: its format and whatever else was said of it in a word, as [name, word]. */
  looks: [string, string][];
  /** For an answer, the people already at the post it answers. */
  there: ReadonlySet<number> | null;
  /** How long its author had been silent, on the log scale. */
  gap: number | null;
  given: Omit<Given, "person">;
};
export function encounter({ person, account, channel, at, text, format, traits, there, last }: {
  person: number; account: number; channel: string; at: number; text: string | null; format: string | null; traits: Traits;
  there: ReadonlySet<number> | null; last: Said | null;
}): Encounter {
  return {
    person, channel, at, there, words: text === null ? null : textVector(text), gap: last && Math.log1p((at - last.at) / HOUR),
    looks: Object.entries({ ...traits, ...(format !== null && { format }) }).filter((each): each is [string, string] => typeof each[1] === "string"),
    given: { at, channel, account, format, traits },
  };
}

const heap = () => ({ words: new Float64Array(TEXT_SIZE), texts: 0, looks: new Map<string, number>(), count: 0 });
const emptyMemory = (lasting: Lasting, from: number): Memory => ({
  selves: new Map(), channels: new Map(), authors: new Map(), posted: heap(), loved: heap(), day: [0, 0], week: [0, 0], active: 0,
  lasting, from, until: Infinity,
});

const turn = (at: number, round: number): Turn => {
  const angle = (2 * Math.PI * (at % round)) / round;
  return [Math.cos(angle), Math.sin(angle)];
};
/** How much something at this time counts, against something at the very start. */
const worth = ({ lasting, from, until }: Memory, at: number, what: keyof Lasting) => 2 ** ((Math.min(at, until) - from) / DAY / lasting[what]);
const more = <K>(map: Map<K, number>, key: K, by: number) => map.set(key, (map.get(key) ?? 0) + by);

function arrive(memory: Memory, person: number, channel: string, at: number | null, by: number) {
  let me = memory.selves.get(person);
  if (!me) {
    me = {
      channels: new Map(), ties: new Map(), taste: new Float64Array(TEXT_SIZE), tasted: 0, looks: new Map(), done: 0,
      day: [0, 0], week: [0, 0], active: 0, last: 0,
    };
    memory.selves.set(person, me);
  }
  if (!memory.channels.has(channel)) memory.channels.set(channel, { posts: 0, reactions: 0, people: new Set() });
  const here = memory.channels.get(channel)!;
  if (!me.channels.has(channel)) {
    me.channels.set(channel, { since: here.posts, reacted: 0 });
    here.people.add(person);
  }
  if (at !== null) {
    const [day, week] = [turn(at, DAY), turn(at, WEEK)];
    for (const who of [me, memory]) {
      for (const i of [0, 1] as const) {
        who.day[i] += by * day[i];
        who.week[i] += by * week[i];
      }
      who.active += by;
    }
    me.last = Math.max(me.last, at);
  }
  return me;
}

function pile(on: Memory["posted"], post: Encounter, by: number) {
  if (post.words) {
    post.words.forEach((value, i) => (on.words[i]! += by * value));
    on.texts += by;
  }
  for (const look of post.looks) more(on.looks, look.join(": "), by);
  on.count += by;
}

/** A post appears. `watched` says whether those reacting to it were seen. */
export function appear(memory: Memory, post: Encounter, watched: boolean) {
  const by = worth(memory, post.at, "habit");
  pile(memory.posted, post, worth(memory, post.at, "liking"));
  arrive(memory, post.person, post.channel, post.at, by);
  if (watched) {
    memory.channels.get(post.channel)!.posts += by;
    more(memory.authors, post.person, by);
  }
}

/** Someone reacts, `seen` being when that was noticed at the latest. `at` is null when the hour was not seen. `share` is 1 for what happened, less for what is only likely. */
export function react(memory: Memory, person: number, post: Encounter, at: number | null, seen: number, share: number) {
  const by = share * worth(memory, seen, "habit");
  const liked = share * worth(memory, seen, "liking");
  const me = arrive(memory, person, post.channel, at, by);
  me.last += share * Math.max(0, (at ?? post.at) - me.last);
  me.channels.get(post.channel)!.reacted += by;
  more(me.ties, post.person, by);
  memory.channels.get(post.channel)!.reactions += by;
  pile(memory.loved, post, liked);
  if (post.words) {
    post.words.forEach((value, i) => (me.taste[i]! += liked * value));
    me.tasted += liked;
  }
  for (const look of post.looks) more(me.looks, look.join(": "), liked);
  me.done += liked;
}

/** What there is to go by for one person before one post: counts, not yet read. */
type Counts = {
  reacted: number; chances: number; usual: number;
  toAuthor: number; byAuthor: number; back: number;
  words: { own: number; seen: number; crowd: number; usual: number } | null;
  day: number; week: number; active: number; crowdDay: number; crowdWeek: number;
  looks: Map<string, { own: number; seen: number; crowd: number; usual: number }>;
  silent: number; there: number; answer: number; gap: number | null;
};

/** Counts everyone before one post; what is the same for all of them is counted once. */
function counter(memory: Memory, post: Encounter): (person: number) => Counts {
  const now = worth(memory, post.at, "habit");
  const liked = worth(memory, post.at, "liking");
  const here = memory.channels.get(post.channel)!;
  const [posts, reactions] = [here.posts / now, here.reactions / now];
  const usual = (reactions + 1) / ((posts + 1) * Math.max(here.people.size, 1));
  const [day, week] = [turn(post.at, DAY), turn(post.at, WEEK)];
  const { posted, loved, active } = memory;
  const near = (words: Float64Array, { words: sum, texts }: Memory["posted"]) => (texts > 0 ? dot(words, sum) / texts : 0);
  const air = post.words && { crowd: near(post.words, loved), usual: near(post.words, posted) };
  // Its share of what is posted, and of what is reacted to; nothing can be said of a look never seen before.
  const looks = post.looks.flatMap(([name, word]) => {
    const look = `${name}: ${word}`;
    const shown = (posted.looks.get(look) ?? 0) / posted.count;
    return shown > 0 ? [{ name, look, usual: shown, crowd: ((loved.looks.get(look) ?? 0) / liked + shown) / (loved.count / liked + 1) }] : [];
  });
  const byAuthor = (memory.authors.get(post.person) ?? 0) / now;
  const author = memory.selves.get(post.person);
  const [crowdDay, crowdWeek] = active > 0 ? [dot(day, memory.day) / active, dot(week, memory.week) / active] : [0, 0];
  return (person) => {
    const me = memory.selves.get(person)!;
    const mine = me.channels.get(post.channel);
    return {
      reacted: (mine?.reacted ?? 0) / now, chances: mine ? (here.posts - mine.since) / now : 0, usual,
      toAuthor: (me.ties.get(post.person) ?? 0) / now, byAuthor, back: (author?.ties.get(person) ?? 0) / now,
      words: air && { own: dot(post.words!, me.taste) / liked, seen: me.tasted / liked, ...air },
      day: dot(day, me.day) / now, week: dot(week, me.week) / now, active: me.active / now, crowdDay, crowdWeek,
      looks: new Map(looks.map(({ name, look, ...shares }) => [name, { own: (me.looks.get(look) ?? 0) / liked, seen: me.done / liked, ...shares }])),
      silent: Math.max(Math.min(post.at, memory.until) - me.last, 0) / DAY,
      there: post.there?.has(person) ? 1 : 0, answer: post.there ? 1 : 0, gap: post.gap,
    };
  };
}

/** A share seen of someone, held to what is usual as firmly as `firm` sightings of it. */
const held = (own: number, seen: number, usual: number, firm: number) => (own + firm * usual) / (seen + firm);
/** How often: so many times out of so many chances, held to what is usual as firmly as `firm` times. */
const rate = (times: number, chances: number, usual: number, firm: number) => (times + firm) / (chances + firm / usual);

/** Reads the counts into `x`: first 1, then the traces every world has, then how much someone likes each kind of look. */
function read(counts: Counts, shape: Shape, usualGap: number, looks: string[], size = BASE_SIZE + looks.length): Float32Array {
  const { words } = counts;
  const pace = rate(counts.reacted, counts.chances, counts.usual, shape.pace);
  const traces: Record<Base, number> = {
    often: Math.log(pace),
    tie: Math.log(rate(counts.toAuthor, counts.byAuthor, pace, shape.tie) / pace),
    answered: Math.log1p(counts.back),
    liking: words ? held(words.own, words.seen, words.crowd, shape.taste) - words.usual : 0,
    hour: held(counts.day, counts.active, counts.crowdDay, shape.rhythm),
    weekday: held(counts.week, counts.active, counts.crowdWeek, shape.rhythm),
    lately: -Math.log1p(counts.silent),
    there: counts.there,
    answer: counts.answer,
    gap: counts.gap === null ? 0 : counts.gap - usualGap,
  };
  const x = new Float32Array(size);
  x[0] = 1;
  for (let i = 0; i < BASE.length; i++) x[i + 1] = traces[BASE[i]!];
  looks.forEach((name, i) => {
    const look = counts.looks.get(name);
    if (look) x[BASE_SIZE + i] = Math.log(held(look.own, look.seen, look.crowd, shape.looks) / look.usual);
  });
  return x;
}

/** A moment on a channel, without any post in it. */
const nothing = (channel: string, at: number) => encounter({ person: -1, account: -1, channel, at, text: null, format: null, traits: {}, there: null, last: null });

/** How many times as often as usual someone reacts on a channel. */
export function paceAgainstUsual({ memory, shape }: People, person: number, channel: string): number {
  const { reacted, chances, usual } = counter(memory, nothing(channel, memory.until))(person);
  return rate(reacted, chances, usual, shape.pace) / usual;
}

/** How much someone's coming pulls at a person who reacted to them so many times out of so many. */
const pullOf = (times: number, chances: number, pace: number, { tie, reach }: Shape) => Math.min(1, rate(times, chances, pace, tie)) ** reach;

/** Who would come along with whom on a channel at a time. */
export function followersAt({ memory, shape, follow }: People, channel: string, at: number): Followers {
  const followers: Followers = new Map();
  if (!follow) return followers;
  const now = worth(memory, at, "habit");
  const count = counter(memory, nothing(channel, at));
  for (const person of memory.channels.get(channel)?.people ?? []) {
    const { reacted, chances, usual } = count(person);
    const pace = rate(reacted, chances, usual, shape.pace);
    for (const [other, times] of memory.selves.get(person)!.ties) {
      const along = 1 - Math.exp(-follow * pullOf(times / now, (memory.authors.get(other) ?? 0) / now, pace, shape));
      if (!followers.has(other)) followers.set(other, []);
      followers.get(other)!.push({ person, along });
    }
  }
  return followers;
}

/** Person -> when they came; null where all were noticed at once, so that it was not seen who came first. */
function whoCameFirst({ reactors }: Post): Map<number, number> | null {
  const order = new Map([...reactors].map(([person, { at, seenAt }]) => [person, at ?? seenAt]));
  return new Set(order.values()).size > 1 ? order : null;
}

/**
 * One person before one post, and whether they came. `before`: those they react
 * to who had come by then, or at all if they never came. `told`: what the data
 * tells besides, null where it does not.
 */
type Row = { at: number; of: readonly [post: number, person: number]; counts: Counts; told: (number | null)[]; before: { times: number; chances: number }[]; hit: number; weight: number };

/** All that happened, in the order it did. It is lived through several times over, and only worked out once. */
type Past = { facts: Facts; from: number; events: { at: number; happen: (memory: Memory, ask: (index: number, met: Encounter) => void) => void }[] };

function pastOf(facts: Facts): Past {
  const said = saidBy(facts);
  const events: Past["events"] = [];
  facts.posts.forEach((post, index) => {
    if (post.postedAt === null) return;
    const met = encounter({
      person: post.person, account: post.account, channel: post.channel, at: post.postedAt, text: post.text, format: post.format, traits: post.traits,
      there: post.replyTo === null ? null : thereAt(facts.posts[post.replyTo]!, post.postedAt), last: lastBefore(said.get(post.account), post.postedAt),
    });
    events.push({ at: met.at, happen: (memory, ask) => {
      ask(index, met);
      appear(memory, met, post.reactors.size > 0);
    } });
    for (const [person, { kinds, at, seenAt }] of post.reactors) {
      // A reply or a quote is itself a post, which already says when they were there.
      const active = kinds.has("reply") || kinds.has("quote") ? null : at;
      const seen = Math.max(at ?? seenAt, met.at);
      events.push({ at: seen, happen: (memory) => react(memory, person, met, active, seen, 1) });
    }
  });
  events.sort((a, b) => a.at - b.at);
  return { facts, from: events[0]?.at ?? 0, events };
}

/**
 * Lives the past through once, asking about each post just before it happened,
 * so that no count knows the future. `wanted` says about how many to ask before
 * a post of those who came and of those who did not; where they are more, a few
 * stand in for all. `hear` is told of each post's people in the order they
 * happened.
 */
function relive({ facts, from, events }: Past, features: Feature[], lasting: Lasting, wanted: (index: number) => [came: number, not: number], hear: (index: number, rows: Row[]) => void): Memory {
  const memory = emptyMemory(lasting, from);
  const next = random(1);
  const ask = (index: number, met: Encounter) => {
    const post = facts.posts[index]!;
    const [came, not] = wanted(index);
    const crowd = memory.channels.get(post.channel)?.people;
    if (!crowd || came + not === 0) return;
    const order = whoCameFirst(post);
    const count = counter(memory, met);
    const now = worth(memory, met.at, "habit");
    const here: Row[] = [];
    const add = (person: number, hit: number, weight: number) => {
      const mine = order?.get(person) ?? Infinity;
      const before: Row["before"] = [];
      if (order) {
        for (const [other, times] of memory.selves.get(person)!.ties) {
          if (other !== post.person && (order.get(other) ?? Infinity) < mine) before.push({ times: times / now, chances: (memory.authors.get(other) ?? 0) / now });
        }
      }
      here.push({ at: met.at, of: [index, person], counts: count(person), told: features.map(({ read }) => read({ ...met.given, person })), hit, weight, before });
    };
    const some = (people: number[], most: number, hit: number) => {
      const sample = Math.min(people.length, most);
      for (let i = 0; i < sample; i++) {
        const pick = sample === people.length ? i : i + Math.floor(next() * (people.length - i));
        [people[i], people[pick]] = [people[pick]!, people[i]!];
        add(people[i]!, hit, people.length / sample);
      }
    };
    some([...post.reactors.keys()].filter((person) => crowd.has(person)), came, 1);
    some([...crowd].filter((person) => person !== post.person && !post.reactors.has(person)), not, 0);
    hear(index, here);
  };
  for (const { happen } of events) happen(memory, ask);
  memory.until = facts.at;
  return memory;
}

/** So many who came, and three times as many who did not, each standing for those passed over, in the order they happened. */
function thin(rows: Row[], enough: number): Row[] {
  const take = (hit: number, most: number) => {
    const all = rows.filter((row) => row.hit === hit);
    const step = Math.max(1, all.length / most);
    return Array.from({ length: Math.min(all.length, most) }, (_, i) => all[Math.floor(i * step)]!).map((row) => ({ ...row, weight: row.weight * step }));
  };
  return [...take(1, enough), ...take(0, 3 * enough)].sort((a, b) => a.at - b.at);
}
const total = (list: number[]) => list.reduce((sum, value) => sum + value, 0);
/** How far off a chance is from what happened. */
const offBy = (hit: number, p: number) => -Math.log(Math.max(hit ? p : 1 - p, 1e-12));

/** Null until some post was seen with people reacting to it who were already known. */
export function fitPeople(facts: Facts, features: Feature[], formulas: Formula[]): People | null {
  // To find out how to read the past, some of it is asked about over and over; at the end much more of it, once.
  const past = pastOf(facts);
  // Where nobody was seen reacting, it is not known that nobody did.
  const telling = facts.posts.flatMap(({ reactors, postedAt }, index) => (reactors.size > 0 && postedAt !== null ? [index] : []));
  const reactions = total(telling.map((index) => facts.posts[index]!.reactors.size));
  /** Posts evenly spread over time with about so many who came, and three times as many who did not. */
  const about = (enough: number) => {
    const every = Math.max(1, Math.floor(reactions / (2 * enough)));
    const posts = new Set(telling.filter((_, i) => i % every === 0));
    const not = Math.ceil((4 * enough) / Math.max(posts.size, 1));
    return (index: number): [number, number] => (posts.has(index) ? [Infinity, not] : [0, 0]);
  };
  const looks = [...new Set(facts.posts.flatMap(({ format, traits }) => [
    ...(format === null ? [] : ["format"]), ...Object.entries(traits).flatMap(([name, value]) => (typeof value === "string" ? [name] : [])),
  ]))].sort();

  let shape: Shape = { pace: 1, tie: 1, taste: 1, rhythm: 1, looks: 1, habit: Infinity, liking: Infinity, reach: 1 };
  const live = (lasting: Lasting) => {
    const rows: Row[] = [];
    relive(past, features, lasting, about(FINE.search), (_, here) => rows.push(...here));
    return thin(rows, FINE.search);
  };
  let rows = live(shape);
  if (!rows.some(({ hit }) => hit)) return null;
  const usualGap = mean(rows.flatMap(({ counts }) => counts.gap ?? []));
  const names = [...BASE, ...looks.map((name) => `likes ${name}`), ...features.map(({ name }) => name)];
  const OFTEN = 1 + BASE.indexOf("often");
  // How often someone reacts carries over about one for one, unless the data says otherwise.
  const prior = [0, ...names].map((_, i) => (i === OFTEN ? 1 : 0));

  // --- how to read the counts
  let near: Float64Array | undefined;
  const plain = prior.slice(0, BASE_SIZE + looks.length);
  const shaped = (firm: number[]): Shape => ({ ...shape, ...Object.fromEntries(FIRM.map((name, i) => [name, Math.exp(firm[i]!)])) });
  /** How far off each case is, read this way with the weights that suit it best. */
  const missed = (rows: Row[], firm: number[]): number[] => {
    const way = shaped(firm);
    const tried = rows.map(({ counts, hit, weight }) => ({ x: read(counts, way, usualGap, looks), hit, weight }));
    const best = (near = fitLogistic(tried, plain, near));
    return tried.map(({ x, hit, weight }) => weight * offBy(hit, logistic(dot(best, x))));
  };
  const costOf = (rows: Row[]) => (firm: number[]) => (Math.max(...firm.map(Math.abs)) > 9 ? Infinity : total(missed(rows, firm)));
  const firmOf = () => FIRM.map((name) => Math.log(shape[name]));
  // Each case may stand for several, but is evidence only once.
  const stands = total(rows.map(({ hit, weight }) => hit * weight)) / total(rows.map(({ hit }) => hit));
  const settle = () => (shape = shaped(descend(costOf(rows), firmOf(), 0.5 * stands, 0.5)));
  settle();
  // How fast the past grows old: from never, by halves of all that was seen. That
  // it does at all is only taken for true when it foretells better than luck would,
  // as many ways as were tried.
  const span = (facts.at - past.from) / DAY;
  for (const what of ["liking", "habit"] as const) {
    const never = { shape, missed: missed(rows, firmOf()) };
    const tries: { days: number; rows: Row[]; missed: number[]; cost: number }[] = [];
    // The same cases are asked about each time, so that two ways differ by nothing else; past its best it only gets worse.
    for (let days = span; days > 1 / 24; days /= 2) {
      const tried = live({ ...never.shape, [what]: days });
      const off = missed(tried, firmOf());
      tries.push({ days, rows: tried, missed: off, cost: total(off) });
      if (tries.length > 2 && tries.at(-1)!.cost > tries.at(-2)!.cost && tries.at(-2)!.cost > tries.at(-3)!.cost) break;
    }
    if (tries.length === 0) continue;
    const best = tries.reduce((a, b) => (b.cost < a.cost ? b : a));
    if (byLuck(never.missed, best.missed, rows.map(({ of }) => of[0])) * tries.length < 1 - SURE) {
      [rows, shape] = [best.rows, { ...shape, [what]: best.days }];
      settle();
    }
  }

  // --- who comes alone, and who comes along with others
  const middles = features.map(({ word }, i) => (word ? 0 : mean(rows.flatMap(({ told }) => told[i] ?? []))));
  type Read = Row & { x: Float32Array; pull: number };
  const readAll = (rows: Row[]): Read[] => rows.map((row) => {
    const x = read(row.counts, shape, usualGap, looks, prior.length);
    row.told.forEach((value, i) => { if (value !== null) x[prior.length - features.length + i] = value - middles[i]!; });
    return pulled({ ...row, x, pull: 0 });
  });
  const pulled = (row: Read): Read => ({
    ...row, pull: total(row.before.map(({ times, chances }) => pullOf(times, chances, Math.exp(row.x[OFTEN]!), shape))),
  });
  let known: Read[] = [];
  let seen = false;
  let follow = 0;
  /** Whoever came along would not have come alone, and says nothing about what brings people of their own accord. */
  const apart = (rows: Read[], alone: Fitted) => rows.flatMap((row) => {
    const along = row.hit && follow > 0 ? cameAlong(logistic(alone(row.x)), row.pull, follow) : 0;
    return along === 0 ? [row] : [{ ...row, weight: row.weight * (1 - along) }, { ...row, hit: 0, weight: row.weight * along }];
  });
  let weights: ArrayLike<number> = prior;
  const alone: Fitted = (x) => dot(weights, x);
  // By turns: who came along, given what brings people alone; and what brings them alone, given who came along.
  const trials = () => known.map((row) => ({ ...row, alone: logistic(alone(row.x)) }));
  const tellApart = (rows: Row[]) => {
    known = readAll(rows);
    seen = known.some(({ hit, before }) => hit && before.length > 0) && known.some(({ hit, before }) => !hit && before.length > 0);
    weights = fitWeighed(apart(known, alone), prior, weights);
    // Until it has settled, or comes no nearer.
    for (let [before, moved] = [follow || -1, Infinity]; seen; ) {
      if (before > 0) {
        // How pull grows with how often one reacts to someone.
        const reaching = (reach: number) => { shape = { ...shape, reach }; known = known.map(pulled); };
        const [reach] = descend(([reach]) => { if (reach! < 0) return Infinity; reaching(reach!); return fitFollow(trials()).cost; }, [shape.reach]);
        reaching(reach!);
      }
      follow = fitFollow(trials()).follow;
      const change = Math.abs(follow - before);
      if (change <= 0.01 * follow || change >= moved) break;
      weights = fitWeighed(apart(known, alone), prior, weights);
      [before, moved] = [follow, change];
    }
  };
  tellApart(rows);
  // Now that it is known how to read them, and about what to expect, many more are read: all that is kept is learned from these.
  const whole: Row[] = [];
  relive(past, features, shape, about(FINE.learn), (_, here) => whole.push(...here));
  tellApart(thin(whole, FINE.learn));

  // --- which formula, on what came last; and what it learns from all that happened
  const { formula, marks } = choose(formulas, apart(known, alone), prior, ({ hit, weight }, p) => weight * offBy(hit, p));
  const learned = formula.fit(apart(known, alone), prior);
  const odds = formula.odds(learned);

  // Of each trace: how much likelier someone comes who has as much more of it as people usually differ by.
  const cases = total(known.map(({ weight }) => weight));
  const asked = known.filter((_, i) => i % Math.ceil(known.length / FINE.shown) === 0);
  const effects = names.map((_, i) => {
    const middle = total(known.map(({ x, weight }) => weight * x[i + 1]!)) / cases;
    const spread = Math.sqrt(total(known.map(({ x, weight }) => weight * (x[i + 1]! - middle) ** 2)) / cases);
    return Math.exp(mean(asked.map(({ x }) => {
      const further = x.slice();
      further[i + 1]! += spread;
      return odds(further) - odds(x);
    })));
  });

  // Once more, now that it is known how to read it: how far beyond an ordinary post each one moved the people of its time.
  const lifts = new Map<number, number>();
  const plainOf = ordinary(names, features);
  const memory = relive(past, features, shape, () => [FINE.lift, FINE.lift], (index, here) => {
    if (here.length > 0) lifts.set(index, liftOf(readAll(here).map(({ x, weight }) => ({ weight, alone: logistic(odds(x)), usual: logistic(odds(plainOf(x))) }))));
  });
  return {
    memory, shape, names, features, middles, looks, usualGap, formula: formula.name, tried: marks, weights: learned, odds, effects, lifts,
    follow: seen ? follow : null, answers: rows.some(({ counts }) => counts.there),
  };
}

/** The same person meeting an ordinary post at an ordinary time: whatever is of the post is taken as it usually is. */
function ordinary(names: string[], features: Feature[]): (x: Float32Array) => Float32Array {
  const own = new Set(["often", "tie", "answered", "lately", ...features.filter(({ varies }) => varies === "person" || varies === "author").map(({ name }) => name)]);
  const post = names.flatMap((name, i) => (own.has(name) ? [] : [i + 1]));
  return (x) => {
    const plain = x.slice();
    for (const i of post) plain[i] = 0;
    return plain;
  };
}

/**
 * What the world has learned about how people react. `odds`: how many times
 * likelier someone comes who has as much more of a trace as people usually
 * differ by; 1 where it makes no difference, below 1 where it keeps them away.
 * `tried`: every formula there was to choose from, and how far off it was on
 * what came last, the less the better.
 */
export type Learned = { formula: string; tried: { name: string; off: number }[]; odds: Record<string, number>; shape: Shape; follow: number | null };
export const learned = ({ names, effects, formula, tried, shape, follow }: People): Learned =>
  ({ formula, tried, odds: Object.fromEntries(names.map((name, i) => [name, effects[i]!])), shape, follow });

/** `alone`: the chance of coming of their own accord; the rest of `chance` is coming along with others. `usual`: that of an ordinary post. `why`: the one thing that sets them apart most. */
export type Likely = { person: number; chance: number; alone: number; usual: number; why: () => string };

/** How much more than an ordinary post this one moves the people known of their own accord, as a log ratio. */
export function liftOf(people: { alone: number; usual: number; weight?: number }[]): number {
  let [now, usually] = [0, 0];
  for (const { alone, usual, weight = 1 } of people) {
    now += weight * alone;
    usually += weight * usual;
  }
  return Math.log(now / usually);
}

/** Everyone known on the channel, most likely first. `followers`: who comes along with whom, when that was worked out already. */
export function whoReacts(people: People, post: Encounter, followers: Followers = followersAt(people, post.channel, post.at)): Likely[] {
  const { memory, shape, names, features, middles, looks, usualGap, odds } = people;
  const crowd = memory.channels.get(post.channel)?.people;
  if (!crowd) return [];
  const count = counter(memory, post);
  const size = 1 + names.length;
  const middle = new Float64Array(size);
  const plainOf = ordinary(names, features);
  const seen = [...crowd].filter((person) => person !== post.person).map((person) => {
    const x = read(count(person), shape, usualGap, looks, size);
    features.forEach(({ read }, i) => {
      const value = read({ ...post.given, person });
      if (value !== null) x[size - features.length + i] = value - middles[i]!;
    });
    x.forEach((value, i) => (middle[i]! += value / crowd.size));
    return { person, x, log: odds(x) };
  }).sort((a, b) => b.log - a.log || a.person - b.person);
  const shared = new Set<string>([...OF_POST, ...features.filter(({ varies }) => varies === "post" || varies === "author").map(({ name }) => name)]);
  const apart = names.flatMap((name, i) => (shared.has(name) ? [] : [{ name, i: i + 1 }]));
  const all = seen.map(({ person, x, log }): Likely => {
    const alone = logistic(log);
    // What would be lost if they were like everyone in this one thing.
    const why = () => apart.map(({ name, i }) => {
      const alike = x.slice();
      alike[i] = middle[i]!;
      return { name, lost: log - odds(alike) };
    }).reduce((a, b) => (b.lost > a.lost ? b : a)).name;
    return { person, chance: alone, alone, usual: logistic(odds(plainOf(x))), why };
  });
  if (followers.size > 0) {
    const now = passOn(all, followers);
    for (const row of all) row.chance = now.get(row.person)!;
  }
  return all.sort((a, b) => b.chance - a.chance || a.person - b.person);
}
