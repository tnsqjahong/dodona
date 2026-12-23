// What everyone did up to a moment, kept as counts and nothing else: how often,
// to whom, what kind of thing, about what, at which hours. Something newer
// counts for more by as much as something older has faded. How the counts are to
// be read is not known here (`people.ts`, `doing.ts`).
import type { Given } from "./sketch.ts";
import { DAY, dot, fading } from "./solve.ts";
import { TEXT_SIZE } from "./text.ts";

const WEEK = 7 * DAY;

/** Days after which something seen counts half, or Infinity if it never grows old: for what someone does and with whom, and for what they like. */
export type Lasting = { habit: number; liking: number };

type Turn = [number, number];
/** How many things were done, and how many of each kind; one who did two kinds of thing about one post did one thing. */
export type Tally = { all: number; kinds: Map<string, number> };
/** What texts said and posts looked like, added up. `looks`: "format: video" and the like -> how often. */
type Heap = { words: Float64Array; texts: number; looks: Map<string, number>; count: number };

type Self = {
  /** `since`: how many posts had been there when they were first seen. */
  channels: Map<string, { since: number; reacted: number }>;
  acts: Tally;
  /** Author -> what this person did about their posts. */
  ties: Map<number, Tally>;
  /** Kind -> whom they did it to, followed or mentioned: how often, and when last. */
  bonds: Map<string, Map<number, { times: number; last: number }>>;
  /** What they did with the company's products. */
  did: Map<string, number>;
  /** What they did something about. */
  loved: Heap;
  /** Where in the day and in the week they were active, added up as directions. */
  day: Turn;
  week: Turn;
  active: number;
  last: number;
};

export type Memory = {
  selves: Map<number, Self>;
  /** Channel -> posts whose reactors were seen, and what was done about them. */
  channels: Map<string, { posts: number; drew: Tally; people: number[] }>;
  /** Author -> their posts whose reactors were seen, and what those drew. */
  authors: Map<number, { posts: number; drew: Tally }>;
  /** All that was posted, all that something was done about, and that again for each kind. */
  posted: Heap;
  loved: Heap;
  lovedBy: Map<string, Heap>;
  day: Turn;
  week: Turn;
  active: number;
  lasting: Lasting;
  /** The moment against which everything is counted. */
  from: number;
  /** How far this was seen. What came after was not seen, so it is taken neither for silence nor for time that fades. */
  until: number;
};

/** What is counted of a post. */
export type Met = Pick<Given, "person" | "channel" | "at" | "words" | "looks" | "there">;
/** A moment on a channel, without any post in it. */
export const nothing = (channel: string, at: number): Met => ({ person: -1, channel, at, words: null, looks: [], there: null });

const tally = (): Tally => ({ all: 0, kinds: new Map() });
const heap = (): Heap => ({ words: new Float64Array(TEXT_SIZE), texts: 0, looks: new Map(), count: 0 });
export const emptyMemory = (lasting: Lasting, from: number): Memory => ({
  selves: new Map(), channels: new Map(), authors: new Map(), posted: heap(), loved: heap(), lovedBy: new Map(), day: [0, 0], week: [0, 0], active: 0,
  lasting, from, until: Infinity,
});

const turn = (at: number, round: number): Turn => {
  const angle = (2 * Math.PI * (at % round)) / round;
  return [Math.cos(angle), Math.sin(angle)];
};
/** How much something at this time counts, against something at `from`. */
export const worth = ({ lasting, from, until }: Memory, at: number, what: keyof Lasting) => 1 / fading(from, Math.min(at, until), lasting[what]);
/** Beyond this, what is added up would soon be too large to be written down. */
const LARGE = Math.sqrt(Number.MAX_VALUE);
/**
 * How much something counts that happens now. Only how much more than all before
 * it matters, so once that is very much, it is counted against this moment from
 * here on, and what was before is as little as it has faded to.
 */
function counting(memory: Memory, at: number): Lasting {
  const now = { habit: worth(memory, at, "habit"), liking: worth(memory, at, "liking") };
  if (Math.max(now.habit, now.liking) < LARGE) return now;
  const [habit, liking] = [1 / now.habit, 1 / now.liking];
  const all = <K>(map: Map<K, number>, by: number) => { for (const [key, value] of map) map.set(key, value * by); };
  const tallied = (of: Tally) => { of.all *= habit; all(of.kinds, habit); };
  const piled = (on: Heap) => { for (let i = 0; i < TEXT_SIZE; i++) on.words[i]! *= liking; on.texts *= liking; on.count *= liking; all(on.looks, liking); };
  const active = (who: Self | Memory) => { for (const i of [0, 1] as const) { who.day[i] *= habit; who.week[i] *= habit; } who.active *= habit; };
  for (const me of memory.selves.values()) {
    active(me); tallied(me.acts); piled(me.loved); all(me.did, habit);
    for (const each of me.ties.values()) tallied(each);
    for (const each of me.channels.values()) { each.since *= habit; each.reacted *= habit; }
  }
  for (const each of [...memory.channels.values(), ...memory.authors.values()]) { each.posts *= habit; tallied(each.drew); }
  for (const each of [memory.posted, memory.loved, ...memory.lovedBy.values()]) piled(each);
  active(memory);
  memory.from = Math.min(at, memory.until);
  return { habit: 1, liking: 1 };
}
const more = <K>(map: Map<K, number>, key: K, by: number) => map.set(key, (map.get(key) ?? 0) + by);
const kept = <K, V>(map: Map<K, V>, key: K, make: () => V): V => {
  if (!map.has(key)) map.set(key, make());
  return map.get(key)!;
};

/** Whether someone was seen on a channel. */
export const isOn = (memory: Memory, person: number, channel: string): boolean => memory.selves.get(person)?.channels.has(channel) ?? false;

/** Someone is seen on a channel. `at`: null when the hour was not. */
function arrive(memory: Memory, person: number, channel: string, at: number | null, by: number): Self {
  const me = kept(memory.selves, person, (): Self => ({
    channels: new Map(), acts: tally(), ties: new Map(), bonds: new Map(), did: new Map(), loved: heap(), day: [0, 0], week: [0, 0], active: 0, last: 0,
  }));
  const here = kept(memory.channels, channel, () => ({ posts: 0, drew: tally(), people: [] as number[] }));
  if (!me.channels.has(channel)) {
    me.channels.set(channel, { since: here.posts, reacted: 0 });
    here.people.push(person);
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

function pile(on: Heap, post: Met, by: number) {
  if (post.words) {
    for (let i = 0; i < TEXT_SIZE; i++) on.words[i]! += by * post.words[i]!;
    on.texts += by;
  }
  for (const look of post.looks) more(on.looks, look.join(": "), by);
  on.count += by;
}

/** A post appears. `watched` says whether those doing something about it were seen. */
export function appear(memory: Memory, post: Met, watched: boolean) {
  const { habit: by, liking } = counting(memory, post.at);
  pile(memory.posted, post, liking);
  arrive(memory, post.person, post.channel, post.at, by);
  if (watched) {
    memory.channels.get(post.channel)!.posts += by;
    kept(memory.authors, post.person, () => ({ posts: 0, drew: tally() })).posts += by;
  }
}

/**
 * Someone does something about a post, `seen` being when that was noticed at the
 * latest. `at` is null when the hour was not seen. `share` is 1 for what
 * happened, less for what is only likely; so is that of each of `kinds`.
 * `again`: they had been there already, and only did more.
 */
export function react(memory: Memory, person: number, post: Met, { at, seen, share, kinds, again = false }: {
  at: number | null; seen: number; share: number; kinds: Iterable<readonly [kind: string, share: number]>; again?: boolean;
}) {
  const { habit: now, liking: liked } = counting(memory, seen);
  const me = arrive(memory, person, post.channel, at, share * now);
  me.last += share * Math.max(0, (at ?? post.at) - me.last);
  const tallies = [me.acts, kept(me.ties, post.person, tally), memory.channels.get(post.channel)!.drew, kept(memory.authors, post.person, () => ({ posts: 0, drew: tally() })).drew];
  if (!again) {
    me.channels.get(post.channel)!.reacted += share * now;
    for (const each of tallies) each.all += share * now;
    pile(memory.loved, post, share * liked);
    pile(me.loved, post, share * liked);
  }
  for (const [kind, part] of kinds) {
    for (const each of tallies) more(each.kinds, kind, part * now);
    pile(kept(memory.lovedBy, kind, heap), post, part * liked);
  }
}

/** Someone does something about someone else: follows them, mentions them. Whether that wears off is for the data to say: how long ago it was is told as well. */
export function bind(memory: Memory, from: number, to: number, kind: string, channel: string, at: number | null, seen: number) {
  const by = counting(memory, seen).habit;
  const me = arrive(memory, from, channel, at, by);
  arrive(memory, to, channel, null, by);
  const bond = kept(kept(me.bonds, kind, () => new Map<number, { times: number; last: number }>()), to, () => ({ times: 0, last: 0 }));
  bond.times += 1;
  bond.last = Math.max(bond.last, seen);
}

/** Someone does something with one of the company's products. */
export function use(memory: Memory, person: number, kind: string, channel: string, at: number | null, seen: number) {
  const by = counting(memory, seen).habit;
  more(arrive(memory, person, channel, at, by).did, kind, by);
}

/** The names of all that may be counted, as found in the facts. */
export type Kinds = { looks: string[]; doing: string[]; bonds: string[]; did: string[] };

/** What there is to go by for one person before one post: counts, not yet read. */
export type Counts = {
  reacted: number; chances: number; usual: number;
  toAuthor: number; byAuthor: number; back: number;
  drew: number; perPost: number;
  words: { own: number; seen: number; crowd: number; usual: number } | null;
  day: number; week: number; active: number; crowdDay: number; crowdWeek: number;
  /** For each kind of look, if the post has it. */
  looks: ({ own: number; seen: number; crowd: number; usual: number } | null)[];
  /** For each kind of bond, from them to the author and from the author to them: how often, and how many days ago last; null where there is none. */
  to: ({ times: number; days: number } | null)[]; from: ({ times: number; days: number } | null)[];
  did: number[];
  silent: number; there: number;
};
/** What there is to go by for what one person does, once they come: of so many things done, so many of each kind. */
export type Acts = {
  /** Of all on the channel; by this person; about this author's posts; by this person about this author's posts. */
  all: number[]; own: number[]; author: number[]; tie: number[];
  /** How near the text is to what each kind was done about, and to what anything was. */
  near: { own: number; texts: number }[] | null;
  crowd: number;
  /** For each look of the post. */
  looks: number[][];
};

/** Counts everyone before one post; what is the same for all of them is counted once. */
export function counter(memory: Memory, post: Met, kinds: Kinds): { counts: (person: number) => Counts; acts: (person: number) => Acts } {
  const now = worth(memory, post.at, "habit");
  const liked = worth(memory, post.at, "liking");
  const here = memory.channels.get(post.channel)!;
  const [posts, reactions] = [here.posts / now, here.drew.all / now];
  const perPost = (reactions + 1) / (posts + 1);
  const usual = perPost / Math.max(here.people.length, 1);
  const [day, week] = [turn(post.at, DAY), turn(post.at, WEEK)];
  const { posted, loved, active } = memory;
  const near = (words: Float64Array, { words: sum, texts }: Heap) => (texts > 0 ? dot(words, sum) / texts : 0);
  const air = post.words && { crowd: near(post.words, loved), usual: near(post.words, posted) };
  // Its share of what is posted, and of what something is done about; nothing can be said of a look never seen before.
  const has = new Map(post.looks);
  const looks = kinds.looks.map((name) => {
    const look = `${name}: ${has.get(name)}`;
    const shown = has.has(name) ? (posted.looks.get(look) ?? 0) / posted.count : 0;
    return shown > 0 ? { look, usual: shown, crowd: ((loved.looks.get(look) ?? 0) / liked + shown) / (loved.count / liked + 1) } : null;
  });
  const author = memory.selves.get(post.person);
  const theirs = memory.authors.get(post.person);
  const byAuthor = (theirs?.posts ?? 0) / now;
  const [crowdDay, crowdWeek] = active > 0 ? [dot(day, memory.day) / active, dot(week, memory.week) / active] : [0, 0];

  /** All, and then each kind. */
  const none = [0, ...kinds.doing.map(() => 0)];
  const each = (of: Tally | undefined): number[] => {
    if (!of) return none;
    const all = [of.all / now];
    for (const kind of kinds.doing) all.push((of.kinds.get(kind) ?? 0) / now);
    return all;
  };
  let shared: Pick<Acts, "all" | "author" | "near" | "crowd" | "looks"> | undefined;
  const alike = () => (shared ??= {
    all: each(here.drew), author: each(theirs?.drew), crowd: air?.crowd ?? 0,
    near: post.words && kinds.doing.map((kind) => { const of = memory.lovedBy.get(kind); return { own: of ? dot(post.words!, of.words) / liked : 0, texts: (of?.texts ?? 0) / liked }; }),
    looks: looks.flatMap((look) => (look ? [[(loved.looks.get(look.look) ?? 0) / liked, ...kinds.doing.map((kind) => (memory.lovedBy.get(kind)?.looks.get(look.look) ?? 0) / liked)]] : [])),
  });
  const bondOf = (bond: { times: number; last: number } | undefined) => (bond ? { times: bond.times, days: Math.max(Math.min(post.at, memory.until) - bond.last, 0) / DAY } : null);
  return {
    counts: (person) => {
      const me = memory.selves.get(person)!;
      const mine = me.channels.get(post.channel);
      return {
        reacted: (mine?.reacted ?? 0) / now, chances: mine ? (here.posts - mine.since) / now : 0, usual,
        toAuthor: (me.ties.get(post.person)?.all ?? 0) / now, byAuthor, back: (author?.ties.get(person)?.all ?? 0) / now,
        drew: (theirs?.drew.all ?? 0) / now, perPost,
        words: air && { own: me.loved.texts > 0 ? dot(post.words!, me.loved.words) / liked : 0, seen: me.loved.texts / liked, crowd: air.crowd, usual: air.usual },
        day: dot(day, me.day) / now, week: dot(week, me.week) / now, active: me.active / now, crowdDay, crowdWeek,
        looks: looks.map((look) => look && { own: (me.loved.looks.get(look.look) ?? 0) / liked, seen: me.loved.count / liked, crowd: look.crowd, usual: look.usual }),
        to: kinds.bonds.map((kind) => bondOf(me.bonds.get(kind)?.get(post.person))), from: kinds.bonds.map((kind) => bondOf(author?.bonds.get(kind)?.get(person))),
        did: kinds.did.map((kind) => (me.did.get(kind) ?? 0) / now),
        silent: Math.max(Math.min(post.at, memory.until) - me.last, 0) / DAY,
        there: post.there?.has(person) ? 1 : 0,
      };
    },
    acts: (person) => {
      const me = memory.selves.get(person)!;
      const { all, author, near, crowd, looks } = alike();
      return { all, author, near, crowd, looks, own: each(me.acts), tie: each(me.ties.get(post.person)) };
    },
  };
}
