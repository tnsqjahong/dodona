import assert from "node:assert/strict";
import { test } from "node:test";
import { build, cameOf, estimate, knowable, lesson, record, score, unseen, type Raw } from "../src/index.ts";
import { market } from "../src/market.ts";

const HOUR = 3_600_000;
const day = (n: number) => Date.UTC(2026, 11, n);

test("a post's proof says who came, whom it was the first time for, and what they did then", () => {
  const post = (id: string, author: string, at: number) =>
    ({ id, author, observedAt: at, readAt: at, postedAt: at, text: "a post", format: null, replyTo: null, quoteOf: null });
  const act = (actor: string, kind: string, at: number, over: object) =>
    ({ actor, kind, post: null, account: null, product: null, via: null, at, observedAt: at, ...over });
  const raw: Raw = {
    accounts: ["acme", "acme-2", "rival", "mina", "joon", "sora", "u-1"].map((id) => ({ id, channel: "x", handle: id, company: id.startsWith("acme") })),
    posts: [post("old", "acme", day(1)), post("other", "rival", day(1)), post("new", "acme", day(10))],
    interactions: [
      act("mina", "like", day(2), { post: "old" }), act("joon", "like", day(2), { post: "other" }),
      act("mina", "signup", day(3), { product: "menu" }),
      ...["mina", "joon", "sora", "acme-2"].map((id) => act(id, "like", day(10) + HOUR, { post: "new" })),
      act("joon", "signup", day(11), { product: "menu" }), act("u-1", "purchase", day(12), { product: "menu", via: "new" }),
    ],
    observations: [],
  };
  const came = new Map(cameOf(build(knowable(raw, day(20))), ["new"]).map(({ accounts, ...rest }) => [accounts[0], rest]));
  assert.deepEqual([...came].map(([id, { known, first }]) => [id, known, first]),
    [["mina", true, false], ["joon", true, true], ["sora", false, true], ["u-1", false, true]]);
  assert.deepEqual(came.get("mina")!.then, []);
  assert.deepEqual(came.get("joon")!.then.map(({ kind, through }) => [kind, through]), [["signup", false]]);
  assert.deepEqual([came.get("u-1")!.kinds, came.get("u-1")!.then.map(({ kind, through }) => [kind, through])], [["purchase"], [["purchase", true]]]);
});

test("a result changes what is foretold next: up if more came than expected, down if less", () => {
  const { raw, end } = market({ posts: 200, people: 80 });
  const text = "Savings rates compared. Good habits for payday";
  const usual = raw.observations.filter(({ metric, post }) => metric === "views" && raw.posts.find(({ id }) => id === post)!.author === "author-3").map(({ value }) => value);
  /** The same post by the company, ending in few or in many. */
  const after = (views: number, fans: number): Raw => ({
    accounts: raw.accounts,
    posts: [...raw.posts, { id: "ours", author: "author-3", observedAt: end, readAt: end, postedAt: end - 48 * HOUR, text, format: "text", replyTo: null, quoteOf: null }],
    interactions: [...raw.interactions, ...Array.from({ length: fans }, (_, i) =>
      ({ actor: `person-${i}`, kind: "like", post: "ours", account: null, product: null, via: null, at: end - 47 * HOUR, observedAt: end }))],
    observations: [...raw.observations, { post: "ours", account: null, metric: "views", value: views, observedAt: end }],
  });
  const worldOf = (each: Raw) => estimate(build(knowable(each, end)));
  const draft = [{ account: "author-3", at: end - 48 * HOUR, text, format: "text", replyTo: null, quoteOf: null }];
  const views = { channel: "x", metric: "views" };
  const taught = (each: Raw) => { const world = worldOf(each); return lesson(estimate(unseen(each, new Set(["ours"]), world)), world, [draft], 24, views); };
  const middle = ({ changes }: ReturnType<typeof taught>["before"]) => changes[0]!.numbers.find(({ metric }) => metric === "views")!.range.middle;

  const [much, little] = [taught(after(Math.max(...usual) * 30, 60)), taught(after(1, 1))];
  assert.equal(middle(much.before), middle(little.before));
  assert.ok(middle(much.after) > middle(much.before), `${middle(much.before)} -> ${middle(much.after)}`);
  assert.ok(middle(little.after) < middle(little.before), `${middle(little.before)} -> ${middle(little.after)}`);
  assert.ok(much.people[0]!.length > 0);
});

test("what was foretold is held against what came, number by number and over time", () => {
  const foretold = { channel: "x", metric: "views", low: 50, middle: 99, high: 200 };
  const [views] = record([{ ...foretold, actual: 99 }, { ...foretold, actual: 399 }]);
  assert.deepEqual([views!.count, Math.round(views!.off * 10) / 10, views!.inRange], [2, 2, 0.5]);

  const { over, ...whole } = score(market({ posts: 150, people: 60 }).raw);
  assert.equal(over.length, 4);
  assert.equal(over.reduce((sum, { who }) => sum + who.posts, 0), whole.who.posts);
  assert.deepEqual(over.map(({ from }) => from), over.map(({ from }) => from).toSorted());
});
