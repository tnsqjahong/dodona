// Whom to look at next: whoever has most that was not seen yet.
import type { Facts } from "./facts.ts";

export type Watched = {
  account: string; channel: string; handle: string;
  /** What was seen of them so far: what they posted and did about others' posts, and how many did something about theirs. */
  did: number; drew: number;
  /** When something of their own was last seen, null if nothing ever was. */
  looked: number | null;
};

export function watch(facts: Facts): Watched[] {
  const latest = new Map<number, number>();
  const see = (account: number, at: number) => latest.set(account, Math.max(latest.get(account) ?? 0, at));
  facts.accounts.forEach(({ numbers, words }, account) => { for (const readings of [...numbers.values(), ...words.values()]) for (const { at } of readings) see(account, at); });
  for (const { account, seenAt } of facts.posts) see(account, seenAt);
  const seen = facts.people.map(({ posts, reactedTo }) => ({ did: posts.length + reactedTo.length, drew: posts.reduce((sum, post) => sum + facts.posts[post]!.reactors.size, 0) }));
  // Someone of whom little was seen is taken to have as much to see as anyone.
  const usual = seen.reduce((sum, { did, drew }) => sum + did + drew, 0) / Math.max(seen.length, 1);
  // Whoever was never looked at is unseen for as long as anyone has looked at all.
  let began = facts.at;
  for (const { seenAt } of facts.posts) began = Math.min(began, seenAt);
  for (const at of latest.values()) began = Math.min(began, at);
  return facts.accounts.flatMap(({ id, channel, handle, person }, account) => {
    if (person < 0) return [];
    const { did, drew } = seen[person]!;
    const looked = latest.get(account) ?? null;
    return [{ missed: (did + drew + usual) * (facts.at - (looked ?? began)), account: id, channel, handle, did, drew, looked }];
  }).sort((a, b) => b.missed - a.missed || b.did + b.drew - a.did - a.drew || a.channel.localeCompare(b.channel) || a.handle.localeCompare(b.handle))
    .map(({ missed: _, ...rest }) => rest);
}
