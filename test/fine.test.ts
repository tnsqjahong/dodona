import assert from "node:assert/strict";
import { test } from "node:test";
import { build, compare, estimate, knowable, type Action } from "../src/index.ts";
import { FINE } from "../src/fine.ts";
import { market, write } from "../src/market.ts";
import { random } from "../src/solve.ts";

test("worked out twice as finely, the answers are the same", () => {
  const { raw, end } = market({ posts: 700, people: 200, answers: 200, passing: true });
  const facts = build(knowable(raw, end));
  const next = random(3);
  const drafts = Array.from({ length: 12 }, (_, i): Action[] => [{ account: "author-3", at: end, text: write(i % 2 ? "money" : "food", next), format: "text", replyTo: null, quoteOf: null }]);
  const ask = () => { const world = estimate(facts); return drafts.map((_, i) => compare(world, i % 2 ? [drafts[i - 1]!, drafts[i]!] : [drafts[i]!], 24, { channel: "x", metric: "views" })); };
  const once = ask();
  for (const what of ["search", "learn", "others", "lift", "spread", "draws", "cascades", "cuts", "pairs", "plausible", "explanations", "contest", "held", "shown"] as const) FINE[what] *= 2;
  for (const what of ["step", "gain"] as const) FINE[what] /= 2;
  const twice = ask();
  const apart = (of: (answer: (typeof once)[number]) => number) => once.reduce((sum, answer, i) => sum + Math.abs(Math.log(of(answer) / of(twice[i]!))), 0) / once.length;
  const views = (end: "low" | "middle" | "high") => ({ changes }: (typeof once)[number]) => changes.at(-1)!.numbers.find(({ metric }) => metric === "views")!.range[end];
  const off = { people: apart(({ changes }) => changes.at(-1)!.named), low: apart(views("low")), middle: apart(views("middle")), high: apart(views("high")) };
  assert.ok(off.people < 0.12 && off.low < 0.1 && off.middle < 0.1 && off.high < 0.1, JSON.stringify(off));
  once.forEach(({ best }, i) => { if (i % 2) assert.equal(best!.candidate, twice[i]!.best!.candidate); });
  const same = once.map(({ changes }, i) => { const top = new Set(twice[i]!.changes.at(-1)!.movers.slice(0, 20).map(({ accounts }) => accounts[0])); return changes.at(-1)!.movers.slice(0, 20).filter(({ accounts }) => top.has(accounts[0])).length; });
  assert.ok(same.reduce((sum, count) => sum + count, 0) / same.length > 14, same.join());
});
