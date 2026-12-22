// Who comes. The world keeps nothing of a person but counts of what they did
// (`memory.ts`). How those counts are read is not set by hand anywhere: how much
// must be seen of someone before they count as themselves rather than as people
// in general, how fast what was seen grows old, how strongly others bring them
// along, how much each trace weighs, and by which formula they come together.
// Each is whatever makes what happened likeliest. Every count is taken just
// before the moment it is asked about, so that what is fitted is always how well
// the past foretold what came next; with every new thing seen all of it is
// weighed again. What they do once they come is `doing.ts`.
import { effectsOf, fitDoing, held, readActs, ACTS, type Came, type Doing } from "./doing.ts";
import { lastBefore, saidBy, thereAt, type Facts, type Post } from "./facts.ts";
import type { Feature } from "./features.ts";
import { FINE } from "./fine.ts";
import { consult, together, type Fitted, type Formula, type Voice } from "./formulas.ts";
import { appear, bind, counter, DAY, emptyMemory, encounter, isOn, nothing, react, use, worth, type Acts, type Counts, type Encounter, type Kinds, type Lasting, type Memory } from "./memory.ts";
import { cameAlong, fitBrings, passOn, type Followers } from "./passing.ts";
import { belief, CHANCE, descend, dot, fitPlain, fitWeighed, logistic, mean, random } from "./solve.ts";

/** What sets one person apart from another before the same post, whatever the data. */
const TRACES = ["often", "tie", "answered", "liking", "hour", "weekday", "lately", "there"] as const;
/** What is the same for everyone: how much this author's posts draw, whether the post answers another, and how long its author had been silent. */
const OF_POST = ["drawn", "answer", "gap"] as const;
type Base = (typeof TRACES)[number] | (typeof OF_POST)[number];
const BASE: Base[] = [...TRACES, ...OF_POST];
const BASE_SIZE = 1 + BASE.length;
const OFTEN = 1 + BASE.indexOf("often");

/** How counts are read. */
export type Shape = Lasting & {
  /** How much must be seen of someone before it counts as much as what is usual: that they do anything at all, about one author, about words, at hours, about looks; of an author, what their posts draw; and of anyone, what kind of thing they do. */
  pace: number; tie: number; taste: number; rhythm: number; looks: number; drawn: number; kind: number;
  /** How the pull of someone who came grows with how much one does about their posts: 0 not at all, 1 in step. */
  reach: number;
};
const FIRM = ["pace", "tie", "taste", "rhythm", "looks", "drawn"] as const;

/** What was learned of how people go. It says nothing of any one of them. */
export type PeopleLore = {
  shape: Shape;
  /** The names of all that is counted, and of all that is read of someone before a post, `x[0]` left out. */
  kinds: Kinds;
  names: string[];
  /** What each thing the data tells besides usually is. */
  middles: number[];
  /** What `x` usually is, where an ordinary person meets an ordinary post. */
  usual: Float32Array;
  /** The usual silence of an author before a post, on the log scale. */
  usualGap: number;
  /** What each formula learned and how much of a say it has, and what they say together. */
  said: Voice[];
  odds: Fitted;
  effects: number[];
  /** What they do once they come, for each kind of thing, and from how many who came that was learned. */
  doing: Doing[];
  came: number;
  /** How strongly each kind of thing done, and each kind of bond, brings others along; null while it was never seen who came first. */
  brings: Float64Array | null;
  /** Whether anyone known was seen at a post and then at an answer to it. */
  answers: boolean;
};
/** The people themselves, as they are known, and how to read them. */
export type People = PeopleLore & {
  /** What the data tells besides. */
  features: Feature[];
  memory: Memory;
  /** Post -> who it moved, going by what was known when it appeared (`crowdOf`). */
  crowds: Map<number, Float64Array>;
};

const rate = (times: number, chances: number, usual: number, firm: number) => (times + firm) / (chances + firm / usual);
const total = (list: number[]) => list.reduce((sum, value) => sum + value, 0);

/** The names of what `read` reads, in order, without what `features` add. */
const namesOf = ({ looks, bonds, did }: Kinds) => [
  ...BASE, ...looks.map((name) => `likes ${name}`), ...bonds.flatMap((kind) => [`bond: ${kind}`, `bond: ${kind}, lately`]), ...bonds.flatMap((kind) => [`bond back: ${kind}`, `bond back: ${kind}, lately`]), ...did.map((kind) => `did: ${kind}`),
];
/** Where in `x` begins what also may say what someone does: whom they follow, what they bought, and all that is told besides. */
const restFrom = ({ looks }: Kinds) => BASE_SIZE + looks.length;

/** Reads the counts into `x`: first 1, then the traces every world has, then likes, bonds and what they did; anything beyond is left empty. */
function read(counts: Counts, shape: Shape, usualGap: number, size: number): Float32Array {
  const { words } = counts;
  const pace = rate(counts.reacted, counts.chances, counts.usual, shape.pace);
  const x = new Float32Array(size);
  x[0] = 1;
  // In the order of `BASE`.
  x[1] = Math.log(pace);
  x[2] = Math.log(rate(counts.toAuthor, counts.byAuthor, pace, shape.tie) / pace);
  x[3] = Math.log1p(counts.back);
  x[4] = words ? held(words.own, words.seen, words.crowd, shape.taste) - words.usual : 0;
  x[5] = held(counts.day, counts.active, counts.crowdDay, shape.rhythm);
  x[6] = held(counts.week, counts.active, counts.crowdWeek, shape.rhythm);
  x[7] = -Math.log1p(counts.silent);
  x[8] = counts.there;
  x[9] = Math.log(rate(counts.drew, counts.byAuthor, counts.perPost, shape.drawn) / counts.perPost);
  x[10] = counts.answer;
  x[11] = counts.gap === null ? 0 : counts.gap - usualGap;
  let i = BASE_SIZE;
  for (const look of counts.looks) x[i++] = look ? Math.log(held(look.own, look.seen, look.crowd, shape.looks) / look.usual) : 0;
  for (const way of [counts.to, counts.from]) {
    for (const bond of way) {
      x[i++] = bond ? Math.log1p(bond.times) : 0;
      x[i++] = bond ? -Math.log1p(bond.days) : 0;
    }
  }
  for (const times of counts.did) x[i++] = Math.log1p(times);
  return x;
}

/** The same with all that is told besides, null where it is not. */
function readAll({ shape, usualGap, names, features, middles }: Pick<People, "shape" | "usualGap" | "names" | "features" | "middles">, counts: Counts, told: (number | null)[]): Float32Array {
  const size = 1 + names.length;
  const x = read(counts, shape, usualGap, size);
  for (let i = 0; i < told.length; i++) { const value = told[i]!; if (value !== null) x[size - features.length + i] = value - middles[i]!; }
  return x;
}
const NOTHING: never[] = [];
/** What the data tells besides, of someone before a post. */
const toldOf = (features: Feature[], given: Encounter["given"], person: number): (number | null)[] => {
  if (features.length === 0) return NOTHING;
  const both = { ...given, person };
  return features.map(({ read }) => read(both));
};

/** How many times as often as usual someone does anything about posts on a channel. */
export function paceAgainstUsual({ memory, shape, kinds }: People, person: number, channel: string): number {
  const { reacted, chances, usual } = counter(memory, nothing(channel, memory.until), kinds).counts(person);
  return rate(reacted, chances, usual, shape.pace) / usual;
}

/** How much someone's coming pulls at a person who did something about so many of their posts out of so many. */
const pullOf = (times: number, chances: number, pace: number, { tie, reach }: Shape) => Math.min(1, rate(times, chances, pace, tie)) ** reach;

/** Who may come along with whom on a channel at a time. */
export function followersAt({ memory, shape, kinds, brings }: People, channel: string, at: number): Followers {
  const followers: Followers = new Map();
  if (!brings?.some((strength) => strength > 0)) return followers;
  const now = worth(memory, at, "habit");
  const { counts } = counter(memory, nothing(channel, at), kinds);
  const bonds = brings.slice(kinds.doing.length);
  for (const person of memory.channels.get(channel)?.people ?? []) {
    const { reacted, chances, usual } = counts(person);
    const pace = rate(reacted, chances, usual, shape.pace);
    const me = memory.selves.get(person)!;
    const mine = new Map<number, { person: number; tie: number; bond: number }>();
    for (const [other, { all }] of me.ties) mine.set(other, { person, tie: pullOf(all / now, (memory.authors.get(other)?.posts ?? 0) / now, pace, shape), bond: 0 });
    kinds.bonds.forEach((kind, i) => {
      if (bonds[i]! > 0) for (const other of me.bonds.get(kind)?.keys() ?? []) mine.set(other, { person, tie: 0, ...mine.get(other), bond: (mine.get(other)?.bond ?? 0) + bonds[i]! });
    });
    for (const [other, how] of mine) {
      if (!followers.has(other)) followers.set(other, []);
      followers.get(other)!.push(how);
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
 * One person before one post, and whether they came. `before`: those they have to
 * do with who had come by then, or at all if they never came: how often they do
 * something about their posts, what those had done by then, and by which bonds
 * they are tied. `told`: what the data tells besides, null where it does not.
 */
type Row = {
  at: number; of: readonly [post: number, person: number]; counts: Counts; acts: Acts; told: (number | null)[];
  before: { times: number; chances: number; did: number[]; bonds: number[] }[]; y: number; weight: number;
};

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
    for (const [person, { kinds }] of post.reactors) {
      // In the order they did it: whatever they did later was not known before.
      const when = Map.groupBy(kinds, ([, { at, seenAt }]) => Math.max(at ?? seenAt, met.at));
      [...when].sort(([a], [b]) => a - b).forEach(([seen, done], i) => {
        // A reply or a quote is itself a post, which already says when they were there.
        const at = done.find(([kind, { at }]) => kind !== "reply" && kind !== "quote" && at !== null)?.[1].at ?? null;
        events.push({ at: seen, happen: (memory) => react(memory, person, met, { at, seen, share: 1, kinds: done.map(([kind]) => [kind, 1] as const), again: i > 0 }) });
      });
    }
  });
  for (const { from, to, kind, channel, at, seenAt } of facts.bonds) events.push({ at: at ?? seenAt, happen: (memory) => bind(memory, from, to, kind, channel, at, at ?? seenAt) });
  facts.people.forEach(({ did }, person) => {
    // What was bought by way of a post is already told with the post, and told again only as having been bought.
    for (const { kind, via, account, at, seenAt } of did) {
      events.push({ at: at ?? seenAt, happen: (memory) => use(memory, person, kind, facts.accounts[account]!.channel, via === null ? at : null, at ?? seenAt) });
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
function relive({ facts, from, events }: Past, features: Feature[], kinds: Kinds, lasting: Lasting, wanted: (index: number) => [came: number, not: number], hear: (index: number, rows: Row[]) => void): Memory {
  const memory = emptyMemory(lasting, from);
  const next = random(1);
  const [doing, bonds] = [new Map(kinds.doing.map((kind, i) => [kind, i])), kinds.bonds];
  const ask = (index: number, met: Encounter) => {
    const post = facts.posts[index]!;
    const [came, not] = wanted(index);
    const crowd = memory.channels.get(post.channel)?.people;
    if (!crowd || came + not === 0) return;
    const order = whoCameFirst(post);
    const { counts, acts } = counter(memory, met, kinds);
    const now = worth(memory, met.at, "habit");
    const here: Row[] = [];
    const add = (person: number, y: number, weight: number) => {
      const mine = order?.get(person) ?? Infinity;
      const me = memory.selves.get(person)!;
      const before: Row["before"] = [];
      if (order) {
        for (const other of new Set([...me.ties.keys(), ...bonds.flatMap((kind) => [...(me.bonds.get(kind)?.keys() ?? [])])])) {
          if (other === post.person || !((order.get(other) ?? Infinity) < mine)) continue;
          before.push({
            times: (me.ties.get(other)?.all ?? 0) / now, chances: (memory.authors.get(other)?.posts ?? 0) / now,
            did: [...post.reactors.get(other)!.kinds].flatMap(([kind, { at, seenAt }]) => ((at ?? seenAt) < mine ? [doing.get(kind)!] : [])),
            bonds: bonds.flatMap((kind, i) => (me.bonds.get(kind)?.has(other) ? [i] : [])),
          });
        }
      }
      here.push({ at: met.at, of: [index, person], counts: counts(person), acts: acts(person), told: toldOf(features, met.given, person), y, weight, before });
    };
    /** So many of those there who are asked about, each standing for as many as were passed over. */
    const some = (there: number[], fits: (person: number) => boolean, all: number, most: number, y: number) => {
      if (all <= most) for (const person of there) { if (fits(person)) add(person, y, 1); }
      else {
        // Whoever was picked is swapped to the front, so that nobody is picked twice, and nothing else has to be gone through.
        const moved = new Map<number, number>();
        const at = (i: number) => moved.get(i) ?? i;
        for (let i = 0, found = 0; found < most; i++) {
          const pick = i + Math.floor(next() * (there.length - i));
          const person = there[at(pick)]!;
          moved.set(pick, at(i));
          if (fits(person)) { add(person, y, all / most); found++; }
        }
      }
    };
    const known = [...post.reactors.keys()].filter((person) => isOn(memory, person, post.channel));
    some(known, () => true, known.length, came, 1);
    some(crowd, (person) => person !== post.person && !post.reactors.has(person), crowd.length - known.length - (isOn(memory, post.person, post.channel) ? 1 : 0), not, 0);
    hear(index, here);
  };
  for (const { happen } of events) happen(memory, ask);
  memory.until = facts.at;
  return memory;
}

/** How many who did not come to look at beside so many who did: what they tell is soon told, for it is by those who came that people are told apart. */
const othersTo = (came: number, enough: number) => Math.min(FINE.others * came, 3 * enough);
/** So many who came, and some who did not, each standing for those passed over, in the order they happened. */
function thin<R extends Pick<Row, "at" | "y" | "weight">>(rows: R[], enough: number): R[] {
  const take = (y: number, most: number) => {
    const all = rows.filter((row) => row.y === y);
    const step = Math.max(1, all.length / most);
    return Array.from({ length: Math.min(all.length, most) }, (_, i) => all[Math.floor(i * step)]!).map((row) => ({ ...row, weight: row.weight * step }));
  };
  const came = take(1, enough);
  return [...came, ...take(0, othersTo(came.length, enough))].sort((a, b) => a.at - b.at);
}

/** Null until some post was seen with people doing something about it who were already known. */
export function fitPeople(facts: Facts, features: Feature[], formulas: Formula[]): People | null {
  // To find out how to read the past, some of it is asked about over and over; at the end much more of it, once.
  const past = pastOf(facts);
  // Where nobody was seen doing anything, it is not known that nobody did.
  const telling = facts.posts.flatMap(({ reactors, postedAt }, index) => (reactors.size > 0 && postedAt !== null ? [index] : []));
  const reactions = total(telling.map((index) => facts.posts[index]!.reactors.size));
  /** Posts evenly spread over time with about so many who came, and some more of those who did not than are kept (`thin`). */
  const about = (enough: number) => {
    const every = Math.max(1, Math.floor(reactions / (2 * enough)));
    const posts = new Set(telling.filter((_, i) => i % every === 0));
    const not = Math.ceil((1.3 * othersTo(Math.min(reactions, enough), enough)) / Math.max(posts.size, 1));
    return (index: number): [number, number] => (posts.has(index) ? [Infinity, not] : [0, 0]);
  };
  const all = (names: Iterable<string>) => [...new Set(names)].sort();
  const kinds: Kinds = {
    looks: all(facts.posts.flatMap(({ format, traits }) => [
      ...(format === null ? [] : ["format"]), ...Object.entries(traits).flatMap(([name, value]) => (typeof value === "string" ? [name] : [])),
    ])),
    doing: all(facts.posts.flatMap(({ reactors }) => [...reactors.values()].flatMap(({ kinds }) => [...kinds.keys()]))),
    bonds: all(facts.bonds.map(({ kind }) => kind)),
    did: all(facts.people.flatMap(({ did }) => did.map(({ kind }) => kind))),
  };

  let shape: Shape = { pace: 1, tie: 1, taste: 1, rhythm: 1, looks: 1, drawn: 1, kind: 1, habit: Infinity, liking: Infinity, reach: 1 };
  const live = (lasting: Lasting) => {
    const rows: Row[] = [];
    relive(past, features, kinds, lasting, about(FINE.search), (_, here) => rows.push(...here));
    return thin(rows, FINE.search);
  };
  let rows = live(shape);
  if (!rows.some(({ y }) => y)) return null;
  const usualGap = mean(rows.flatMap(({ counts }) => counts.gap ?? []));
  const counted = 1 + namesOf(kinds).length;
  const names = [...namesOf(kinds), ...features.map(({ name }) => name)];
  // How often someone does anything carries over about one for one, unless the data says otherwise.
  const prior = [0, ...names].map((_, i) => (i === OFTEN ? 1 : 0));

  // --- how to read the counts
  let near: Float64Array | undefined;
  const plain = prior.slice(0, counted);
  const shaped = (firm: number[]): Shape => ({ ...shape, ...Object.fromEntries(FIRM.map((name, i) => [name, Math.exp(firm[i]!)])) });
  /** How far off each case is, read this way with the weights that suit it best. */
  const missed = (rows: Row[], firm: number[]): number[] => {
    const way = shaped(firm);
    const tried = rows.map(({ counts, y, weight }) => ({ x: read(counts, way, usualGap, counted), y, weight }));
    const best = (near = fitPlain(tried, plain, CHANCE, near));
    return tried.map(({ x, y, weight }) => weight * CHANCE.cost(dot(best, x), y));
  };
  const costOf = (rows: Row[]) => (firm: number[]) => (Math.max(...firm.map(Math.abs)) > 9 ? Infinity : total(missed(rows, firm)));
  const firmOf = () => FIRM.map((name) => Math.log(shape[name]));
  // Each case may stand for several, but is evidence only once.
  const stands = total(rows.map(({ y, weight }) => y * weight)) / total(rows.map(({ y }) => y));
  const settle = () => (shape = shaped(descend(costOf(rows), firmOf(), 0.5 * stands, 0.5)));
  settle();
  // How fast the past grows old: from never, by halves of all that was seen. Each
  // is believed as far as it foretells better than the others, and so the past
  // fades a little where there is a little evidence that it does.
  const span = (past.events.at(-1)!.at - past.from) / DAY;
  for (const what of ["liking", "habit"] as const) {
    const tries = [{ days: Infinity, missed: missed(rows, firmOf()) }];
    // The same cases are asked about each time, so that two ways differ by nothing else; past its best it only gets worse.
    for (let days = span; days > 1 / 24; days /= 2) {
      tries.push({ days, missed: missed(live({ ...shape, [what]: days }), firmOf()) });
      const costs = tries.map((each) => total(each.missed));
      if (costs.length > 3 && costs.at(-1)! > costs.at(-2)! && costs.at(-2)! > costs.at(-3)!) break;
    }
    const believed = belief(tries.map((each) => each.missed), rows.map(({ of }) => of[0]));
    const fading = tries.reduce((sum, { days }, i) => sum + believed[i]! / days, 0);
    if (fading === 0) continue;
    shape = { ...shape, [what]: 1 / fading };
    rows = live(shape);
    settle();
  }

  // --- who comes alone, and who comes along with others
  const middles = features.map(({ word }, i) => (word ? 0 : mean(rows.flatMap(({ told }) => told[i] ?? []))));
  const ways = kinds.doing.length + kinds.bonds.length;
  /** A case once it is read: what it was read from is no longer needed, but for what someone who came did. */
  type Read = Pick<Row, "at" | "of" | "y" | "weight" | "acts"> & { answer: number; tied: boolean; x: Float32Array; pulls: Float64Array };
  const pullsOf = ({ before }: Row, x: Float32Array) => {
    const pulls = new Float64Array(ways);
    for (const { times, chances, did, bonds } of before) {
      const pull = pullOf(times, chances, Math.exp(x[OFTEN]!), shape);
      for (const kind of did) pulls[kind]! += pull;
      for (const kind of bonds) pulls[kinds.doing.length + kind]! += 1;
    }
    return pulls;
  };
  const readOne = (row: Row): Read => {
    const x = readAll({ shape, usualGap, names, features, middles }, row.counts, row.told);
    const { at, of, y, weight, acts, counts, before } = row;
    return { at, of, y, weight, acts, answer: counts.answer, tied: before.length > 0, x, pulls: pullsOf(row, x) };
  };
  let known: Read[] = [];
  let seen = false;
  let brings = new Float64Array(ways);
  /** Whoever came along would not have come alone, and says nothing about what brings people of their own accord. */
  const apart = (rows: Read[], alone: Fitted) => rows.flatMap((row) => {
    const along = row.y ? cameAlong(logistic(alone(row.x)), dot(brings, row.pulls)) : 0;
    return along === 0 ? [row] : [{ ...row, weight: row.weight * (1 - along) }, { ...row, y: 0, weight: row.weight * along }];
  });
  let weights: ArrayLike<number> = prior;
  const alone: Fitted = (x) => dot(weights, x);
  // By turns: who came along, given what brings people alone; and what brings them alone, given who came along.
  const trials = () => known.map((row) => ({ ...row, alone: logistic(alone(row.x)) }));
  /** `from`: what the cases were read from, where how pull grows is still to be found out. */
  const tellApart = (cases: Read[], from: Row[] | null) => {
    known = cases;
    seen = known.some(({ y, tied }) => y && tied) && known.some(({ y, tied }) => !y && tied);
    weights = fitWeighed(apart(known, alone), prior, CHANCE, weights);
    // Until it has settled, or comes no nearer.
    for (let [moved, round] = [Infinity, 0]; seen; round++) {
      if (from && round > 0) {
        // How pull grows with how much one does about someone's posts.
        const reachTo = (reach: number) => { shape = { ...shape, reach }; known = known.map((each, i) => ({ ...each, pulls: pullsOf(from[i]!, each.x) })); };
        const [reach] = descend(([reach]) => { if (reach! < 0) return Infinity; reachTo(reach!); return fitBrings(trials(), ways, brings).cost; }, [shape.reach]);
        reachTo(reach!);
      }
      const before = brings;
      brings = fitBrings(trials(), ways, brings).brings as typeof brings;
      const change = Math.max(...brings.map((value, i) => Math.abs(value - before[i]!) / (0.1 + value)));
      if (round > 0 && (change <= 0.01 || change >= moved)) break;
      weights = fitWeighed(apart(known, alone), prior, CHANCE, weights);
      if (round > 0) moved = change;
    }
  };
  tellApart(rows.map(readOne), rows);
  const few = known;
  // Now that it is known how to read them, and about what to expect, many more are read: all that is kept is learned from these.
  const whole: Read[] = [];
  relive(past, features, kinds, shape, about(FINE.learn), (_, here) => { for (const row of here) whole.push(readOne(row)); });
  tellApart(thin(whole, FINE.learn), null);

  // --- what the formulas make of it
  const cases = apart(known, alone);
  const { said } = consult(formulas, cases, prior, CHANCE);
  const odds = together(formulas, said);
  const effects = effectsOf(known, odds, prior.length);
  const usual = Float32Array.from(prior, (_, i) => total(known.map(({ x, weight }) => weight * x[i]!)) / total(known.map(({ weight }) => weight)));

  // --- what they do once they come. A kind nobody was ever seen doing about an account's posts may just not be seen there.
  const told = new Map<number, Set<string>>();
  for (const { account, reactors } of facts.posts) for (const { kinds } of reactors.values()) for (const kind of kinds.keys()) told.set(account, (told.get(account) ?? new Set()).add(kind));
  const from = restFrom(kinds);
  const cameOf = (rows: Read[]): Came[] => rows.flatMap(({ of, y, weight, acts, answer, x }) => {
    if (!y) return [];
    const post = facts.posts[of[0]]!;
    const did = post.reactors.get(of[1])!.kinds;
    return [{ of, weight, acts, answer, rest: x.slice(from), did: kinds.doing.map((kind) => (told.get(post.account)!.has(kind) ? (did.has(kind) ? 1 : 0) : null)) }];
  });
  const { doing, firm } = fitDoing(cameOf(few), cameOf(known), kinds.doing, prior.length - from, formulas);
  shape = { ...shape, kind: firm };
  return meetAll(past, features, { shape, kinds, names, middles, usual, usualGap, said, odds, effects, doing, came: known.filter(({ y }) => y).length, brings: seen ? brings : null, answers: rows.some(({ counts }) => counts.there) });
}

/** The past once more, now that it is known how to read it: what is known of everyone, and whom each post moved of the people of its time. */
function meetAll(past: Past, features: Feature[], lore: PeopleLore): People {
  const { names, kinds, shape, usual, odds } = lore;
  const made = { ...lore, features };
  const crowds = new Map<number, Float64Array>();
  const plainOf = ordinary(names, features, usual);
  const memory = relive(past, features, kinds, shape, () => [FINE.lift, FINE.lift], (index, here) => {
    if (here.length > 0) {
      crowds.set(index, crowdOf(made, here.map(({ counts, told, acts, weight }) => {
        const x = readAll(made, counts, told);
        return { x, weight, alone: logistic(odds(x)), usual: logistic(odds(plainOf(x))), does: doesOf(made, acts, counts.answer, x) };
      })));
    }
  });
  return { ...made, memory, crowds };
}
/** Everyone as they are known by now, read as was learned before. */
export const knowPeople = (facts: Facts, lore: PeopleLore, features: Feature[]): People => meetAll(pastOf(facts), features, lore);
/** What was learned alone. */
export const learnedOf = ({ features: _, memory: __, crowds: ___, ...lore }: People): PeopleLore => lore;

type Made = Pick<People, "names" | "features" | "kinds" | "doing" | "came" | "shape">;
/** For someone who comes: how likely they do each kind of thing. */
const doesOf = ({ kinds, doing, shape }: Made, acts: Acts, answer: number, x: Float32Array): Float64Array => {
  const rest = x.subarray(restFrom(kinds));
  const does = new Float64Array(doing.length);
  for (let k = 0; k < does.length; k++) does[k] = logistic(doing[k]!.odds(readActs(acts, k, shape.kind, answer, rest)));
  return does;
};

/** Whether something is the same for everyone who meets a post. */
function ofPost({ names, features }: Pick<Made, "names" | "features">): (name: string) => boolean {
  const shared = new Set<string>([...OF_POST, ...features.filter(({ varies }) => varies === "post" || varies === "author").map(({ name }) => name)]);
  return (name) => shared.has(name);
}

/** The same person meeting an ordinary post at an ordinary time: whatever is of the post is taken as it usually is. */
function ordinary(names: string[], features: Feature[], usual: Float32Array): (x: Float32Array) => Float32Array {
  const own = new Set(["often", "tie", "answered", "lately", "drawn", ...features.filter(({ varies }) => varies === "person" || varies === "author").map(({ name }) => name)]);
  const post = names.flatMap((name, i) => (own.has(name) || /^(bond|bond back|did): /.test(name) ? [] : [i + 1]));
  return (x) => {
    const plain = x.slice();
    for (let k = 0; k < post.length; k++) plain[post[k]!] = usual[post[k]!]!;
    return plain;
  };
}

/** Each formula: how far off it was on what came last, the less the better, and how much of a say that gives it. */
export type Says = { name: string; off: number; say: number }[];
export const saysOf = (said: Voice[]): Says => said.map(({ name, off, say }) => ({ name, off, say }));

/**
 * What the world has learned about people. `odds`: how many times likelier
 * someone comes who has as much more of a trace as people usually differ by; 1
 * where it makes no difference, below 1 where it keeps them away. `does`: the
 * same for each kind of thing they do once they come. `brings`: how strongly it
 * brings others along that someone did such a thing, or is followed.
 */
export type Learned = {
  says: Says; odds: Record<string, number>; shape: Shape;
  does: Record<string, { says: Says; odds: Record<string, number> }>;
  brings: Record<string, number> | null;
};
export function learned({ names, effects, said, shape, kinds, doing, brings }: People): Learned {
  const rest = names.slice(restFrom(kinds) - 1);
  return {
    says: saysOf(said), shape, odds: Object.fromEntries(names.map((name, i) => [name, effects[i]!])),
    does: Object.fromEntries(doing.map(({ kind, said, effects }) => [kind, { says: saysOf(said), odds: Object.fromEntries([...ACTS, ...rest].map((name, i) => [name, effects[i]!])) }])),
    brings: brings && Object.fromEntries([...kinds.doing, ...kinds.bonds].map((kind, i) => [kind, brings[i]!])),
  };
}

/** One known person before a post. `alone`: the chance of coming of their own accord; `usual`: that for an ordinary post. `does`: of each kind of thing, how likely they do it if they come. */
type Moved = { x: Float32Array; alone: number; usual: number; does: Float64Array; weight?: number };
/** `chance`: that they come, alone or along with others. `why`: the one thing that sets them apart most. */
export type Likely = Moved & { person: number; chance: number; why: () => string };

/** A share of those who come. It is told no finer than from as many as it was learned from: less than once among all of them is as good as never. */
const shareOf = ({ came }: Made, share: number) => (share * came + 0.5) / (came + 1);

/** What `crowdOf` tells of those who come, by name. */
export const crowdNames = (made: Made): string[] => ["more", ...made.names.filter((name) => !ofPost(made)(name)), ...made.kinds.doing.map((kind) => `does ${kind}`)];

/**
 * Whom a post moves, of those known by name: how many more than an ordinary post
 * (a log ratio), what sets those who come apart from those who do not, and how
 * much of each kind of thing they do.
 */
export function crowdOf(made: Made, people: Moved[]): Float64Array {
  const shared = ofPost(made);
  const own = made.names.flatMap((name, i) => (shared(name) ? [] : [i + 1]));
  const out = new Float64Array(1 + own.length + made.doing.length);
  let [now, usually, all] = [0, 0, 0];
  for (const { x, alone, usual, does, weight = 1 } of people) {
    now += weight * alone; usually += weight * usual; all += weight;
    own.forEach((i, k) => (out[1 + k]! += weight * alone * x[i]!));
    does.forEach((share, k) => (out[1 + own.length + k]! += weight * alone * share));
  }
  for (let k = 1; k < out.length; k++) out[k]! /= now;
  own.forEach((i, k) => { let middle = 0; for (const { x, weight = 1 } of people) middle += (weight * x[i]!) / all; out[1 + k]! -= middle; });
  for (let k = 1 + own.length; k < out.length; k++) out[k] = Math.log(shareOf(made, out[k]!));
  out[0] = Math.log(now / usually);
  return out;
}

/**
 * Of a number that so many people make together, most of them unknown: how much
 * of it stands behind each one known, going by who else is like them. `matters`:
 * how much each thing `crowdOf` tells moves the number.
 */
export function standing(made: Made, matters: ArrayLike<number>, likely: Likely[]): Float64Array {
  const shared = ofPost(made);
  const own = made.names.flatMap((name, i) => (shared(name) ? [] : [i + 1]));
  const come = likely.reduce((sum, { chance }) => sum + chance, 0);
  const usual = Float64Array.from(made.doing, (_, k) => likely.reduce((sum, { chance, does }) => sum + chance * does[k]!, 0) / come);
  const parts = Float64Array.from(likely, ({ chance, x, does }) => {
    let more = 0;
    own.forEach((i, k) => (more += matters[1 + k]! * x[i]!));
    does.forEach((share, k) => (more += matters[1 + own.length + k]! * (shareOf(made, share) / shareOf(made, usual[k]!) - 1)));
    return chance * Math.exp(more);
  });
  const whole = parts.reduce((sum, part) => sum + part, 0);
  return parts.map((part) => part / whole);
}

/** Someone before a post, going by themselves alone. */
type Alone = Omit<Likely, "chance">;
/** Everyone before one post, those who are at what it answers and those who are not: nothing else about them differs from one answer to the next, if it is written alike at the same time. */
export type Before = Map<number, Alone>;

/** Everyone known on the channel before a post, or only those `asked`, each going by themselves alone. `before`: kept over posts that differ only in what they answer. */
export function eachAlone(people: People, post: Encounter, before?: Before, asked = people.memory.channels.get(post.channel)?.people ?? []): Alone[] {
  if (asked.length === 0) return [];
  const { memory, kinds, names, features, usual, odds } = people;
  const { counts, acts } = counter(memory, post, kinds);
  const plainOf = ordinary(names, features, usual);
  const shared = ofPost(people);
  /** What sets people apart, and what everyone is like in it, taken together. */
  let apart: { name: string; i: number; middle: number }[] | undefined;
  const apartOf = () => names.flatMap((name, i) => (shared(name) ? [] : [{ name, i: i + 1, middle: mean(all.map(({ x }) => x[i + 1]!)) }]));
  const meet = (person: number): Alone => {
    const seen = counts(person);
    const x = readAll(people, seen, toldOf(features, post.given, person));
    const log = odds(x);
    return {
      person, x, alone: logistic(log), usual: logistic(odds(plainOf(x))), does: doesOf(people, acts(person), seen.answer, x),
      // What would be lost if they were like everyone in this one thing.
      why: () => (apart ??= apartOf()).map(({ name, i, middle }) => {
        const alike = x.slice();
        alike[i] = middle;
        return { name, lost: log - odds(alike) };
      }).reduce((a, b) => (b.lost > a.lost ? b : a)).name,
    };
  };
  const all = asked.filter((person) => person !== post.person).map((person) => {
    const key = 2 * person + (post.there?.has(person) ? 1 : 0);
    const each = before?.get(key) ?? meet(person);
    before?.set(key, each);
    return each;
  });
  return all;
}

/** Everyone known on the channel, most likely first. `followers`: who comes along with whom, when that was worked out already. `before`: as in `eachAlone`. */
export function whoReacts(people: People, post: Encounter, followers: Followers = followersAt(people, post.channel, post.at), before?: Before): Likely[] {
  const all = eachAlone(people, post, before).map(({ person, x, alone, usual, does, why }): Likely => ({ person, x, alone, usual, does, why, chance: alone }))
    .sort((a, b) => b.alone - a.alone || a.person - b.person);
  if (followers.size > 0) {
    const now = passOn(all.map(({ person, alone, does }) => ({ person, alone, stir: stirOf(people.brings!, does) })), followers);
    for (const row of all) row.chance = now.get(row.person)!;
  }
  return all.sort((a, b) => b.chance - a.chance || a.person - b.person);
}

/** Some of those on a channel, for whom a post moves at large: half of them those who do most there, for they make up most of it, and half any others, each standing for those passed over. */
export function someOn({ memory }: People, channel: string): { person: number; weight: number }[] {
  const all = memory.channels.get(channel)?.people ?? [];
  if (all.length <= FINE.some) return all.map((person) => ({ person, weight: 1 }));
  const did = (person: number) => memory.selves.get(person)!.channels.get(channel)!.reacted;
  const sorted = all.toSorted((a, b) => did(b) - did(a) || a - b);
  const [most, rest] = [sorted.slice(0, FINE.some / 2), sorted.slice(FINE.some / 2)];
  const every = rest.length / (FINE.some / 2);
  return [...most.map((person) => ({ person, weight: 1 })), ...Array.from({ length: FINE.some / 2 }, (_, i) => ({ person: rest[Math.floor((i + 0.5) * every)]!, weight: every }))];
}

/** How strongly what someone would do carries. */
export const stirOf = (brings: Float64Array, does: Float64Array) => { let sum = 0; for (let k = 0; k < does.length; k++) sum += does[k]! * brings[k]!; return sum; };
