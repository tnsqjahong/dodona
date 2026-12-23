import assert from "node:assert/strict";
import { test } from "node:test";
import { build, estimate, hoursFrom, knowable, newsSince, openings, waiting, type Raw } from "../src/index.ts";
import { market } from "../src/market.ts";

const HOUR = 3_600_000;
const { raw: made, end } = market({ posts: 300, people: 100, answers: 200 });
// Someone whose name is known, and who was never seen doing anything.
const raw: Raw = { ...made, accounts: [...made.accounts, { ...made.accounts[0]!, id: "stranger", handle: "stranger", company: false }] };
const cut = end - 10 * 24 * HOUR;
const factsOf = (each: Raw) => build(knowable(each, end));
const before = estimate(build(knowable(raw, cut)));

test("what goes far beyond what is usual stands out", () => {
  const later = raw.posts.filter(({ postedAt }) => postedAt! > cut);
  // One post goes far beyond its author's usual, and one person turns up everywhere.
  const [burst] = later.filter(({ replyTo }) => replyTo === null);
  const fan = raw.accounts.find(({ id }) => id.startsWith("person-") && raw.interactions.filter(({ actor }) => actor === id).length < 5)!.id;
  const loud: Raw = {
    ...raw,
    observations: raw.observations.map((row) => (row.post === burst!.id && row.metric === "views" ? { ...row, value: row.value * 60 + 500 } : row)),
    interactions: [...raw.interactions, ...later.filter(({ id }) => raw.interactions.some(({ post }) => post === id)).map(({ id, postedAt }) =>
      ({ actor: fan, kind: "like", post: id, account: null, product: null, via: null, at: postedAt! + HOUR, observedAt: postedAt! + HOUR }))],
  };
  const news = newsSince(before, factsOf(loud));
  assert.ok(news.posts.some(({ post, actual, foretold }) => post === burst!.id && actual > foretold.high));
  assert.ok(news.people.some(({ accounts }) => accounts[0] === fan));
});

test("so do someone never seen before who turns up everywhere, and an old post that takes off late", () => {
  const later = raw.posts.filter(({ postedAt }) => postedAt! > cut);
  const reached = later.filter(({ id }) => raw.interactions.some(({ post }) => post === id));
  // Posted and read before that time; read once more only now, far beyond what it had left to come.
  const old = raw.posts.findLast(({ id, postedAt }) => postedAt! < cut - 2 * 24 * HOUR && raw.observations.some(({ post, metric }) => post === id && metric === "views"))!;
  const had = Math.max(...raw.observations.flatMap(({ post, metric, value }) => (post === old.id && metric === "views" ? [value] : [])));
  const news = newsSince(before, factsOf({
    ...raw,
    interactions: [...raw.interactions, ...reached.map(({ id, postedAt }) =>
      ({ actor: "stranger", kind: "like", post: id, account: null, product: null, via: null, at: postedAt! + HOUR, observedAt: postedAt! + HOUR }))],
    observations: [...raw.observations, { post: old.id, account: null, metric: "views", value: had * 40 + 500, observedAt: end - HOUR }],
  }));
  assert.ok(news.people.some(({ accounts }) => accounts[0] === "stranger"), JSON.stringify(news.people));
  assert.ok(news.posts.some(({ post, actual, foretold }) => post === old.id && actual > foretold.high), JSON.stringify(news.posts));
});

test("whoever spoke to the company and got no answer is waiting", () => {
  const post = (id: string, author: string, at: number, replyTo: string | null) =>
    ({ id, author, observedAt: at, readAt: at, postedAt: at, text: "a post", format: null, replyTo, quoteOf: null });
  const small: Raw = {
    accounts: ["acme", "mina", "joon", "sora"].map((id) => ({ id, channel: "x", handle: id, company: id === "acme" })),
    posts: [post("p", "acme", 1, null), post("asked", "mina", 2, "p"), post("again", "joon", 3, "p"), post("reply", "acme", 4, "asked"), post("apart", "sora", 5, null)],
    interactions: [], observations: [],
  };
  assert.deepEqual(waiting(build(knowable(small, 9))), ["again"]);
});

test("where and when to act: every place asked about, and every hour of a day", () => {
  const world = estimate(factsOf(raw));
  const recent = raw.posts.filter(({ author, replyTo }) => author !== "author-3" && replyTo === null).slice(-20);
  const places = openings(world, "author-3", recent.map(({ id }) => ({ at: end, post: id })), 24, 5);
  assert.deepEqual(new Set(places.map(({ post }) => post)), new Set(recent.map(({ id }) => id)));
  assert.ok(places.every(({ named, fresh, people }) => fresh >= 0 && fresh <= named && people.length <= 5));
  const day = openings(world, "author-3", hoursFrom(end), 24, 5);
  assert.equal(new Set(day.map(({ at }) => new Date(at).getUTCHours())).size, 24);
});
