import assert from "node:assert/strict";
import { test } from "node:test";
import { build, compare, estimate, knowable, learned, pack, unpack, type Action, type Change, type Raw } from "../src/index.ts";
import { market } from "../src/market.ts";

// The made-up market is only something to put in. Nothing here says how right an answer is: that can be said of real data alone.
const DAY = 86_400_000;
const { raw, end } = market({ posts: 200, people: 60 });
const worldOf = (each: Raw) => estimate(build(knowable(each, end)));
const draft = (more: Partial<Action> = {}): Action[] => [{ account: "author-3", at: end, text: null, format: null, replyTo: null, quoteOf: null, ...more }];
const isNumber = ({ numbers }: Change, metric: string) => {
  const { low, middle, high } = numbers.find((each) => each.metric === metric)!.range;
  assert.ok(low >= 0 && low <= middle && middle <= high && Number.isFinite(high), `${metric}: ${low} ${middle} ${high}`);
};

test("whatever is told of posts, of people and of the world outside becomes a variable, and can be asked of a draft", () => {
  const told: Raw = {
    ...raw, posts: raw.posts.map((post, i) => ({ ...post, traits: { trade: i % 2 ? "baker" : "sailor", price: i % 7 } })),
    words: raw.accounts.map(({ id }, i) => ({ account: id, name: "trade", value: i % 3 ? "baker" : "sailor", observedAt: 0 })),
    observations: [...raw.observations, ...raw.posts.map(({ postedAt }, i) => ({ post: null, account: null, metric: "rain", value: i % 5, observedAt: postedAt! - 1 }))],
  };
  const world = worldOf(told);
  const names = Object.keys(learned(world.people!).odds);
  for (const name of ["person and post: same trade", "post price", "world rain"]) assert.ok(names.includes(name), `${name} is not among ${names.join(", ")}`);
  for (const change of compare(world, [draft({ traits: { trade: "baker", price: 3 } }), draft()], 24).changes) isNumber(change, "views");
});

test("what is no post at all is asked about in the same way", () => {
  const at = (i: number) => end - (60 - i) * DAY;
  const street: Raw = {
    accounts: [...Array.from({ length: 50 }, (_, i) => ({ id: `shop-${i}`, channel: "street", handle: `shop-${i}`, company: false })), { id: "us", channel: "street", handle: "us", company: true }],
    posts: Array.from({ length: 50 }, (_, i) => ({ id: `flyer-${i}`, author: `shop-${i}`, observedAt: at(i), readAt: at(i), postedAt: at(i), text: null, format: "flyer", traits: { surface: i % 2 ? "station" : "campus", copies: 100 * (1 + (i % 9)) }, replyTo: null, quoteOf: null })),
    interactions: [], observations: Array.from({ length: 50 }, (_, i) => ({ post: `flyer-${i}`, account: null, metric: "visits", value: 5 + (i * 13) % 40, observedAt: at(i) + 7 * DAY })),
  };
  const { changes, best } = compare(worldOf(street), ["station", "campus"].map((surface) => draft({ account: "us", format: "flyer", traits: { surface, copies: 500 } })), 7 * 24, { channel: "street", metric: "visits" });
  for (const change of changes) isNumber(change, "visits");
  assert.equal(best!.chances.length, 2);
});

test("a number that was only ever read at one age can be asked for at any other", () => {
  const world = worldOf({ ...raw, observations: raw.posts.map(({ id, postedAt }, i) => ({ post: id, account: null, metric: "views", value: 100 + (i * 37) % 900, observedAt: postedAt! + DAY })) });
  for (const hours of [1, 24, 72, 500]) isNumber(compare(world, [draft()], hours).changes[0]!, "views");
});

test("what was read only after a post is not heard when learning from it", () => {
  const followers = (more: (i: number) => number): Raw => {
    const accounts = Array.from({ length: 80 }, (_, i) => ({ id: `a${i}`, channel: "x", handle: `a${i}`, company: i === 0 }));
    const at = (i: number) => end - (90 - i) * DAY;
    return {
      accounts, interactions: [], posts: accounts.map(({ id }, i) => ({ id: `p${i}`, author: id, observedAt: at(i), readAt: at(i), postedAt: at(i), text: null, format: null, replyTo: null, quoteOf: null })),
      observations: accounts.flatMap(({ id }, i) => [
        { post: `p${i}`, account: null, metric: "views", value: 50 + (i * 53) % 700, observedAt: at(i) + DAY },
        { post: null, account: id, metric: "followers", value: 100, observedAt: at(i) - DAY }, { post: null, account: id, metric: "followers", value: more(i), observedAt: at(i) + DAY },
      ]),
    };
  };
  // Our own followers are the same in both; everyone else's grew by what came of their post in one, and not in the other.
  const ask = (each: Raw) => compare(worldOf(each), [draft({ account: "a0" })], 24).changes;
  assert.deepEqual(ask(followers((i) => (i === 0 ? 100 : 100 + (i * 53) % 700))), ask(followers(() => 100)));
});

test("sign-ups are not known until one was seen coming by way of a post, and then they are a number like any other", () => {
  const ours = raw.posts.filter(({ author }) => author === "author-3");
  const told: Raw = {
    ...raw, accounts: [...raw.accounts, ...ours.map((_, i) => ({ id: `u-${i}`, channel: "acme-app", handle: `u-${i}`, company: false }))],
    interactions: [...raw.interactions, ...ours.map(({ id, postedAt }, i) => ({ actor: `u-${i}`, kind: "signup", post: null, account: null, product: "menu", via: id, at: postedAt! + DAY / 2, observedAt: postedAt! + DAY / 2 }))],
  };
  const [before] = compare(worldOf(raw), [draft()], 24).changes;
  assert.ok(before!.unknown.includes("becoming a customer") && !before!.numbers.some(({ metric }) => metric === "signup"));
  const [after] = compare(worldOf(told), [draft()], 24).changes;
  assert.ok(!after!.unknown.includes("becoming a customer"));
  isNumber(after!, "signup");
});

test("a world that was kept and opened again answers as before", () => {
  const world = worldOf(raw);
  const asked = [draft({ text: "new coffee in town" }), draft({ text: "we are closed today", format: "image" })];
  assert.deepEqual(compare(unpack(pack(world)), asked, 24, { channel: "x", metric: "views" }), compare(world, asked, 24, { channel: "x", metric: "views" }));
});
