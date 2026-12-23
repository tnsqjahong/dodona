import assert from "node:assert/strict";
import { test } from "node:test";
import { build, compare, estimate, knowable, lesson, unseen, type Action, type Raw } from "../src/index.ts";
import { airOf } from "../src/air.ts";
import { market, write } from "../src/market.ts";
import { dot, random } from "../src/solve.ts";
import { textVector } from "../src/text.ts";

const HOUR = 3_600_000;
const views = { channel: "x", metric: "views" };
const worldOf = (raw: Raw, at: number) => estimate(build(knowable(raw, at)));
const draft = (text: string, at: number, account = "author-3"): Action[] => [{ account, at, text, format: "text", replyTo: null, quoteOf: null }];

test("following is learned where people follow, and not where they only happen to come after", () => {
  const { raw, end } = market({ posts: 500, people: 160, passing: true });
  const strongest = ({ people }: ReturnType<typeof worldOf>) => Math.max(...people!.brings!);
  const follow = strongest(worldOf(raw, end));
  // The same shares, with nobody coming along: every like is there without them.
  const { raw: plain } = market({ posts: 500, people: 160 });
  const alone = strongest(worldOf({ ...plain, interactions: [...plain.interactions, ...raw.interactions.filter(({ kind }) => kind === "repost")] }, end));
  assert.ok(follow > 0.2, `followed: ${follow}`);
  assert.ok(alone < follow / 5, `not followed: ${alone}`);

  const { changes } = compare(worldOf(raw, end), [draft(write("food", random(3)), end)], 24, views);
  const [change] = changes;
  assert.ok(change!.passed > 0 && change!.passed < change!.named);
  // Those who take it further are the ones others react to.
  assert.ok(change!.carriers.slice(0, 5).every(({ accounts, carries }) => accounts[0]!.startsWith("author-") && carries > 0));
  assert.ok(!change!.unknown.includes("passing on"));
});

test("sign-ups are foretold like any number of a post, once they were seen coming by way of posts", () => {
  const { raw, end } = market({ posts: 500, people: 160 });
  const next = random(5);
  const ours = raw.posts.filter(({ author }) => author === "author-3");
  const food = (text: string | null) => /메뉴|저녁|국물|디저트|점심|소스/.test(text!);
  let id = 0;
  const signups = ours.flatMap(({ id: via, text, postedAt }) => Array.from({ length: food(text) ? 2 + Math.floor(next() * 4) : Math.floor(next() * 1.3) }, () =>
    ({ actor: `u-${id++}`, kind: "signup", post: null, account: null, product: "menu", via, at: postedAt! + 10 * HOUR, observedAt: postedAt! + 10 * HOUR })));
  const told: Raw = {
    ...raw, accounts: [...raw.accounts, ...signups.map(({ actor }) => ({ id: actor, channel: "acme-app", handle: actor, company: false }))],
    interactions: [...raw.interactions, ...signups],
  };
  const goal = { channel: "x", metric: "signup" };
  const drafts = [draft(write("money", random(4)), end), draft(write("food", random(4)), end)];
  const { changes, best } = compare(worldOf(told, end), drafts, 24, goal);
  const signup = changes.map(({ numbers }) => numbers.find(({ metric }) => metric === "signup")!.range);
  assert.equal(best!.candidate, 1);
  assert.ok(signup[1]!.middle > 1 && signup[1]!.middle < 7 && signup[0]!.middle < signup[1]!.middle / 2, JSON.stringify(signup));
  assert.ok(changes.every(({ unknown }) => !unknown.includes("becoming a customer")));

  // Nobody else's post was ever seen to bring one, and without any telling nothing is known.
  assert.ok(compare(worldOf(told, end), [draft("글", end, "author-5")], 24, goal).changes[0]!.unknown.includes("becoming a customer"));
  assert.ok(compare(worldOf(raw, end), drafts, 24, goal).changes[0]!.unknown.includes("becoming a customer"));

  // A post not looked at yet is not a post nobody came by way of.
  const last = ours.at(-2)!;
  const { before, after } = lesson(worldOf(unseen(told, new Set([last.id])), end), worldOf(told, end), [drafts[1]!], 24, goal);
  const middle = ({ changes }: typeof before) => changes[0]!.numbers.find(({ metric }) => metric === "signup")!.range.middle;
  assert.ok(Math.abs(Math.log(middle(before) / middle(after))) < 0.2, `${middle(before)} and ${middle(after)}`);
});

test("saying the same again moves fewer where it was seen to", () => {
  const { raw, end } = market({ posts: 900, people: 100 });
  const said = new Map<string, string>();
  const tired = new Map(raw.posts.map(({ id, author, text }) => {
    const before = said.get(author);
    said.set(author, text!);
    return [id, before ? Math.exp(-1.5 * dot(textVector(before), textVector(text!))) : 1];
  }));
  const tiring: Raw = { ...raw, observations: raw.observations.map((row) => (row.metric === "views" ? { ...row, value: Math.round(row.value * tired.get(row.post!)!) } : row)) };
  const text = raw.posts.filter(({ author }) => author === "author-3").at(-1)!.text!;
  const world = worldOf(tiring, end);
  // The very same words, right after themselves and with something else said in between.
  const twice = compare(world, [draft(text, end)], 24, views).changes[0]!.numbers.find(({ metric }) => metric === "views")!.range.middle;
  const other = worldOf({ ...tiring, posts: tiring.posts.map((post) => (post.author === "author-3" && post.text === text ? { ...post, text: "청약 점수 계산. 세금 환급 받는 법" } : post)) }, end);
  const once = compare(other, [draft(text, end)], 24, views).changes[0]!.numbers.find(({ metric }) => metric === "views")!.range.middle;
  assert.ok(twice < once * 0.75, `${twice} against ${once}`);
});

test("that people change their minds is found out, and so is that they do not", () => {
  const shapeOf = (changing: boolean) => {
    const { raw, end } = market({ posts: 900, people: 120, changing });
    return worldOf(raw, end).people!.shape;
  };
  const [steady, turning] = [shapeOf(false), shapeOf(true)];
  // Nobody can be sure that nothing ever changes; but where it does not, what was liked long ago is hardly held for less.
  assert.ok(turning.liking < 30 && steady.liking > 8 * turning.liking, `${turning.liking} days where it changes, ${steady.liking} where not`);
  assert.ok(turning.habit > 4 * turning.liking && steady.habit > 8 * turning.liking, `${turning.habit} and ${steady.habit} days`);
});

test("that many say much the same is weighed too, where it was seen to matter", () => {
  const { raw, end } = market({ posts: 900, people: 100 });
  const facts = build(knowable(raw, end));
  const air = airOf(facts, [24 * HOUR]);
  const tired = new Map(facts.posts.map(({ id, channel, account, postedAt, text }) => [id, Math.exp(-0.8 * air(channel, account, postedAt!, textVector(text!))[0]!)]));
  const crowded: Raw = { ...raw, observations: raw.observations.map((row) => (row.metric === "views" ? { ...row, value: Math.round(row.value * tired.get(row.post!)!) } : row)) };
  // The day before, everyone else speaks of the same, or of something else.
  const [text, other] = ["새 메뉴가 나왔습니다. 국물이 정말 진해요", "청약 점수 계산. 세금 환급 받는 법"];
  const now = raw.posts.at(-1)!.postedAt! + HOUR;
  const after = (said: string) => {
    const world = worldOf({ ...crowded, posts: crowded.posts.map((post) => (post.author !== "author-3" && post.postedAt! > now - 24 * HOUR ? { ...post, text: said } : post)) }, now);
    return compare(world, [draft(text, now)], 24, views).changes[0]!.numbers.find(({ metric }) => metric === "views")!.range.middle;
  };
  const [full, quiet] = [after(text), after(other)];
  assert.ok(full < quiet * 0.6, `${full} against ${quiet}`);
});
