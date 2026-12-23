// Files in the one format -> raw facts. The result does not depend on the order
// files come in: a post is its author and its number, what was read first
// stands, and the same thing seen twice is one thing.
import type { AccountRef, Batch } from "./batch.ts";
import type { Raw, RawInteraction, RawPost } from "./raw.ts";

// How files name accounts and posts is known here alone; to all else an id is only something to be compared.
export const accountId = ({ channel, handle }: AccountRef) => JSON.stringify([channel, handle]);
export const postId = (author: AccountRef, ref: string) => JSON.stringify([author.channel, author.handle, ref]);
export const accountOf = (id: string): AccountRef => { const [channel, handle] = JSON.parse(id); return { channel, handle }; };
export const refOf = (post: string): string => JSON.parse(post)[2];

const time = (at: string | null) => (at === null ? null : Date.parse(at));

/** `own`: the accounts the company speaks from. */
export function gather(batches: Batch[], own: AccountRef[] = []): Raw {
  const accounts = new Map<string, Raw["accounts"][number]>();
  const posts = new Map<string, RawPost>();
  const interactions = new Map<string, RawInteraction>();
  const observations = new Map<string, Raw["observations"][number]>();
  const words = new Map<string, NonNullable<Raw["words"]>[number]>();

  const account = (ref: AccountRef, company = false) => {
    const id = accountId(ref);
    if (!accounts.has(id)) accounts.set(id, { id, channel: ref.channel, handle: ref.handle, company });
    return id;
  };
  for (const ref of own) account(ref, true);

  for (const batch of batches) {
    const ids = new Map(batch.posts.map(({ key, author, ref }) => [key, postId(author, ref)]));
    const post = (key: string | null) => (key === null ? null : ids.get(key)!);
    for (const { key, author, observed_at, content } of batch.posts) {
      const id = ids.get(key)!;
      const at = Date.parse(observed_at);
      const known: RawPost = posts.get(id) ?? {
        id, author: account(author), observedAt: at, readAt: null, postedAt: null, text: null, format: null, traits: undefined, replyTo: null, quoteOf: null,
      };
      known.observedAt = Math.min(known.observedAt, at);
      if (content && (known.readAt === null || at < known.readAt)) {
        Object.assign(known, {
          readAt: at, postedAt: time(content.posted_at), text: content.text, format: content.format, traits: content.traits,
          replyTo: post(content.reply_to), quoteOf: post(content.quote_of),
        } satisfies Partial<RawPost>);
      }
      posts.set(id, known);
    }
    for (const { actor, kind, target, via, at, observed_at } of batch.interactions) {
      const what = {
        actor: account(actor), kind,
        post: "post" in target ? post(target.post) : null,
        account: "account" in target ? account(target.account) : null,
        product: "product" in target ? target.product : null,
        at: time(at),
      };
      const id = JSON.stringify(what);
      const seen = Date.parse(observed_at);
      const known = interactions.get(id);
      interactions.set(id, {
        ...what, via: known?.via ?? post(via), observedAt: Math.min(known?.observedAt ?? seen, seen),
      });
    }
    for (const { target, metric, value, observed_at } of batch.observations) {
      const what = {
        post: "post" in target ? post(target.post) : null,
        account: "account" in target ? account(target.account) : null,
        metric, observedAt: Date.parse(observed_at),
      };
      const id = JSON.stringify(what);
      if (typeof value === "number") {
        if (!observations.has(id)) observations.set(id, { ...what, value });
      } else if (!words.has(id)) words.set(id, { account: what.account, name: metric, value, observedAt: what.observedAt });
    }
  }
  return {
    accounts: [...accounts.values()], posts: [...posts.values()],
    interactions: [...interactions.values()], observations: [...observations.values()], words: [...words.values()],
  };
}
