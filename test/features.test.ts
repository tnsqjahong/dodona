import assert from "node:assert/strict";
import { test } from "node:test";
import { build, compare, estimate, knowable, learned, pack, score, unpack, type Action, type Case, type Raw } from "../src/index.ts";
import { consult, FORMULAS } from "../src/formulas.ts";
import { market } from "../src/market.ts";
import { CHANCE, fitWeighed, logistic, normal, random } from "../src/solve.ts";

const DAY = 86_400_000;
const { raw, end } = market({ posts: 500, people: 160 });
const draft = (more: Partial<Action>): Action[] => [{ account: "author-3", at: end, text: null, format: null, replyTo: null, quoteOf: null, ...more }];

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

/** Cases in which someone comes with these log odds. */
const casesOf = (count: number, chance: (a: number, b: number) => number, seed = 9): Case[] => {
  const next = random(seed);
  return Array.from({ length: count }, (_, i) => {
    const [a, b] = [2 * next() - 1, 2 * next() - 1];
    return { at: i, x: Float32Array.of(1, a, b), y: next() < logistic(chance(a, b)) ? 1 : 0, weight: 1, of: [Math.floor(i / 10), i % 10] };
  });
};

test("each formula has as much of a say as it is right", () => {
  const most = (chance: (a: number, b: number) => number) => {
    const { said } = consult(FORMULAS, casesOf(4000, chance), [0, 0, 0], CHANCE);
    assert.ok(Math.abs(said.reduce((sum, { say }) => sum + say, 0) - 1) < 1e-9);
    return said.reduce((a, b) => (b.say > a.say ? b : a)).name;
  };
  assert.equal(most((a, b) => 4 * a * b), "pairs");
  assert.equal(most((a, b) => (a > 0.3 && b < 0 ? 2 : -2)), "trees");
});

test("what is faint at first is believed faintly, and more each time it is seen again", () => {
  // The same truth, seen ten times and a thousand times over; and a thing that is nothing, seen as often.
  const kept = [100, 400, 1600, 6400].map((count) => {
    const mean = [0, 0, 0];
    const times = 12;
    for (let seed = 0; seed < times; seed++) {
      const cases = casesOf(count, (a) => 0.35 * a, seed + 1);
      const weights = fitWeighed(cases, [0, 0, 0], CHANCE);
      assert.ok(weights[1] !== 0 && weights[2] !== 0);
      weights.forEach((weight, i) => (mean[i]! += (i === 2 ? Math.abs(weight) : weight) / times));
    }
    return { real: mean[1]!, nothing: mean[2]! };
  });
  // Both are held possible at first; then the one comes to stand out, and the other fades.
  for (let i = 1; i < kept.length; i++) assert.ok(kept[i]!.nothing < kept[i - 1]!.nothing / 1.3, JSON.stringify(kept));
  assert.ok(kept[0]!.nothing > 0.1 && kept[0]!.real > 0.1 && Math.abs(kept[3]!.real - 0.35) < 0.05 && kept[3]!.nothing < 0.03, JSON.stringify(kept));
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
    return { x: Float32Array.of(1, a, far), y: next() < logistic(a - 1 - far / 500) ? 1 : 0, weight: 1 };
  });
  const [, weight, rare] = fitWeighed(cases, [0, 0, 0], CHANCE);
  assert.ok(Math.abs(weight! - 1) < 0.25 && rare! < 0 && rare! > -0.2, `${weight} ${rare}`);
});

test("what others did once each tells what our first would do", () => {
  // A funding site: every project by someone else, and dearer ones backed by fewer.
  const next = random(8);
  const [price, day] = [Array.from({ length: 240 }, () => Math.exp(2 + 3 * next())), (i: number) => end - (300 - i) * DAY];
  const account = (id: string, company = false) => ({ id, channel: "fund", handle: id, company });
  const site: Raw = {
    accounts: [...price.map((_, i) => account(`maker-${i}`)), account("us", true)],
    posts: price.map((each, i) => ({
      id: `project-${i}`, author: `maker-${i}`, observedAt: day(i), readAt: day(i), postedAt: day(i), text: "함께 만들어요", format: null, traits: { price: each }, replyTo: null, quoteOf: null,
    })),
    interactions: [],
    observations: price.flatMap((each, i) => {
      const all = Math.exp(8 - 0.6 * Math.log(each) + 0.5 * (next() + next() - 1));
      return [1, 7, 14].map((days) => ({ post: `project-${i}`, account: null, metric: "backers", value: Math.round(all * (days / 14) ** 0.5), observedAt: day(i) + days * DAY }));
    }),
  };
  const ours = (each: number): Action[] => [{ account: "us", at: end, text: "함께 만들어요", format: null, replyTo: null, quoteOf: null, traits: { price: each } }];
  const goal = { channel: "fund", metric: "backers" };
  const { changes, best } = compare(estimate(build(knowable(site, end))), [ours(15), ours(120)], 14 * 24, goal);
  [15, 120].forEach((each, i) => {
    const { range } = changes[i]!.numbers[0]!;
    const truth = Math.exp(8 - 0.6 * Math.log(each));
    assert.ok(range.low < truth && truth < range.high && range.high < 4 * range.low, `${JSON.stringify(range)} for ${truth}`);
  });
  assert.equal(best!.candidate, 0);
  const [marks] = score(site).numbers;
  assert.ok(marks!.posts > 100 && marks!.world < marks!.guess, JSON.stringify(marks));
});

/** Posts that got what they got by luck alone, and what else is told. */
const byChance = (accounts: string[], posts: { by: string; day: number; value: number; read: number[] }[], more: Raw["observations"] = []): Raw => ({
  accounts: accounts.map((id) => ({ id, channel: "x", handle: id, company: id.startsWith("us") })), interactions: [],
  posts: posts.map(({ by, day }, i) => ({ id: `${i}`, author: by, observedAt: end - day * DAY, readAt: end - day * DAY, postedAt: end - day * DAY, text: null, format: null, replyTo: null, quoteOf: null })),
  observations: [...posts.flatMap(({ value, day, read }, i) => read.map((later) => ({ post: `${i}`, account: null, metric: "views", value: Math.round(value), observedAt: end - (day - later) * DAY }))), ...more],
});
const rangeFor = (raw: Raw, account: string) =>
  compare(estimate(build(knowable(raw, end))), [[{ account, at: end, text: null, format: null, replyTo: null, quoteOf: null }]], 24).changes[0]!.numbers[0]!.range;

test("so does something that is no post at all: a flyer, by where it is handed out, how many there are and what it costs", () => {
  // Nobody was seen taking one, and nothing is known of their words; only how many came was told.
  const next = random(4);
  const day = (i: number) => end - (130 - i) * DAY;
  const flyers = Array.from({ length: 120 }, () => ({ copies: Math.round(200 * 20 ** next()), surface: next() < 0.5 ? "station" : "campus", cost: 50 + 50 * next() })).map((each) => ({ ...each, cost: Math.round(each.cost * each.copies) }));
  const came = ({ copies, surface }: { copies: number; surface: string }) => copies * (surface === "station" ? 0.03 : 0.01);
  const account = (id: string, company = false) => ({ id, channel: "street", handle: id, company });
  const street: Raw = {
    accounts: [...flyers.map((_, i) => account(`shop-${i}`)), account("us", true)],
    posts: flyers.map((traits, i) => ({ id: `flyer-${i}`, author: `shop-${i}`, observedAt: day(i), readAt: day(i), postedAt: day(i), text: null, format: "flyer", traits, replyTo: null, quoteOf: null })),
    interactions: [],
    observations: flyers.map((each, i) => ({ post: `flyer-${i}`, account: null, metric: "visits", value: Math.round(came(each) * Math.exp(0.3 * normal(next))), observedAt: day(i) + 7 * DAY })),
  };
  const asked = [500, 3000].flatMap((copies) => ["station", "campus"].map((surface) => ({ copies, surface, cost: copies * 75 })));
  const { changes, best } = compare(estimate(build(knowable(street, end))), asked.map((traits): Action[] => [{ account: "us", at: end, text: null, format: "flyer", traits, replyTo: null, quoteOf: null }]), 7 * 24, { channel: "street", metric: "visits" });
  changes.forEach(({ numbers: [visits] }, i) => assert.ok(visits!.range.low < came(asked[i]!) && came(asked[i]!) < visits!.range.high, `${JSON.stringify(visits!.range)} for ${came(asked[i]!)}`));
  assert.equal(best!.candidate, 2);
});

test("whatever was seen of posts can be asked of a draft, and is heard by whoever is asked: a quote moves fewer people here, and gets more views", () => {
  const quotes = new Map(raw.posts.map(({ id }, i) => [id, i % 3 === 0 && i > 0 ? raw.posts[i - 1]!.id : null]));
  const quoting: Raw = {
    ...raw, posts: raw.posts.map((post) => ({ ...post, quoteOf: quotes.get(post.id)! })),
    observations: raw.observations.map((row) => (row.metric === "views" && quotes.get(row.post!) ? { ...row, value: row.value * 4 } : row)),
    interactions: raw.interactions.filter(({ post }, i) => !quotes.get(post!) || i % 3 === 0),
  };
  const { changes } = compare(estimate(build(knowable(quoting, end))), [draft({ quoteOf: raw.posts.at(-1)!.id }), draft({})], 24);
  const [quote, plain] = changes.map(({ numbers }) => numbers.find(({ metric }) => metric === "views")!.range.middle);
  assert.ok(quote! > 2 * plain! && quote! < 6 * plain!, `${quote} against ${plain}`);
  assert.ok(changes[0]!.named < 0.6 * changes[1]!.named, `${changes[0]!.named} against ${changes[1]!.named}`);
});

test("once things have turned, learning anew comes nearer to them and does not run past", () => {
  // What a post looks like says nothing for long, and then all at once a great deal; long ago or only just now.
  for (const turn of [670, 850]) {
    const next = random(5);
    const posts = 1000;
    const at = (i: number) => end - (posts - i) * 3_600_000 * 2;
    const look = (i: number) => (i % 2 ? "video" : "text");
    const size = (i: number, format: string) => Math.exp(6 + (i < turn ? 0 : format === "video" ? 1.1 : -1.1));
    const turned: Raw = {
      accounts: Array.from({ length: 10 }, (_, i) => ({ id: `a${i}`, channel: "x", handle: `a${i}`, company: i === 0 })),
      posts: Array.from({ length: posts }, (_, i) => ({ id: `p${i}`, author: `a${Math.floor(next() * 10)}`, observedAt: at(i), readAt: at(i), postedAt: at(i), text: null, format: look(i), replyTo: null, quoteOf: null })),
      interactions: [],
      observations: Array.from({ length: posts }, (_, i) => ({ post: `p${i}`, account: null, metric: "views", value: Math.round(size(i, look(i)) * Math.exp(0.7 * normal(next))), observedAt: at(i) + 3_600_000 })),
    };
    const { changes } = compare(estimate(build(knowable(turned, end))), ["video", "text"].map((format): Action[] => [{ account: "a0", at: end, text: null, format, replyTo: null, quoteOf: null }]), 1);
    ["video", "text"].forEach((format, i) => {
      const { middle } = changes[i]!.numbers[0]!.range;
      assert.ok(Math.abs(Math.log(middle / size(posts, format))) < 0.5, `${middle} for ${size(posts, format)}`);
    });
  }
});

test("who comes turns with the world too, and where nothing turns nothing is forgotten", () => {
  // At first they come for what is long, and lately for what is short.
  const long = new Map(raw.posts.map(({ id, text }) => [id, [...text!].length > 20]));
  const [first, last] = [raw.posts[0]!.postedAt!, raw.posts.at(-1)!.postedAt!];
  const lately = new Map(raw.posts.map(({ id, postedAt }) => [id, postedAt! > first + 0.75 * (last - first)]));
  const liked = (turned: boolean): Raw => ({
    ...raw, posts: raw.posts.map((post) => ({ ...post, traits: { size: long.get(post.id) ? "long" : "short" } })),
    interactions: raw.interactions.filter(({ post }, i) => long.get(post!) !== (turned && lately.get(post!)) || i % 4 === 0),
  });
  const ask = (turned: boolean) => {
    const world = estimate(build(knowable(liked(turned), end)));
    const [much, little] = compare(world, ["long", "short"].map((size) => draft({ traits: { size } })), 24).changes.map(({ named }) => named);
    return { much: much!, little: little!, days: learned(world.people!).days };
  };
  const [still, turned] = [ask(false), ask(true)];
  assert.ok(still.much > 2 * still.little && turned.little > 1.5 * turned.much, JSON.stringify([still, turned]));
  assert.ok(turned.days < still.days, JSON.stringify([still, turned]));
});

test("what came of a post is not taken for what brought it", () => {
  // Followers are read only a day after each post, when its views have brought them.
  const next = random(11);
  const posts = Array.from({ length: 200 }, (_, i) => ({ by: `a${i}`, day: 100 - i / 2.2, value: Math.exp(5 + 3 * next()), read: [1] }));
  const followers = (account: string, value: number, day: number) => ({ post: null, account, metric: "followers", value: Math.round(value), observedAt: end - day * DAY });
  const raw = byChance([...posts.map(({ by }) => by), "us-small", "us-large"], posts,
    [...posts.map(({ by, value, day }) => followers(by, 50 + value, day - 1)), followers("us-small", 200, 1), followers("us-large", 3000, 1)]);
  const [small, large] = [rangeFor(raw, "us-small").middle, rangeFor(raw, "us-large").middle];
  assert.ok(Math.abs(Math.log(large / small)) < 0.1, `${small} with 200 followers, ${large} with 3000`);
});

test("a range holds as often as it says, also where only three others were ever seen", () => {
  let inside = 0;
  const times = 300;
  const next = random(31);
  for (let time = 0; time < times; time++) {
    const posts = ["a", "b", "c"].map((by) => ({ by, day: 20 + 150 * next(), value: Math.exp(6 + 1.1 * normal(next)), read: [1, 7] }));
    const { low, high } = rangeFor(byChance(["a", "b", "c", "us"], posts), "us");
    const came = Math.exp(6 + 1.1 * normal(next));
    if (came >= low && came <= high) inside += 1;
  }
  assert.ok(inside / times > 0.73 && inside / times < 0.88, `${inside} of ${times}`);
});

test("words that mean nothing do no harm, however many there are", () => {
  const next = random(17);
  const word = () => `w${Math.floor(next() * 60)}`;
  const noisy: Raw = { ...raw, posts: raw.posts.map((post) => ({ ...post, traits: { mark: word() } })), words: raw.accounts.map(({ id }) => ({ account: id, name: "tag", value: word(), observedAt: 0 })) };
  const [plain, full] = [raw, noisy].map((each) => estimate(build(knowable(each, end))));
  const asked = raw.posts.slice(-60).map(({ text }) => draft({ text }));
  const named = (world: typeof plain) => compare(world!, asked, 24).changes.map(({ movers }) => new Set(movers.slice(0, 15).map(({ accounts }) => accounts[0])));
  const [before, after] = [named(plain), named(full)];
  const same = before.reduce((sum, people, i) => sum + [...people].filter((person) => after[i]!.has(person)).length / 15, 0) / before.length;
  assert.ok(same > 0.8, `${same}`);
});
