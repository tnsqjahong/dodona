import assert from "node:assert/strict";
import { test } from "node:test";
import { build, compare, estimate, knowable, learned, score, type Action, type Raw } from "../src/index.ts";
import { market } from "../src/market.ts";
import { logistic, normal, random } from "../src/solve.ts";

const DAY = 86_400_000;
const { raw, end } = market({ posts: 500, people: 160 });
const worldOf = (each: Raw, at = end) => estimate(build(knowable(each, at)));
const draft = (more: Partial<Action> = {}): Action[] => [{ account: "author-3", at: end, text: null, format: "text", replyTo: null, quoteOf: null, ...more }];
const deed = (actor: string, kind: string, at: number, on: Partial<Raw["interactions"][number]>): Raw["interactions"][number] =>
  ({ actor, kind, post: null, account: null, product: null, via: null, at, observedAt: at, ...on });

test("what people do is foretold, not only that they come", () => {
  // Half of the people curse whatever is about money and like the rest; the others like everything. Some answer now and then.
  const next = random(5);
  const grim = new Set(raw.accounts.filter(({ id }) => id.startsWith("person-") && next() < 0.5).map(({ id }) => id));
  const money = new Set(raw.posts.filter(({ text }) => /적금|지출|주식|세금|월급|청약/.test(text!)).map(({ id }) => id));
  const moods: Raw = { ...raw, interactions: raw.interactions.map((row) => ({ ...row, kind: grim.has(row.actor) && money.has(row.post!) && next() < 0.9 ? "angry" : "like" })) };
  const [about, other] = compare(worldOf(moods), [draft({ text: "이번 달 지출 정리. 적금 금리 비교" }), draft({ text: "새 메뉴가 나왔습니다. 국물이 정말 진해요" })], 24).changes;
  assert.ok(about!.does.angry! > 5 * other!.does.angry! && about!.does.angry! > 1, `${about!.does.angry} against ${other!.does.angry}`);
  const angriest = about!.movers.toSorted((a, b) => b.does.angry! / b.chance - a.does.angry! / a.chance).slice(0, 30);
  assert.ok(angriest.filter(({ accounts }) => grim.has(accounts[0]!)).length >= 26);
  for (const { chance, does } of about!.movers) assert.ok(does.angry! <= chance + 1e-9 && does.like! <= chance + 1e-9);
  const { does } = score(moods);
  const angry = does.find(({ kind }) => kind === "angry")!;
  assert.ok(angry.world > angry.guess && Math.abs(Math.log(angry.expected / angry.came)) < 0.35, JSON.stringify(angry));
});

test("whom someone follows brings them, as soon as the data tells of it", () => {
  // A crowd nobody ever saw doing anything but following: some follow the company, some another.
  const next = random(9);
  const fans = Array.from({ length: 80 }, (_, i) => ({ id: `fan-${i}`, of: i % 2 ? "author-3" : "author-5" }));
  const told: Raw = {
    ...raw, accounts: [...raw.accounts, ...fans.map(({ id }) => ({ id, channel: "x", handle: id, company: false }))],
    interactions: [
      ...raw.interactions, ...fans.map(({ id, of }) => deed(id, "follow", raw.posts[0]!.postedAt! + DAY, { account: of })),
      ...raw.posts.flatMap(({ id: post, author, postedAt }) => fans.flatMap(({ id, of }) => (next() < (of === author ? 0.3 : 0.01) ? [deed(id, "like", postedAt! + DAY / 24, { post })] : []))),
      // And these began to only now.
      ...Array.from({ length: 20 }, (_, i) => deed(`new-${i}`, "follow", end - 1000, { account: i % 2 ? "author-3" : "author-5" })),
    ],
  };
  told.accounts.push(...Array.from({ length: 20 }, (_, i) => ({ id: `new-${i}`, channel: "x", handle: `new-${i}`, company: false })));
  const world = worldOf(told);
  assert.ok(learned(world.people!).odds["bond: follow"]! > 1.1, JSON.stringify(learned(world.people!).odds));
  const { movers } = compare(world, [draft()], 24).changes[0]!;
  const chance = (odd: number) => movers.filter(({ accounts: [id] }) => id!.startsWith("new-") && Number(id!.slice(4)) % 2 === odd).reduce((sum, { chance }) => sum + chance / 10, 0);
  assert.ok(chance(1) > 3 * chance(0), `${chance(1)} of new followers, ${chance(0)} of others`);
});

test("who will buy is foretold person by person, and what they bought before counts", () => {
  const next = random(13);
  const ours = raw.posts.filter(({ author }) => author === "author-3");
  const keen = new Set(raw.accounts.filter(({ id }) => id.startsWith("person-") && next() < 0.3).map(({ id }) => id));
  const bought: Raw = {
    ...raw, interactions: [...raw.interactions, ...[...keen].map((id) => deed(id, "visit", ours[0]!.postedAt! - DAY, { product: "menu" })),
      ...ours.flatMap(({ id: via, postedAt }) => raw.accounts.flatMap(({ id }) => (id.startsWith("person-") && next() < (keen.has(id) ? 0.12 : 0.003) ? [deed(id, "purchase", postedAt! + DAY / 12, { product: "menu", via })] : [])))],
  };
  const [change] = compare(worldOf(bought), [draft()], 24).changes;
  const likeliest = change!.movers.toSorted((a, b) => b.does.purchase! - a.does.purchase!).slice(0, 20);
  assert.ok(likeliest.filter(({ accounts }) => keen.has(accounts[0]!)).length >= 17);
  assert.ok(change!.does.purchase! > 2 && change!.does.purchase! < 12, `${change!.does.purchase}`);
});

test("a number comes from people, and the more is seen the plainer it is how many unknown stand behind each", () => {
  const [little, much] = [150, 1500].map(standingBehind);
  assert.ok(little!.food > little!.other && much!.food / much!.other > 1.5 * (little!.food / little!.other), JSON.stringify([little, much]));
});

function standingBehind(count: number): { food: number; other: number } {
  // Behind everyone who loves food there are thirty like them whom nobody knows by name; behind the others there is one.
  // Who comes hangs on the words, the hour and the author alike, so that only who comes explains them all at once.
  const next = random(21);
  const people = Array.from({ length: 120 }, (_, i) => ({ id: `p${i}`, food: i % 2 === 0 }));
  const posts = Array.from({ length: count }, (_, i) => ({ id: `q${i}`, by: Math.floor(next() * 8), food: next() < 0.5, at: end - (count + 10 - i) * DAY / 6 }));
  const morning = (at: number) => (at % DAY) / DAY < 0.5;
  const drawn = (food: boolean, post: { by: number; food: boolean; at: number }) => [post.food, morning(post.at), post.by % 2 === 0].reduce((sum, is) => sum + (is === food ? 0.6 : -0.6), -2.6);
  const came = posts.map((post) => people.filter(({ food }) => next() < logistic(drawn(food, post))));
  const write = (food: boolean) => (food ? "새 메뉴가 나왔습니다" : "주말 러닝 코스 추천");
  const made: Raw = {
    accounts: [...people.map(({ id }) => id), ...Array.from({ length: 8 }, (_, i) => `m${i}`)].map((id) => ({ id, channel: "x", handle: id, company: id === "m0" })),
    posts: posts.map(({ id, by, food, at }) => ({ id, author: `m${by}`, observedAt: at, readAt: at, postedAt: at, text: write(food), format: null, replyTo: null, quoteOf: null })),
    interactions: posts.flatMap(({ id: post, at }, i) => came[i]!.map(({ id }) => deed(id, "like", at + DAY / 48, { post }))),
    observations: posts.map(({ id, at }, i) => ({ post: id, account: null, metric: "views", observedAt: at + DAY / 6, value: Math.round(came[i]!.reduce((sum, { food }) => sum + (food ? 31 : 2), 0) * Math.exp(0.2 * normal(next))) })),
    words: people.map(({ id, food }) => ({ account: id, name: "into", value: food ? "food" : "sport", observedAt: 0 })),
  };
  const [change] = compare(worldOf(made), [[{ account: "m0", at: end, text: write(true), format: null, replyTo: null, quoteOf: null }]], 4).changes;
  const views = change!.numbers.find(({ metric }) => metric === "views")!.range.middle;
  const all = change!.movers.reduce((sum, { stands }) => sum + stands[0]!, 0);
  assert.ok(Math.abs(all / views - 1) < 1e-6, `${all} of ${views}`);
  const behind = (is: boolean) => { const them = change!.movers.filter(({ accounts: [id] }) => id!.startsWith("p") && (Number(id!.slice(1)) % 2 === 0) === is); return them.reduce((sum, { stands }) => sum + stands[0]!, 0) / them.reduce((sum, { chance }) => sum + chance, 0); };
  return { food: behind(true), other: behind(false) };
}

test("how large a number gets is said by whatever formula says it best", () => {
  // Dearer things are looked at more, but only up to a point; then hardly at all.
  const next = random(3);
  const posts = Array.from({ length: 600 }, (_, i) => ({ id: `q${i}`, by: `m${i % 30}`, at: end - (610 - i) * DAY / 6, price: Math.exp(4 * next()) }));
  const level = (price: number) => (price > 20 ? 3 : 4 + Math.log(price));
  const made: Raw = {
    accounts: Array.from({ length: 30 }, (_, i) => ({ id: `m${i}`, channel: "x", handle: `m${i}`, company: i === 0 })), interactions: [],
    posts: posts.map(({ id, by, at, price }) => ({ id, author: by, observedAt: at, readAt: at, postedAt: at, text: null, format: null, traits: { price }, replyTo: null, quoteOf: null })),
    observations: posts.flatMap(({ id, at, price }) => { const y = level(price) + 0.3 * normal(next); return [2, 24].map((later) => ({ post: id, account: null, metric: "views", value: Math.round(Math.expm1(y + 0.2 * Math.log(later))), observedAt: at + later * DAY / 24 })); }),
  };
  const world = worldOf(made);
  assert.ok(world.totals("x", "views")!.said.find(({ name }) => name === "sum")!.say < 0.5);
  const prices = [3, 15, 25, 50];
  const { changes } = compare(world, prices.map((price) => [{ account: "m0", at: end, text: null, format: null, replyTo: null, quoteOf: null, traits: { price } }]), 24);
  changes.forEach(({ numbers: [number] }, i) => {
    const truth = Math.expm1(level(prices[i]!) + 0.2 * Math.log(24));
    assert.ok(number!.range.low < truth && truth < number!.range.high, `at ${prices[i]}: ${JSON.stringify(number!.range)} for ${truth}`);
  });
});
