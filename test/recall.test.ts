import assert from "node:assert/strict";
import { test } from "node:test";
import { build, compare, estimate, knowable, loreOf, pack, packLore, recall, stageOf, unpackLore, type Action, type World } from "../src/index.ts";
import { market } from "../src/market.ts";

const HOUR = 3_600_000;
const { raw, end } = market({ posts: 300, people: 100, answers: 60, passing: true });
const known = (at: number) => build(knowable(raw, at));
const drafts = ["A new menu with a rich broth", "Savings rates compared. Good habits for payday"].map((text): Action[] => [{ account: "author-3", at: end, text, format: "text", replyTo: null, quoteOf: null }]);
const ask = (world: World) => compare(world, drafts, 24, { channel: "x", metric: "views" });

test("what was learned is little, and read again it is the same world", () => {
  const world = estimate(known(end));
  const bytes = packLore(loreOf(world));
  assert.ok(bytes.length < pack(world).length / 10, `${bytes.length} bytes`);
  assert.deepEqual(ask(recall(known(end), unpackLore(bytes))), ask(world));
});

test("told more without learning anew, it knows who is new", () => {
  const before = known(end - 72 * HOUR);
  const [now, anew] = [recall(known(end), loreOf(estimate(before))), estimate(known(end))].map(ask);
  const met = new Set(before.accounts.flatMap(({ id, person }) => (person >= 0 ? [id] : [])));
  const fresh = new Set(anew!.changes[0]!.movers.flatMap(({ accounts }) => accounts.filter((id) => !met.has(id))));
  assert.deepEqual(new Set(now!.changes[0]!.movers.flatMap(({ accounts }) => accounts.filter((id) => !met.has(id)))), fresh);
});

test("it is time to learn anew once there is so much more, or something never seen before; not at every look", () => {
  const stages = Array.from({ length: 10 * 24 }, (_, i) => stageOf(known(end - i * HOUR)));
  const times = new Set(stages).size;
  assert.ok(times > 1 && times < stages.length / 2, `${times} times in ${stages.length} looks`);
  const first = { actor: "person-1", kind: "angry", post: raw.posts[0]!.id, account: null, product: null, via: null, at: end, observedAt: end };
  assert.notEqual(stageOf(build(knowable({ ...raw, interactions: [...raw.interactions, first] }, end))), stages[0]);
});

test("before anyone ever did a kind of thing, what is foretold is still a number", () => {
  const large = market({ posts: 400, people: 300, answers: 60, passing: true });
  const world = estimate(build(knowable(large.raw, large.end - 120 * HOUR)));
  for (const { numbers } of compare(world, drafts, 24).changes) for (const { range } of numbers) assert.ok(range.low <= range.middle && range.middle <= range.high, JSON.stringify(range));
});
