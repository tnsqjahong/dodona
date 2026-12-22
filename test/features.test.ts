import assert from "node:assert/strict";
import { test } from "node:test";
import { build, compare, estimate, knowable, learned, pack, unpack, type Action, type Case, type Raw } from "../src/index.ts";
import { choose, FORMULAS } from "../src/formulas.ts";
import { market } from "../src/market.ts";
import { fitWeighed, logistic, random } from "../src/solve.ts";

const DAY = 86_400_000;
const { raw, end } = market({ posts: 500, people: 160 });
const draft = (more: Partial<Action>): Action[] => [{ account: "author-3", at: end, text: null, format: null, replyTo: null, ...more }];

test("something nobody told the engine about is taken up as soon as the data tells of it", () => {
  // Every person has a trade, every post is about one, and most people pass by what is not theirs.
  const next = random(5);
  const trades = ["baker", "sailor"];
  const trade = new Map(raw.accounts.map(({ id }) => [id, trades[Math.floor(next() * 2)]!]));
  const about = new Map(raw.posts.map(({ id }) => [id, trades[Math.floor(next() * 2)]!]));
  const told: Raw = {
    ...raw,
    posts: raw.posts.map((post) => ({ ...post, traits: { trade: about.get(post.id)! } })),
    interactions: raw.interactions.filter(({ actor, post }) => post === null || trade.get(actor) === about.get(post) || next() < 0.15),
    words: [...trade].map(([account, value]) => ({ account, name: "trade", value, observedAt: 0 })),
  };
  const world = estimate(build(knowable(told, end)));
  assert.ok(learned(world.people!).odds["person and post: same trade"]! > 1.5, JSON.stringify(learned(world.people!).odds));
  const { changes } = compare(world, trades.map((each) => draft({ traits: { trade: each } })), 24);
  changes.forEach(({ movers }, i) => {
    const theirs = movers.slice(0, 20).filter(({ accounts }) => trade.get(accounts[0]!) === trades[i]).length;
    assert.ok(theirs >= 15, `${theirs} of 20 for ${trades[i]}`);
  });
});

test("so is something about the world at large, and it moves the numbers", () => {
  const days = Math.ceil((end - Math.min(...raw.posts.map(({ postedAt }) => postedAt!))) / DAY) + 1;
  const next = random(6);
  const stir = Array.from({ length: days }, (_, i) => ({ at: end - i * DAY, value: Math.exp(4 * next()) })).reverse();
  const then = (at: number) => stir.findLast((day) => day.at <= at)?.value ?? stir[0]!.value;
  const posted = new Map(raw.posts.map(({ id, postedAt }) => [id, postedAt!]));
  const told: Raw = {
    ...raw,
    observations: [
      ...raw.observations.map((row) => (row.post === null ? row : { ...row, value: Math.round(row.value * then(posted.get(row.post)!)) })),
      ...stir.map(({ at, value }) => ({ post: null, account: null, metric: "stir", value, observedAt: at })),
    ],
  };
  const middle = (last: number) => {
    const now: Raw = { ...told, observations: [...told.observations, { post: null, account: null, metric: "stir", value: last, observedAt: end }].filter(({ metric, observedAt, value }) => metric !== "stir" || observedAt !== end || value === last) };
    return compare(estimate(build(knowable(now, end))), [draft({})], 24).changes[0]!.numbers.find(({ metric }) => metric === "views")!.range.middle;
  };
  const [still, wild] = [middle(1), middle(50)];
  assert.ok(wild > 5 * still, `${still} when still, ${wild} when stirred`);
});

test("the formula that says best what came last is the one that is used", () => {
  const cases = (chance: (a: number, b: number) => number): Case[] => {
    const next = random(9);
    return Array.from({ length: 4000 }, () => {
      const [a, b] = [2 * next() - 1, 2 * next() - 1];
      return { x: Float64Array.of(1, a, b), hit: next() < logistic(chance(a, b)) ? 1 : 0, weight: 1 };
    });
  };
  const best = (chance: (a: number, b: number) => number) =>
    choose(FORMULAS, cases(chance), [0, 0, 0], ({ hit }, p) => -Math.log(hit ? p : 1 - p)).formula.name;
  assert.equal(best((a, b) => 2 * a - b), "sum");
  assert.equal(best((a, b) => 4 * a * b), "pairs");
  assert.equal(best((a, b) => (a > 0.3 && b < 0 ? 2 : -2)), "trees");
});

test("a world that was kept and opened again answers as before", () => {
  const world = estimate(build(knowable(raw, end)));
  const asked = [draft({ text: "new coffee in town" }), draft({ text: "we are closed today", format: "image" })];
  const goal = { channel: raw.accounts[0]!.channel, metric: "views" };
  assert.deepEqual(compare(unpack(pack(world)), asked, 24, goal), compare(world, asked, 24, goal));
});

test("what is learned settles, however rare and extreme a thing is", () => {
  // One in two hundred is far out of line; a step that trusts it too much would jump back and forth for ever.
  const next = random(4);
  const cases = Array.from({ length: 3000 }, () => {
    const [a, far] = [2 * next() - 1, next() < 0.005 ? 3000 * next() : 0];
    return { x: Float64Array.of(1, a, far), hit: next() < logistic(a - 1 - far / 500) ? 1 : 0, weight: 1 };
  });
  const [, weight, rare] = fitWeighed(cases, [0, 0, 0]);
  assert.ok(Math.abs(weight! - 1) < 0.25 && Math.abs(rare! + 1 / 500) < 0.02, `${weight} ${rare}`);
});
