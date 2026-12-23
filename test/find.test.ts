import assert from "node:assert/strict";
import { test } from "node:test";
import { build, find, gather, knowable, mapOf, parseBatch, type Asked, type FoundPerson, type FoundPost } from "../src/index.ts";

const at = (hour: number) => new Date(Date.UTC(2026, 11, 20, hour)).toISOString();
const who = (handle: string) => ({ channel: "x", handle });
const post = (key: string, handle: string, hour: number, text: string | null, more: object = {}) =>
  ({ key, ref: key, author: who(handle), observed_at: at(hour + 1), content: { posted_at: at(hour), text, format: "text", reply_to: null, quote_of: null, ...more } });
const facts = build(knowable(gather([parseBatch(JSON.stringify({
  source: "x", method: "x",
  posts: [
    post("coffee", "shop", 1, "Fresh coffee every morning", { traits: { topic: "coffee", price: 4 } }), post("tea", "rival", 2, "Tea is better", { traits: { topic: "tea" } }),
    post("answer", "mina", 3, "I want this coffee", { reply_to: "coffee" }), post("picture", "joon", 4, null),
  ],
  interactions: [
    { actor: who("joon"), kind: "like", target: { post: "coffee" }, via: null, at: at(5), observed_at: at(6) },
    { actor: who("sora"), kind: "like", target: { post: "tea" }, via: null, at: null, observed_at: at(6) },
  ],
  observations: [
    { target: { post: "coffee" }, metric: "views", value: 100, observed_at: at(3) }, { target: { post: "coffee" }, metric: "views", value: 300, observed_at: at(9) },
    { target: { post: "tea" }, metric: "views", value: 50, observed_at: at(3) },
    { target: { account: who("mina") }, metric: "country", value: "kr", observed_at: at(4) }, { target: { account: who("joon") }, metric: "followers", value: 900, observed_at: at(4) },
  ],
}))], [who("shop")])));
const ask = (question: Asked) => find(facts, question, question.near ? mapOf(facts) : undefined);
const people = (question: Omit<Asked, "of">) => (ask({ of: "people", ...question }).found as FoundPerson[]).map(({ accounts }) => accounts[0]!.handle).sort();
const posts = (question: Omit<Asked, "of">) => (ask({ of: "posts", ...question }).found as FoundPost[]).map(({ text }) => text);

test("people are found by what is told of them, what they did, and what it was about", () => {
  assert.deepEqual(people({ where: [{ name: "told.country", is: "=", value: "kr" }] }), ["mina"]);
  assert.deepEqual(people({ where: [{ name: "told.followers", is: ">", value: 500 }] }), ["joon"]);
  assert.deepEqual(people({ where: [{ name: "cameFor", is: "has", value: "COFFEE" }] }), ["joon", "mina"]);
  assert.deepEqual(people({ where: [{ name: "cameTo", is: "=", value: "rival" }] }), ["sora"]);
  assert.deepEqual(people({ where: [{ name: "did.like", is: ">=", value: 1 }, { name: "met", is: "=", value: false }] }), ["sora"]);
});

test("posts are found by their words, traits, numbers and times, in the order asked for", () => {
  assert.deepEqual(posts({ where: [{ name: "text", is: "has", value: "coffee" }], sort: { by: "at", down: true } }), ["I want this coffee", "Fresh coffee every morning"]);
  assert.deepEqual(posts({ sort: { by: "numbers.views", down: true }, count: 2 }), ["Fresh coffee every morning", "Tea is better"]);
  assert.deepEqual(posts({ where: [{ name: "at", is: ">", value: "2026-12-20T11:30:00+09:00" }] }).length, 2);
  assert.deepEqual(posts({ where: [{ name: "who", is: "=", value: "joon" }, { name: "traits.price", is: "<", value: 5 }] }), ["Fresh coffee every morning"]);
  assert.equal((ask({ of: "posts", where: [{ name: "readings", is: "=", value: 2 }] }).found[0] as FoundPost).numbers.views, 300);
});

test("what is not known can be asked for, and is never taken for an answer", () => {
  assert.deepEqual(posts({ where: [{ name: "text", is: "known", value: false }] }), [null]);
  assert.deepEqual(people({ where: [{ name: "looked", is: "known", value: false }] }), ["sora"]);
  assert.deepEqual(people({ where: [{ name: "told.country", is: "!=", value: "us" }] }), ["mina"]);
  assert.throws(() => ask({ of: "posts", where: [{ name: "numbers.vews", is: ">", value: 1 }] }), /numbers\.views/);
});

test("whoever lies near someone on the map can be asked for, and a part of many", () => {
  const joon = facts.accounts.find(({ handle }) => handle === "joon")!.id;
  const { total, found } = ask({ of: "people", near: joon, sort: { by: "away" }, count: 2 });
  assert.equal(total, 5);
  assert.deepEqual([(found[0] as FoundPerson).accounts[0]!.handle, (found[0] as FoundPerson).away, found.length], ["joon", 0, 2]);
  assert.equal(ask({ of: "people", from: 4 }).found.length, 1);
});
