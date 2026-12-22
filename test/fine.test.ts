import assert from "node:assert/strict";
import { test } from "node:test";
import { build, compare, estimate, knowable, type Action } from "../src/index.ts";
import { FINE } from "../src/fine.ts";
import { market, write } from "../src/market.ts";
import { random } from "../src/solve.ts";

test("worked out twice as finely, the answers are the same", () => {
  const { raw, end } = market({ posts: 700, people: 200, answers: 200, passing: true });
  const facts = build(knowable(raw, end));
  const drafts = (["food", "money"] as const).map((topic): Action[] => [{ account: "author-3", at: end, text: write(topic, random(3)), format: "text", replyTo: null }]);
  const ask = () => compare(estimate(facts), drafts, 24, { channel: "x", metric: "views" });
  const once = ask();
  for (const what of ["search", "learn", "lift", "spread", "draws", "cascades", "cuts", "plausible"] as const) FINE[what] *= 2;
  const twice = ask();
  assert.equal(once.best!.candidate, twice.best!.candidate);
  once.changes.forEach((change, i) => {
    const other = twice.changes[i]!;
    const near = (a: number, b: number, by: number, what: string) => assert.ok(Math.abs(Math.log(a / b)) < by, `${what}: ${a} and ${b}`);
    near(change.named, other.named, 0.1, "people");
    change.numbers.forEach(({ metric, range }, k) => (["low", "middle", "high"] as const).forEach((end) => near(range[end], other.numbers[k]!.range[end], 0.1, `${metric} ${end}`)));
    const top = new Set(other.movers.slice(0, 20).map(({ accounts }) => accounts[0]));
    assert.ok(change.movers.slice(0, 20).filter(({ accounts }) => top.has(accounts[0])).length >= 15);
  });
});
