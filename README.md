# Dodona

**Build a world of individual people from data, and try what you are about to do in it first.**

Dodona was an ancient Greek oracle. People came there before they did something, to ask whether they would be better
off for it, and the answer was read, it is said, from the rustling of an oak's countless leaves.

Dodona does the same. It builds people one by one from what was collected, and when you put in what you mean to do, it
shows who would move and why. Judging is up to people.

## What it does

1. **It builds a world.** From posts, answers, reactions, ties and numbers it works out, for each person, whom they are
   close to, what moves them, when they are around, and what they do when they come.
2. **It tries things first.** Put in drafts, and it says who would come and why, what they would do (like it, get angry,
   buy), how large the numbers get and from whom, and which draft is better. If it cannot tell them apart it names no
   winner, and what it cannot know it says it does not know.
3. **It proves.** Once something was really done, it shows person by person who came, who came for the first time, and
   what they did after.
4. **It learns.** Every value is set anew as data comes in. Something faint is not thrown away but faintly believed, and
   believed more as it repeats. Each formula has as much say as it has been right. The same drafts are run again on the
   world before and after a result, to show what that result changed.
5. **It scores itself.** It foretells posts it has not seen, and measures whether that beats a simple guess and gets
   better as data grows.

It is an engine that reads files and computes. It needs no account, no key, no database and no internet, and keeps
nothing. What can be tried is a post, an answer, a quote, or anything that can be written as names and values, such as an
ad or a flyer. It only knows if others doing the same are in the data. It does not write posts for you.

## Try it

You need Node 22.18 or later and pnpm.

```bash
git clone https://github.com/tnsqjahong/dodona && cd dodona && pnpm install
```

Make a made-up market to try the commands on, and run two drafts in it.

```bash
node dist/cli.js market > market.batch.json
```

```bash
node dist/cli.js compare examples/drafts.json market.batch.json
```

```jsonc
{
  "best": "New menu",
  "drafts": [
    {
      "name": "New menu",
      "numbers": [{ "channel": "x", "metric": "views", "low": 709, "middle": 1190, "high": 2010 }, ...],
      "expected": 23.2,
      "does": { "like": 23.2 },
      "people": [{ "channel": "x", "handle": "person-298", "chance": 0.684, "why": "often", "does": { "like": 0.684 } }, ...],
      "unknown": ["becoming a customer", "passing on"]
    },
    ...
  ]
}
```

`expected` is how many of the people known by name would come, `does` is what they would do (in this market there are only
likes), and `low` to `high` is the 80% range. Your own data goes in as files in the [raw format](docs/raw-format.md).

| Command | What it does |
|---|---|
| `compare <drafts> <data...>` | For each draft, who moves and how large the numbers get |
| `openings <channel/handle> <hours> <data...>` | What was unexpected in the last hours, who is waiting, where and when to act |
| `proof <drafts> <channel/handle/number> <data...>` | Who came to that post, and how it changed the answer |
| `score <channel/handle> <data...>` | How right it is on this data |
| `watch <channel/handle> <data...>` | Whom to look at next, nearest to this account first |
| `market` | Make a made-up market |

## Use it in your own service

```bash
npm install github:tnsqjahong/dodona
```

[Build your own service](docs/service.md) has code that runs from start to finish, a table for bringing over data such as
a newsletter's or a shop's, how to read the answers, and how to keep things and learn again. A small server that takes
data, answers questions about drafts and scores itself is in [`examples/service.ts`](examples/service.ts).

To hand it to an AI, say:

> Read docs/service.md and docs/raw-format.md at github.com/tnsqjahong/dodona, and starting from `examples/service.ts`,
> build a service that runs on my data. My data is …

## Put anything in

The weather, a price, a country, the topic of a post: whatever has no field of its own can be written as a name and a value
in the [raw format](docs/raw-format.md#anything-at-all). Everything written becomes a variable, and the data decides whether
it matters. You can also add variables and formulas of your own.

```ts
estimate(facts, { formulas: [...FORMULAS, mine], more: (facts) => [myFeature] });
```

## Before you believe it

Run `score` on your own data first. It foretells posts it has not seen and holds that against simple guesses. Until it beats
them, better not to decide by what it foretells.

## Documents

- [Build your own service](docs/service.md): bringing data over, asking, reading, running
- [Design](docs/design.md): the philosophy, the calculation, and the rules checked with every change
- [Raw format](docs/raw-format.md): the shape of what goes in

## Personal data

There is no collected data in this repository, and no collector. If you collect, follow each channel's terms and the
privacy laws that apply.

## License

[AGPL-3.0](LICENSE). If you run it as a service, you must offer the source to its users ([more](docs/service.md#license)).
