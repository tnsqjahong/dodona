# Build your own service

Dodona only computes. Collecting data, keeping it and showing the answers is up to whoever uses it.

1. Turn what you have into the [raw format](raw-format.md).
2. Build a world and ask it about your drafts.
3. Read the answer.
4. Keep the files and what was learned, and build again whenever new data arrives.

A small server that does all four is in [`examples/service.ts`](../examples/service.ts). Copy it and make it yours.

## Install

```bash
npm install github:tnsqjahong/dodona
```

pnpm works too. It is not on npm. In production, pin it by adding `#commit`. It needs Node 22.18 or later and ES
modules (`"type": "module"`). Types are included.

## From start to finish

This reads one file and holds two posts against each other. It runs as it stands.

```ts
import { readFile } from "node:fs/promises";
import { accountId, accountOf, build, compare, estimate, gather, knowable, parseBatch } from "dodona";

const me = { channel: "x", handle: "author-3" }; // the account you post from
const files = ["market.batch.json"];             // files in the raw format

const batches = await Promise.all(files.map(async (path) => parseBatch(await readFile(path, "utf8"))));
const world = estimate(build(knowable(gather(batches, [me]))));

const post = (text: string) => [{
  account: accountId(me), at: Date.now() + 3_600_000, text, format: "text", replyTo: null, quoteOf: null,
}];
const { changes, best } = compare(world, [post("Our new menu is out"), post("Weekend running routes we love")], 24, { channel: "x", metric: "views" });

changes.forEach(({ numbers, named, movers, unknown }, i) => {
  const views = numbers.find(({ metric }) => metric === "views")?.range;
  console.log(i, views, `${named.toFixed(1)} people we know`, movers.slice(0, 3).map(({ accounts, chance, why }) => [accountOf(accounts[0]!).handle, chance, why]), unknown);
});
console.log(best?.candidate ?? "no clear winner");
```

`market.batch.json` is a made-up market: `npx dodona market > market.batch.json`.

## Bringing your data over

Any record of people seeing something and moving will do. What was shown is a post; what they did is an act.

| | One post is | `channel` / `handle` | `kind` | `metric` | `traits` |
|---|---|---|---|---|---|
| Social media | a post | `x` / handle | `like`, `repost` | `views`, `likes` | `topic` |
| Newsletter | an issue sent | `email` / subscriber number | `open`, `click` | `opens` | `topic`, `price` |
| Online shop | a campaign, a banner | `shop` / customer number | `click`, `purchase` | `visits` | `surface`, `discount` |
| Crowdfunding | a project | `fund` / backer number | `back` | `backers` | `goal`, `category` |
| Flyers | one round of handing out | `flyer` / coupon number | `visit` | `coupons` | `surface`, `copies`, `cost`, `city` |

What often goes wrong:

- **Write numbers as numbers.** `49` and `"49"` are different things. Everything read from a CSV is text, so convert it.
- **Always spell a name the same way.** One `topik` among the `topic`s is a new variable, and nothing will tell you.
- **Read numbers more than once.** Once at the age you will ask about (`hours`), and a few times before and after.
  That is how it learns how long a number grows and when it stops. If you only ever read at one age, the range for
  any other age is very wide.
- **Subscribing, leaving and following are done to an account**, not to a post. Write your account as the `target`.
- **Buying and signing up have a product as the `target`.** Write the post they came by way of in `via`, or it cannot
  be foretold as a number of that post.
- `source` and `method` are for people to read later. They are not used in any calculation.

## Asking

In `compare(world, candidates, hours, goal)`, each of the `candidates` is a list of things to do. If there are several,
they are played out in order.

| Field | Value |
|---|---|
| `account` | `accountId({ channel, handle })`: an account that is in the data, or was given to `gather` as `own` |
| `at` | When it will be done, in milliseconds |
| `text`, `format`, `traits` | The same words as for a collected post. `text` is `null` if there are none |
| `replyTo`, `quoteOf` | `postId({ channel, handle }, number)` or `null`. A post that is not in the data is taken as one never seen |
| `hours` | How many hours after the last thing done the numbers are for |
| `goal` | What the best one should have most of |

If questions reach you as JSON, `parseQuestion` turns a [file of drafts](../examples/drafts.json) into this.

The `own` in `gather(batches, own)` are the accounts you post from. Without them, purchases and sign-ups are not
foretold, and nobody can say who is waiting for an answer.

`knowable(raw)` takes everything that was seen. Give it a time, `knowable(raw, t)`, and the world is built from what had been seen by
then. How far was looked is told by the data itself: days nobody looked are not taken for days nothing happened.

## Reading the answer

| In `changes[i]` | Meaning |
|---|---|
| `numbers[].range` | The number after `hours`: the middle (`middle`) and the 80% range (`low`, `high`) |
| `named` | How many of the people known by name will come. **It counts them whenever they come**, whatever `hours` is |
| `movers[]` | For each person known: the chance they come (`chance`), why (`why`), what they will do (`does`), and how much of each number stands behind them and the unknown people like them (`stands`) |
| `does` | How many of those known will do each kind of thing |
| `passed`, `carriers` | How many come along with others, and who brings them |
| `unknown` | What cannot be told yet. It is not zero; it is not known |

- If `best.candidate` is `null`, no one can say that either is better. `best.chances` holds each one's chance of being best.
- `why` is the one thing that sets this person apart most. It may be that they have more of it, or less. What the names
  mean is in the [design](design.md#who-moves).
- `accountOf(accounts[0])` gives the channel and handle an id stands for.
- Whether to believe any of it, `score(raw)` tells first: `world` must be better than `guess`.

## Looking at the world

`find` gives people or posts by whatever is known of them, in the order asked for. It chooses nothing by itself: what matters is
for whoever looks to judge.

```ts
const { total, found } = find(world.facts, {
  of: "people",
  where: [{ name: "cameFor", is: "has", value: "menu" }, { name: "met", is: "=", value: false }],
  sort: { by: "did.like", down: true },
});
```

These are people who moved for posts about a menu and never had anything to do with you. Everything in an answer can be a condition,
under its name (`told.followers`, `traits.topic`, `numbers.views`), and so can what is not known: `{ "name": "text", "is": "known", "value": false }`.
With `near` and the map (`mapOf(world.facts)`) as the third argument, everyone is also told by how far they lie from an account.

## Running it as a service

The engine keeps nothing. There are two things to keep.

- **The files as they came.** Everything else can be made from them again.
- **The world and what was learned.** They only save time and may be thrown away whenever you like.

Each time a file arrives:

```ts
const facts = build(knowable(gather(batches, own)));
const stage = stageOf(facts);
const lore = await saved(stage);
const world = lore ? recall(facts, unpackLore(lore)) : estimate(facts);
if (!lore) await save(stage, packLore(loreOf(world)));
```

`estimate` learns from scratch how people and numbers go. `recall` reads the new data by what was learned before. Once
there is enough more to learn from, `stageOf` says something else, and only then is it learned anew.

| | Size | What it is |
|---|---|---|
| `packLore(loreOf(world))` | tens of KB | What was learned. Used again on new data |
| `pack(world)` | a few MB | A finished world. Opens at once when you only want to ask |

- **Do what takes long in another thread.** With 1,200 posts and 300 people, learning for the first time takes about 15
  seconds, each new file after that about one, and a question less than 0.1. While a new world is being made, answer
  from the last one.
- **When you change the engine's version**, throw away the worlds and what was learned. They can only be read by the
  version that made them.
- **Score piece by piece.** For each test that `testsOf(facts)` gives, call `mark(the world of that time, facts, test)`, and
  add them up with `summedUp`. The world of that time is built from `build(knowable(raw, test.cut))`. While `test.state` is
  the same, the answer from before still holds.
- `days` in `learned` can be `Infinity`: it never fades. In JSON that becomes `null`.

## License

Dodona is under the [AGPL-3.0](../LICENSE). Even if you do not change it, a service that forms one program with it is
generally held to fall under the same license, and its source must then be offered to those who use it over a network. If
you do not mean to publish your source, get legal advice first.
