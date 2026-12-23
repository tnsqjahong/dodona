// One post, or a draft, as it is before anyone has done anything about it. This is
// the one place that says what a post is: whoever asks about it, who comes, what
// they do or how large a number gets, goes by the same.
import type { Air } from "./air.ts";
import { lastBefore, thereAt, type Facts, type Post, type Said } from "./facts.ts";
import type { Feature } from "./features.ts";
import type { Traits } from "./raw.ts";
import { dot } from "./solve.ts";
import { textVector } from "./text.ts";

/** What there is to go by besides the post itself. */
export type Context = {
  facts: Facts;
  /** Account -> all it said, oldest first. */
  said: Map<number, Said[]>;
  air: Air;
  /** All that may matter, each a variable of its own (`features.ts`). */
  features: Feature[];
  /** Who was seen at a post by some time, where people are numbered otherwise than in the post itself. */
  there?: (post: Post, at: number) => ReadonlySet<number>;
};

/** What it says of itself. `original`: the post it answers or quotes, as far as that was seen. */
export type Meant = {
  account: number; at: number; text: string | null; format: string | null; traits: Traits;
  answers: boolean; quotes: boolean; original: Post | null;
};
/** The same, and all that was to be seen around it when it appeared. */
export type Given = Meant & {
  person: number; channel: string;
  /** Its text as numbers. */
  words: Float64Array | null;
  /** What it looks like: its format and whatever else was said of it in a word, as [name, word]. */
  looks: [string, string][];
  /** The people already at the post it answers or quotes; null where it does neither. */
  there: ReadonlySet<number> | null;
  /** This account's previous post; null when there is none known. */
  last: Said | null;
  /** How much this repeats what the account said last, from 0 to 1. */
  again: number | null;
  /** How much like it others have lately said (`airOf`). */
  air: number[];
};
/** `told`: each variable that is the same for whoever meets it, in the order of `features`; null where nothing was told, and for those that differ from person to person. */
export type Sketch = Given & { told: (number | null)[] };

/** Whether a variable is the same for everyone who meets a post. */
export const ofPost = ({ varies }: Feature): boolean => varies === "post" || varies === "author";

export function sketchOf({ facts, said, air, features, there = thereAt }: Context, meant: Meant): Sketch {
  const { account, at, text, format, traits, answers, quotes, original } = meant;
  const { person, channel } = facts.accounts[account]!;
  const words = text === null ? null : textVector(text);
  const last = lastBefore(said.get(account), at);
  const given: Given = {
    ...meant, person, channel, words, last,
    looks: Object.entries({ ...traits, ...(format !== null && { format }) }).filter((each): each is [string, string] => typeof each[1] === "string"),
    // Answering something never seen: it is an answer, and nobody is known to be there.
    there: !answers && !quotes ? null : original ? there(original, at) : new Set(),
    again: words && last?.text != null ? dot(words, textVector(last.text)) : null, air: air(channel, account, at, words),
  };
  return { ...given, told: features.map((feature) => (ofPost(feature) ? feature.read(given, -1) : null)) };
}

/** What was never told differently of any post has nothing to say of them: without those, the variables and all sketches. */
export function differing(features: Feature[], sketches: Map<number, Sketch>): { features: Feature[]; sketches: Map<number, Sketch> } {
  const [first, ...rest] = sketches.values();
  const kept = features.flatMap((feature, i) => (!ofPost(feature) || rest.some(({ told }) => told[i] !== first!.told[i]) ? [i] : []));
  return { features: kept.map((i) => features[i]!), sketches: new Map([...sketches].map(([post, sketch]) => [post, { ...sketch, told: kept.map((i) => sketch.told[i]!) }])) };
}

/** The post that a collected one answers or quotes. */
export const originalOf = ({ posts }: Facts, { replyTo, quoteOf }: Pick<Post, "replyTo" | "quoteOf">): Post | null => posts[replyTo ?? quoteOf ?? -1] ?? null;

/** Every post whose hour is known, as it was before anyone did anything about it. */
export const sketchesOf = (context: Context): Map<number, Sketch> => new Map(context.facts.posts.flatMap((post, i) => {
  const { account, postedAt, text, format, traits, replyTo, quoteOf } = post;
  return postedAt === null ? [] : [[i, sketchOf(context, { account, at: postedAt, text, format, traits, answers: replyTo !== null, quotes: quoteOf !== null, original: originalOf(context.facts, post) })] as const];
}));
