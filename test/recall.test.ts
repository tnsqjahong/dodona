import assert from "node:assert/strict";
import { test } from "node:test";
import { build, compare, estimate, knowable, loreOf, packLore, recall, stageOf, unpackLore, type Action, type World } from "../src/index.ts";
import { market } from "../src/market.ts";

const HOUR = 3_600_000;
const { raw, end } = market({ posts: 700, people: 200, answers: 150, passing: true });
const known = (at: number) => build(knowable(raw, at));
const drafts = ["국물이 진한 새 메뉴", "적금 금리 비교. 월급 관리 습관"].map((text): Action[] => [{ account: "author-3", at: end, text, format: "text", replyTo: null, quoteOf: null }]);
const ask = (world: World) => compare(world, drafts, 24, { channel: "x", metric: "views" });

test("what was learned is little, and read again it is the same world", () => {
  const world = estimate(known(end));
  const bytes = packLore(loreOf(world));
  assert.ok(bytes.length < 200_000, `${bytes.length} bytes`);
  assert.deepEqual(ask(recall(known(end), unpackLore(bytes))), ask(world));
});

test("told more without learning anew, it foretells about what one that learned anew does, and knows who is new", () => {
  const before = known(end - 72 * HOUR);
  const [now, anew] = [recall(known(end), loreOf(estimate(before))), estimate(known(end))].map(ask);
  now!.changes.forEach((change, i) => {
    const views = (each: typeof change) => each.numbers.find(({ metric }) => metric === "views")!.range.middle;
    for (const read of [views, ({ named }: typeof change) => named]) assert.ok(Math.abs(Math.log(read(change) / read(anew!.changes[i]!))) < 0.2, `${read(change)} against ${read(anew!.changes[i]!)}`);
  });
  const met = new Set(before.accounts.flatMap(({ id, person }) => (person >= 0 ? [id] : [])));
  const fresh = new Set(anew!.changes[0]!.movers.flatMap(({ accounts }) => accounts.filter((id) => !met.has(id))));
  assert.deepEqual(new Set(now!.changes[0]!.movers.flatMap(({ accounts }) => accounts.filter((id) => !met.has(id)))), fresh);
});

test("it is time to learn anew once there is so much more, or something never seen before; not at every look", () => {
  const stages = Array.from({ length: 10 * 24 }, (_, i) => stageOf(known(end - i * HOUR)));
  const times = new Set(stages).size;
  assert.ok(times > 1 && times < 24, `${times} times in ${stages.length} looks`);
  const first = { actor: "person-1", kind: "angry", post: raw.posts[0]!.id, account: null, product: null, via: null, at: end, observedAt: end };
  assert.notEqual(stageOf(build(knowable({ ...raw, interactions: [...raw.interactions, first] }, end))), stages[0]);
});

test("before anyone ever did a kind of thing, what is foretold is still a number", () => {
  const large = market({ posts: 1200, people: 1500, answers: 200, passing: true });
  const world = estimate(build(knowable(large.raw, large.end - 240 * HOUR)));
  for (const { numbers } of compare(world, drafts, 24).changes) for (const { range } of numbers) assert.ok(range.low <= range.middle && range.middle <= range.high, JSON.stringify(range));
});
