import assert from "node:assert/strict";
import { test } from "node:test";
import { build, compare, estimate, knowable, watch, type Action, type Raw } from "../src/index.ts";
import { market } from "../src/market.ts";

const worldOf = (raw: Raw, at: number) => estimate(build(knowable(raw, at)));
const post = (at: number): Action => ({ account: "author-3", at, text: "Our new menu is out", format: "text", replyTo: null, quoteOf: null });

const lively = market({ posts: 200, people: 60 });

test("a world of the past does not change when the future arrives", () => {
  const then = lively.end - 5 * 86_400_000;
  const untilThen = (rows: { observedAt: number }[]) => rows.filter((row) => row.observedAt <= then);
  const past = {
    accounts: lively.raw.accounts,
    posts: untilThen(lively.raw.posts), interactions: untilThen(lively.raw.interactions), observations: untilThen(lively.raw.observations),
  } as Raw;
  const draft = [[post(then)]];
  assert.deepEqual(compare(worldOf(lively.raw, then), draft, 24), compare(worldOf(past, then), draft, 24));
});

test("days nobody looked are not days nothing happened", () => {
  const day = 86_400_000;
  const last = Math.max(...[...lively.raw.posts, ...lively.raw.interactions, ...lively.raw.observations].map(({ observedAt }) => observedAt));
  const ask = (looked: number, at: number) => compare(worldOf(lively.raw, looked), [[post(at)]], 24).changes[0]!;
  assert.deepEqual(ask(last + 5 * day, last + 7 * day), ask(last, last + 7 * day));
});

test("what was never seen is unknown, not zero", () => {
  const raw: Raw = {
    accounts: [{ id: "a", channel: "x", handle: "a", company: true }],
    posts: [],
    interactions: [], observations: [],
  };
  const [change] = compare(worldOf(raw, 2), [[{ account: "a", at: 2, text: "Hello", format: null, replyTo: null, quoteOf: null }]], 24).changes;
  assert.deepEqual(change!.numbers, []);
  assert.deepEqual(change!.unknown.toSorted(), ["becoming a customer", "numbers", "passing on", "people", "words"]);
});

test("one person on two channels is one person once they say so", () => {
  const account = (id: string, channel: string) => ({ id, channel, handle: id, company: false });
  const by = (id: string, author: string, replyTo: string | null) =>
    ({ id, author, observedAt: 1, readAt: 1, postedAt: 1, text: "", format: null, replyTo, quoteOf: null });
  const raw: Raw = {
    accounts: [account("shop", "x"), account("mina", "x"), account("mina.kr", "threads")],
    posts: [by("p", "shop", null), by("r", "mina", "p"), by("t", "mina.kr", null)],
    interactions: [{ actor: "mina", kind: "same_as", post: null, account: "mina.kr", product: null, via: null, at: null, observedAt: 5 }],
    observations: [],
  };
  assert.equal(build(knowable(raw, 4)).people.length, 3);
  const facts = build(knowable(raw, 5));
  assert.equal(facts.people.length, 2);
  assert.deepEqual(facts.people[facts.accounts[2]!.person], { accounts: [1, 2], posts: [1, 2], reactedTo: [0], did: [] });
});

test("whom to look at next goes by what was not seen yet, and not by who the company is", () => {
  const account = (id: string, company: boolean) => ({ id, channel: "x", handle: id, company });
  const by = (id: string, author: string, replyTo: string | null, at = 1) =>
    ({ id, author, observedAt: at, readAt: at, postedAt: at, text: "", format: null, replyTo, quoteOf: null });
  const seenFor = (company: string): Raw => ({
    accounts: ["shop", "fan", "stranger", "quiet"].map((id) => account(id, id === company)),
    posts: [by("p", "shop", null, 9), by("r", "fan", "p", 9), by("s", "stranger", null)],
    // Someone known only for what they did about a stranger's post, and never looked at.
    interactions: [{ actor: "quiet", kind: "like", post: "s", account: null, product: null, via: null, at: 1, observedAt: 1 }], observations: [],
  });
  const order = (company: string) => watch(build(knowable(seenFor(company)))).map(({ handle }) => handle);
  assert.deepEqual(order("shop"), order("stranger"));
  assert.deepEqual(new Set(order("shop").slice(0, 2)), new Set(["stranger", "quiet"]));
  assert.equal(watch(build(knowable(seenFor("shop")))).find(({ handle }) => handle === "quiet")!.looked, null);
});

test("little, ordinary data never gives impossible or falsely certain answers", () => {
  const hour = 3_600_000;
  const [accounts, start] = [["a", "b", "c"], Date.UTC(2026, 0, 1)];
  const days = 14;
  const now = start + days * 24 * hour;
  // Three accounts post on the dot every day; their few likes never move between readings.
  const raw: Raw = { accounts: accounts.map((id) => ({ id, channel: "x", handle: id, company: false })), posts: [], interactions: [], observations: [] };
  for (let day = 0; day < days; day++) {
    accounts.forEach((author, i) => {
      const [id, postedAt] = [`${author}${day}`, start + (day * 24 + i) * hour];
      raw.posts.push({ id, author, observedAt: postedAt, readAt: postedAt, postedAt, text: `${author} ${day}`, format: null, replyTo: null, quoteOf: null });
      for (const later of [2, 12]) raw.observations.push({ post: id, account: null, metric: "likes", value: (day * 7 + i) % 4, observedAt: postedAt + later * hour });
    });
  }
  const draft: Action = { account: "a", at: now + 70 * hour, text: "a 3", format: null, replyTo: null, quoteOf: null };
  const { changes, best } = compare(worldOf(raw, now), [[draft], [draft]], 24, { channel: "x", metric: "likes" });
  assert.deepEqual(best!.candidate, null);
  assert.ok(Math.abs(best!.chances[0]! - 0.5) < 0.01);
  for (const { range } of changes[0]!.numbers) assert.ok(range.low >= 0 && range.high < 50, JSON.stringify(range));
});

