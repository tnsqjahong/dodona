// The one format raw data arrives in. docs/raw-format.md explains it.
import { z } from "zod";

/** Text a database can keep: no broken characters. */
export const words = z.string().refine((text) => text.isWellFormed() && !text.includes("\0"), "there are broken characters");
export const label = words.min(1);
export const instant = z.iso.datetime({ offset: true });

export const AccountRef = z.strictObject({ channel: label, handle: label });

/** Anything else that was seen, under any name: a number or a word. */
export const Traits = z.record(label, z.union([z.number(), label]));

// Every field is written out. Null says there is none or it could not be seen.
const Content = z.strictObject({
  posted_at: instant.nullable(),
  text: words.nullable(),
  format: label.nullable(),
  traits: Traits.optional(),
  reply_to: label.nullable(),
  quote_of: label.nullable(),
});

const Post = z.strictObject({
  key: label,
  author: AccountRef,
  ref: label,
  observed_at: instant,
  content: Content.nullable(),
});

const PostTarget = z.strictObject({ post: label });
const AccountTarget = z.strictObject({ account: AccountRef });
const WorldTarget = z.strictObject({ world: z.literal(true) });
const ProductTarget = z.strictObject({ product: label });

const Interaction = z.strictObject({
  actor: AccountRef,
  kind: label,
  target: z.union([PostTarget, AccountTarget, ProductTarget]),
  via: label.nullable(),
  at: instant.nullable(),
  observed_at: instant,
});

// What comes of a post only grows from nothing; of accounts and of the world at large anything can be seen.
const Observation = z.union([
  z.strictObject({ target: PostTarget, metric: label, value: z.number().min(0), observed_at: instant }),
  z.strictObject({ target: z.union([AccountTarget, WorldTarget]), metric: label, value: z.union([z.number(), label]), observed_at: instant }),
]);

const Batch = z
  .strictObject({
    source: label,
    method: label,
    posts: z.array(Post),
    interactions: z.array(Interaction),
    observations: z.array(Observation),
  })
  .superRefine((batch, ctx) => {
    type Path = (string | number)[];
    const issue = (path: Path, message: string) => ctx.addIssue({ code: "custom", path, message });
    const listed = new Set<string>();
    const once = (path: Path, ...identity: unknown[]) => {
      const seen = JSON.stringify([path[0], ...identity]);
      if (listed.has(seen)) issue(path, "listed twice");
      listed.add(seen);
    };
    const who = ({ channel, handle }: AccountRef) => [channel, handle];
    const what = (target: z.infer<typeof Interaction>["target"] | z.infer<typeof Observation>["target"]) =>
      "account" in target ? who(target.account) : target;
    const moment = (at: string | null) => at && Date.parse(at);

    const keys = new Set(batch.posts.map((post) => post.key));
    const known = (path: Path, key: string | null) => {
      if (key !== null && !keys.has(key)) issue(path, `no post with key ${key}`);
    };
    batch.posts.forEach((post, i) => {
      once(["posts", i, "key"], post.key);
      once(["posts", i], who(post.author), post.ref);
      known(["posts", i, "content", "reply_to"], post.content?.reply_to ?? null);
      known(["posts", i, "content", "quote_of"], post.content?.quote_of ?? null);
    });
    batch.interactions.forEach((row, i) => {
      once(["interactions", i], who(row.actor), row.kind, what(row.target), moment(row.at));
      if ("post" in row.target) known(["interactions", i, "target"], row.target.post);
      known(["interactions", i, "via"], row.via);
    });
    batch.observations.forEach((row, i) => {
      once(["observations", i], what(row.target), row.metric, moment(row.observed_at));
      if ("post" in row.target) known(["observations", i, "target"], row.target.post);
    });
  });

export type Batch = z.infer<typeof Batch>;
export type AccountRef = z.infer<typeof AccountRef>;

export function parseBatch(file: string): Batch {
  const result = Batch.safeParse(JSON.parse(file));
  if (!result.success) throw new Error(z.prettifyError(result.error));
  return result.data;
}
