# Raw format

Everything that goes into Dodona is a JSON file of this one shape. What a collector saw of the
market and what a company knows of its own customers come in the same format, by the same way.

```json
{
  "source": "x_search",
  "method": "keyword search, hourly",
  "posts": [
    {
      "key": "p1", "ref": "1871", "author": { "channel": "x", "handle": "acme" },
      "observed_at": "2026-12-20T10:00:00Z",
      "content": {
        "posted_at": "2026-12-20T09:00:00Z", "text": "Our new menu is out", "format": "text",
        "reply_to": null, "quote_of": null
      }
    },
    {
      "key": "p2", "ref": "1902", "author": { "channel": "x", "handle": "mina" },
      "observed_at": "2026-12-20T10:00:00Z",
      "content": {
        "posted_at": "2026-12-20T09:20:00Z", "text": "When can I try it?", "format": "text",
        "reply_to": "p1", "quote_of": null
      }
    },
    {
      "key": "p3", "ref": "1650", "author": { "channel": "x", "handle": "joon" },
      "observed_at": "2026-12-20T10:00:00Z",
      "content": null
    }
  ],
  "interactions": [
    {
      "actor": { "channel": "x", "handle": "joon" }, "kind": "like",
      "target": { "post": "p1" }, "via": null,
      "at": null, "observed_at": "2026-12-20T10:00:00Z"
    },
    {
      "actor": { "channel": "x", "handle": "mina" }, "kind": "same_as",
      "target": { "account": { "channel": "threads", "handle": "mina.kr" } }, "via": null,
      "at": null, "observed_at": "2026-12-20T10:00:00Z"
    },
    {
      "actor": { "channel": "acme-app", "handle": "u_102" }, "kind": "purchase",
      "target": { "product": "menu-1" }, "via": "p1",
      "at": "2026-12-20T09:40:00Z", "observed_at": "2026-12-20T09:40:00Z"
    }
  ],
  "observations": [
    {
      "target": { "post": "p1" }, "metric": "views", "value": 1200,
      "observed_at": "2026-12-20T10:00:00Z"
    },
    {
      "target": { "account": { "channel": "x", "handle": "acme" } }, "metric": "followers", "value": 830,
      "observed_at": "2026-12-20T10:00:00Z"
    }
  ]
}
```

## Rules

- **Write only what was seen.** No guesses, no summaries, no labels. A number shown rounded, such
  as `1.2K`, is not the exact value, so leave it out.
- **Write every field.** What is not there or could not be seen is `null`. Only `traits` may be left out.
- **Zero means zero was seen.** If a number was not seen, leave the row out. Numbers of a post are never
  negative.
- **Anything that was seen can be written.** What has no field of its own goes where
  [Anything at all](#anything-at-all) says.
- `observed_at` is when the collector really looked.
- Times are ISO 8601 with a time zone.
- Write a handle in the one way the channel treats as the same account. Dodona compares it as written.
- Do not write the same post, the same act, or the same number at the same moment twice in one file.

## Posts

A post is told apart **by its author and its number** alone. Nothing is taken for the same post because the
time or the words are alike.

| Field | Meaning |
|---|---|
| `key` | The name of the post within this file. It means nothing outside of it |
| `ref` | The post's number on the channel. For something done offline, a number the company gives it |
| `content` | What it says, if it was read. `null` if only its number is known |
| `text` | The words exactly as they stand. `""` for a picture without any |
| `format` | text, image, video and so on, as seen |
| `traits` | Whatever else is known of the post. See [Anything at all](#anything-at-all) |
| `reply_to`, `quote_of` | The `key` of the original post, which must be in this file too |

- Answers and quotes are posts. Do not write them under `interactions`.
- If the original could not be read, write its `content` as `null`. Once it is read it is filled in, and worlds
  of an earlier time still do not know it.
- When a post is seen again, write it again under the same number with its new numbers. Its content stays as it
  was first read.

## Acts and numbers

| Field | Meaning |
|---|---|
| `kind` | What was done: like, repost, angry, follow, mention, by the channel's own name for it. The company names what is done with its products. Each kind is learned apart, so call different things by different names and the same thing always by the same one |
| `same_as` | One of the kinds: someone said that another account is theirs too. Never write it as a guess |
| `target` | A post, an account or a product. Following and mentioning are done to an account and are read as ties. A product goes by the company's name for it |
| `via` | The post where it happened, or by way of which they came |
| `at` | When it was done |
| `metric` | views, likes and so on, by the channel's name. Read the same post again at several ages, and it is learned how long a number grows and when it stops |

- The same thing done by the same person to the same target at the same time is one thing.
- A customer is written with the company's service as the channel and the company's own number for them as the
  handle. There is no place for a name, an email address or an amount paid.

## Anything at all

Names are yours to choose. A value is a number or a word. Each becomes a variable, and the data decides whether
it matters ([how it works](design.md#what-becomes-a-variable)).

| About | Where | For example |
|---|---|---|
| A post | `content.traits` | `{ "topic": "launch", "price": 4500, "seconds": 32 }` |
| An account | `observations` with an account as `target` | `followers` 830, `country` "kr", `plan` "pro" |
| The world outside | `observations` with `{ "world": true }` as `target` | `weather` "rain", `btc_usd` 98200 |

- In a post's `traits` write **only what was settled before anyone saw it**. What comes later, such as views, goes
  into `observations`.
- Accounts and the world outside change, so write them again each time they are seen. **For each post only values
  seen before it went up are used**, so that followers won by a post are not taken for the reason it did well. Look
  at an account you have never seen as early as you can, and often after that.
- If a post's `traits` and an account share a name, whether the two are the same becomes a variable too: the
  `country` of a post and the `country` of an account, for one.
- Where a post stood goes under `surface`, and what was paid for it under `cost`. Leave `cost` out if nothing was
  paid. Drafts are asked about with the same names.
- Use the same name and the same unit for the same thing, always. Write numbers as numbers: `49` and `"49"` are not
  the same.

## Putting it in

Any number of files, in any order, gives the same result. The same file twice is the same as once. If a file does
not fit the format, it stops and says where.

```bash
node dist/cli.js score x/acme day-one.batch.json day-two.batch.json
```
