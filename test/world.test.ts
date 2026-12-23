import assert from "node:assert/strict";
import { test } from "node:test";
import { build, compare, estimate, knowable, score, watch, type Action, type Change, type Raw } from "../src/index.ts";
import { random } from "../src/solve.ts";
import { market, TOPICS, write, type Topic } from "../src/market.ts";

const views = { channel: "x", metric: "views" };
const next = random(99);
const worldOf = (raw: Raw, at: number) => estimate(build(knowable(raw, at)));
const post = (topic: Topic, at: number, account = "author-3"): Action =>
  ({ account, at, text: write(topic, next), format: "text", replyTo: null, quoteOf: null });

const lively = market();
const world = worldOf(lively.raw, lively.end);

test("drafts are told apart by what they say, and by whom they move", () => {
  const { changes, best } = compare(world, TOPICS.map((topic) => [post(topic, lively.end)]), 24, views);
  assert.equal(best!.candidate, TOPICS.indexOf("food"));
  // Likes come from people alone, and most people here care about food.
  const likes = { channel: "x", metric: "likes" };
  assert.equal(compare(world, TOPICS.map((topic) => [post(topic, lively.end)]), 24, likes).best!.candidate, TOPICS.indexOf("food"));
  changes.forEach((change, i) => {
    // The author's regulars are among the first for every draft; those who care about the topic only for its own.
    const caring = ({ movers }: Change) =>
      movers.slice(0, 15).filter(({ accounts }) => lively.cares.get(accounts[0]!) === TOPICS[i]).length;
    const elsewhere = changes.filter((_, j) => j !== i).map(caring);
    assert.ok(caring(change) >= Math.max(...elsewhere) + 4, `${TOPICS[i]}: ${caring(change)} against ${elsewhere}`);
  });
});

test("where words change nothing, no draft is called best", () => {
  const flat = market({ wordsMatter: false });
  const drafts = TOPICS.map((topic) => [post(topic, flat.end)]);
  assert.equal(compare(worldOf(flat.raw, flat.end), drafts, 24, views).best!.candidate, null);
  const [pairs] = score(flat.raw).pairs;
  assert.ok(Math.abs(pairs!.world - 0.5) < 0.05, `named the larger ${pairs!.world}`);
});

test("on posts it has not seen, the world beats guessing without one", () => {
  const { who, numbers: [number], pairs: [pair], over } = score(lively.raw);
  assert.ok(who.world > who.guess * 1.4, `who: ${who.world} against ${who.guess}`);
  assert.ok(number!.world < number!.guess, `off by x${number!.world} against x${number!.guess}`);
  assert.ok(Math.abs(number!.inRange - 0.8) < 0.05, `in range ${number!.inRange}`);
  assert.ok(pair!.world > 0.7, `named the larger ${pair!.world}`);
  // Nothing is set by hand, so the more was seen the better it gets.
  assert.ok(over.at(-1)!.who.world > over[0]!.who.world + 0.02, over.map(({ who }) => who.world.toFixed(3)).join(" "));
});

test("a world of the past does not change when the future arrives", () => {
  const then = lively.end - 30 * 86_400_000;
  const untilThen = (rows: { observedAt: number }[]) => rows.filter((row) => row.observedAt <= then);
  const past = {
    accounts: lively.raw.accounts,
    posts: untilThen(lively.raw.posts), interactions: untilThen(lively.raw.interactions), observations: untilThen(lively.raw.observations),
  } as Raw;
  const draft = [[post("food", then)]];
  assert.deepEqual(compare(worldOf(lively.raw, then), draft, 24), compare(worldOf(past, then), draft, 24));
});

test("take away the people a draft moves and it moves fewer", () => {
  const without = new Set([...lively.cares].filter(([, topic]) => topic === "food").map(([person]) => person));
  const raw = { ...lively.raw, interactions: lively.raw.interactions.filter(({ actor }) => !without.has(actor)) };
  const draft = [[post("food", lively.end)]];
  const [before] = compare(world, draft, 24).changes;
  const [after] = compare(worldOf(raw, lively.end), draft, 24).changes;
  assert.ok(after!.named < before!.named * 0.7, `${after!.named} of ${before!.named}`);
});

test("a campaign meets the same people again, so it moves fewer than its posts apart", () => {
  const day = 86_400_000;
  const [one, two] = [post("food", lively.end), post("food", lively.end + day)];
  const [together, first, second] = compare(world, [[one, two], [one], [two]], 24).changes;
  assert.ok(together!.named > Math.max(first!.named, second!.named));
  assert.ok(together!.named < first!.named + second!.named);
});

test("what was never seen is unknown, not zero", () => {
  const raw: Raw = {
    accounts: [{ id: "a", channel: "x", handle: "a", company: true }],
    posts: [],
    interactions: [], observations: [],
  };
  const [change] = compare(worldOf(raw, 2), [[{ account: "a", at: 2, text: "안녕", format: null, replyTo: null, quoteOf: null }]], 24).changes;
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

test("the collector is sent to the people nearest the company first", () => {
  const account = (id: string) => ({ id, channel: "x", handle: id, company: id === "shop" });
  const by = (id: string, author: string, replyTo: string | null) =>
    ({ id, author, observedAt: 1, readAt: 1, postedAt: 1, text: "", format: null, replyTo, quoteOf: null });
  const raw: Raw = {
    accounts: ["stranger", "friend-of-fan", "fan", "shop"].map(account),
    posts: [by("p", "shop", null), by("r", "fan", "p"), by("rr", "friend-of-fan", "r"), by("s", "stranger", null)],
    interactions: [], observations: [],
  };
  const order = watch(build(knowable(raw, 1))).map(({ handle, steps }) => [handle, steps]);
  assert.deepEqual(order, [["shop", 0], ["fan", 1], ["friend-of-fan", 2], ["stranger", null]]);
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

test("whom an answer answers decides who sees it and how far it goes", () => {
  const { raw, end } = market({ posts: 500, people: 200, answers: 500 });
  const world = worldOf(raw, end);
  const mine = raw.posts.filter(({ author, replyTo }) => author !== "author-3" && replyTo === null).slice(-40);
  const crowd = (id: string) => raw.interactions.filter(({ post }) => post === id).map(({ actor }) => actor);
  const [full, empty] = [mine.toSorted((a, b) => crowd(b.id).length - crowd(a.id).length)[0]!, mine.toSorted((a, b) => crowd(a.id).length - crowd(b.id).length)[0]!];
  const answer = (replyTo: string) => [{ account: "author-3", at: end, text: "좋은 이야기네요", format: "text", replyTo, quoteOf: null }];
  const { changes } = compare(world, [answer(full.id), answer(empty.id)], 24, views);
  const at = (change: Change, id: string) => change.movers.filter(({ accounts }) => crowd(id).includes(accounts[0]!));
  assert.ok(changes[0]!.named > changes[1]!.named, `${changes[0]!.named} against ${changes[1]!.named}`);
  const there = at(changes[0]!, full.id);
  const same = at(changes[1]!, full.id);
  assert.ok(there.reduce((sum, { chance }) => sum + chance, 0) > 2 * same.reduce((sum, { chance }) => sum + chance, 0));
  assert.ok(there.some(({ why }) => why === "there"));

  // Where a post was seen by more, an answer to it is too.
  const seen = (id: string) => raw.observations.filter(({ post, metric }) => post === id && metric === "views").at(-1)!.value;
  const [large, small] = [mine.toSorted((a, b) => seen(b.id) - seen(a.id))[0]!, mine.toSorted((a, b) => seen(a.id) - seen(b.id))[0]!];
  assert.equal(compare(world, [answer(small.id), answer(large.id)], 24, views).best!.candidate, 1);
});
