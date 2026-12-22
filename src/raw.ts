// Raw facts as values, and the one place that decides what was known when.
// Times are milliseconds.

/** `company`: the company speaks from it. */
export type RawAccount = { id: string; channel: string; handle: string; company: boolean };
export type RawPost = {
  id: string;
  author: string;
  observedAt: number;
  /** When its content was first read; until then the content is unknown. */
  readAt: number | null;
  postedAt: number | null;
  text: string | null;
  format: string | null;
  replyTo: string | null;
  quoteOf: string | null;
};
export type RawInteraction = {
  actor: string;
  kind: string;
  post: string | null;
  account: string | null;
  product: string | null;
  via: string | null;
  at: number | null;
  observedAt: number;
};
export type RawObservation = {
  post: string | null;
  account: string | null;
  metric: string;
  value: number;
  observedAt: number;
};

export type Raw = {
  accounts: RawAccount[];
  posts: RawPost[];
  interactions: RawInteraction[];
  observations: RawObservation[];
};

declare const known: unique symbol;
/** Raw facts that had been observed by `at`. Only `knowable` makes one. */
export type RawAt = Raw & { at: number; [known]: true };

export function knowable(raw: Raw, at: number): RawAt {
  const seen = (row: { observedAt: number }) => row.observedAt <= at;
  return {
    at,
    accounts: raw.accounts,
    posts: raw.posts.filter(seen).map((post) =>
      post.readAt !== null && post.readAt <= at
        ? post
        : { ...post, readAt: null, postedAt: null, text: null, format: null, replyTo: null, quoteOf: null }),
    interactions: raw.interactions.filter(seen),
    observations: raw.observations.filter(seen),
  } as RawAt;
}
