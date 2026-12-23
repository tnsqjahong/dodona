// A made-up market to try things on, seen the way a collector sees one. It says
// nothing about real people, and nothing about how right the engine is.
import type { Batch } from "./batch.ts";
import type { Raw, RawObservation, RawPost, RawInteraction } from "./raw.ts";
import { normal, random } from "./solve.ts";

const HOUR = 3_600_000;
export const START = Date.UTC(2026, 0, 1);

const WORDS = {
  food: ["Our new menu is out", "What shall we eat tonight", "The broth is really rich", "Say hello to fresh desserts", "Lunch specials, book a table", "Sauce cooked in our own kitchen"],
  sport: ["Weekend running routes we love", "Tried on some running shoes", "Cutting minutes off a marathon", "A gym routine, step by step", "Trail race entries are open", "Running without sore knees"],
  money: ["Savings rates compared", "Sorting out this month's spending", "A first go at buying stocks", "Claiming back your taxes", "Good habits for payday", "Working out a mortgage score"],
};
type Topic = keyof typeof WORDS;
const TOPICS = Object.keys(WORDS) as Topic[];

function write(topic: Topic, next: () => number): string {
  const pick = () => WORDS[topic][Math.floor(next() * WORDS[topic].length)]!;
  return `${pick()}. ${pick()}`;
}

export type Market = {
  raw: Raw;
  end: number;
};

/**
 * `answers`: posts that answer another; whoever is at the answered post is likelier to be seen at them.
 * `passing`: makers now and then share each other's posts, and their own followers come along.
 * `known`: each maker is known for one topic and mostly speaks of that.
 */
export function market({ posts = 1200, people = 300, authors = 12, answers = 0, passing = false, known = false, seed = 7 } = {}): Market {
  const next = random(seed);
  const pick = <T>(list: T[]) => list[Math.floor(next() * list.length)]!;
  const raw: Raw = { accounts: [], posts: [], interactions: [], observations: [] };
  const cares = new Map<string, Topic>();
  const crowd = Array.from({ length: people }, (_, i) => {
    const id = `person-${i}`;
    raw.accounts.push({ id, channel: "x", handle: id, company: false });
    // Most care about food, few about money.
    cares.set(id, pick<Topic>(["food", "food", "food", "food", "food", "food", "sport", "sport", "sport", "money"]));
    return { id, eager: normal(next) * 0.8, friends: new Set([Math.floor(next() * authors), Math.floor(next() * authors)]), hour: Math.floor(next() * 24) };
  });
  const makers = Array.from({ length: authors }, (_, i) => {
    const id = `author-${i}`;
    raw.accounts.push({ id, channel: "x", handle: id, company: i === 3 });
    return { id, size: 5 + normal(next) * 1.2 };
  });
  // How much each topic moves a post's views, the same for every author.
  const pull: Record<Topic, number> = { food: 0.7, sport: 0, money: -0.7 };

  for (let i = 0; i < posts; i++) {
    const maker = Math.floor(next() * authors);
    const topic = known && next() < 0.8 ? TOPICS[maker % TOPICS.length]! : pick(TOPICS);
    const postedAt = START + Math.floor(i * 1.2 * HOUR + next() * HOUR);
    const id = `post-${i}`;
    const seenAt = postedAt + (1 + next() * 5) * HOUR;
    const post: RawPost = {
      id, author: makers[maker]!.id, observedAt: seenAt, readAt: seenAt, postedAt,
      text: write(topic, next), format: "text", replyTo: null, quoteOf: null,
    };
    raw.posts.push(post);
    const level = makers[maker]!.size + pull[topic] + normal(next) * 0.4;
    for (const later of [0, 24, 24 * 4]) {
      const at = seenAt + later * HOUR;
      const views = Math.max(0, Math.round(Math.expm1(level + 0.35 * Math.log((at - postedAt) / HOUR) + normal(next) * 0.05)));
      const seen: RawObservation = { post: id, account: null, metric: "views", value: views, observedAt: at };
      raw.observations.push(seen);
    }
    let fans = 0;
    const hour = Math.floor((postedAt % (24 * HOUR)) / HOUR);
    for (const person of crowd) {
      const away = Math.min(Math.abs(hour - person.hour), 24 - Math.abs(hour - person.hour));
      const lean = -5.2 + person.eager + (person.friends.has(maker) ? 2 : 0)
        + (cares.get(person.id) === topic ? 1.8 : 0) + (away <= 3 ? 1 : 0);
      if (next() < 1 / (1 + Math.exp(-lean))) {
        const at = postedAt + next() * 3 * HOUR;
        const like: RawInteraction = {
          actor: person.id, kind: "like", post: id, account: null, product: null, via: null, at, observedAt: Math.max(at, seenAt),
        };
        raw.interactions.push(like);
        fans += 1;
      }
    }
    // For everyone seen by name there are three more nobody saw.
    raw.observations.push({ post: id, account: null, metric: "likes", value: fans * 4, observedAt: seenAt + 24 * HOUR });
  }
  if (passing) {
    const share = random(seed + 2);
    const there = new Set(raw.interactions.map(({ post, actor }) => `${post} ${actor}`));
    for (const { id, author, postedAt, observedAt } of [...raw.posts]) {
      makers.forEach((maker, i) => {
        if (maker.id === author || share() > 0.12) return;
        const at = postedAt! + share() * 0.5 * HOUR;
        raw.interactions.push({ actor: maker.id, kind: "repost", post: id, account: null, product: null, via: null, at, observedAt: Math.max(at, observedAt) });
        for (const { id: person, eager, friends } of crowd) {
          if (!friends.has(i) || there.has(`${id} ${person}`) || share() > 1 / (1 + Math.exp(1.2 - eager))) continue;
          there.add(`${id} ${person}`);
          const later = at + HOUR + share() * 4 * HOUR;
          raw.interactions.push({ actor: person, kind: "like", post: id, account: null, product: null, via: null, at: later, observedAt: Math.max(later, observedAt) });
        }
      });
    }
  }
  const chance = random(seed + 1);
  for (let i = 0; i < answers; i++) {
    const parent = raw.posts[Math.floor(chance() * posts)]!;
    const other = Math.floor(chance() * authors);
    if (makers[other]!.id === parent.author) continue;
    const postedAt = parent.postedAt! + chance() * 12 * HOUR;
    const seenAt = postedAt + (1 + chance() * 5) * HOUR;
    const id = `answer-${i}`;
    raw.posts.push({
      id, author: makers[other]!.id, observedAt: seenAt, readAt: seenAt, postedAt,
      text: write(TOPICS[Math.floor(chance() * TOPICS.length)]!, chance), format: "text", replyTo: parent.id, quoteOf: null,
    });
    const there = new Set(raw.interactions.flatMap(({ post, actor, at }) => (post === parent.id && at! <= postedAt ? [actor] : [])));
    const above = raw.observations.find(({ post, metric }) => post === parent.id && metric === "views")!.value;
    const level = 0.8 * Math.log1p(above) + 0.1 * makers[other]!.size - 1.5 + normal(chance) * 0.4;
    for (const later of [0, 24]) {
      const at = seenAt + later * HOUR;
      const views = Math.max(0, Math.round(Math.expm1(level + 0.35 * Math.log((at - postedAt) / HOUR))));
      raw.observations.push({ post: id, account: null, metric: "views", value: views, observedAt: at });
    }
    for (const person of crowd) {
      if (chance() < 1 / (1 + Math.exp(5.5 - person.eager - (there.has(person.id) ? 4 : 0)))) {
        const at = postedAt + chance() * 3 * HOUR;
        raw.interactions.push({ actor: person.id, kind: "like", post: id, account: null, product: null, via: null, at, observedAt: Math.max(at, seenAt) });
      }
    }
  }
  return { raw, end: START + (posts * 1.2 + 24 * 5) * HOUR };
}

/** The same market as a collector would hand it in, moved `later` by some milliseconds. */
export function marketFile({ raw }: Market, later = 0): Batch {
  const at = (ms: number) => new Date(ms + later).toISOString();
  const name = (id: string) => ({ channel: "x", handle: id });
  return {
    source: "made up", method: "made up",
    posts: raw.posts.map(({ id, author, observedAt, postedAt, text, format, replyTo }) => ({
      key: id, ref: id, author: name(author), observed_at: at(observedAt),
      content: { posted_at: at(postedAt!), text, format, reply_to: replyTo, quote_of: null },
    })),
    interactions: raw.interactions.map((row) => ({
      actor: name(row.actor), kind: row.kind, target: { post: row.post! }, via: null, at: at(row.at!), observed_at: at(row.observedAt),
    })),
    observations: raw.observations.map((row) => ({ target: { post: row.post! }, metric: row.metric, value: row.value, observed_at: at(row.observedAt) })),
  };
}
