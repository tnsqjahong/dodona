# How it works

Dodona works out, from raw data, a world made of the company, its customers and every single person in the market. An action is
run in that world first, to see who would move and why. "The company" in this document is whoever uses the engine.

- **People, not averages.** Every person seen is kept as one person, and numbers are foretold from who would come.
- **Anyone's action can be asked about**, not only the company's.
- **Facts and guesses are kept apart.** Nothing collected is ever changed by what is estimated.

## Flow

```
raw files → gather → knowable → build → estimate → compare
   ↑        collect    by then    facts    world      run the drafts
   │                                                  ↓
   └──────────── observed ←── done for real ←── a person decides
                   ↓
        cameOf: who came · lesson: what the world learned
```

```ts
gather(batches, own): Raw           // files of the format as one; their order does not matter
knowable(raw, t)                    // what had been observed by t, or all of it; and when anyone last looked
build(raw): Facts                   // the company, people, ties; only what happened
estimate(facts, { formulas, more }): World  // facts + estimates; formulas and variables can be added
loreOf(world), packLore, unpackLore // only what was learned; little, however much data there is
recall(facts, lore): World          // all that is known by now, read by what was learned before
stageOf(facts)                      // a word that changes when it is time to learn anew
pack(world), unpack(bytes)          // keep a finished world and open it again
compare(world, candidates, hours, goal)  // for each candidate, who moves and how large the numbers get; actions are told in the same words as posts
score(raw)                          // scored on unseen posts; piece by piece with testsOf, mark, summedUp
find(facts, question)               // people or posts by whatever is known of them, in the order asked for
newsSince(before, facts)            // posts and people that went far beyond what the world of then expected
waiting(facts)                      // those who spoke to the company and got no answer
openings(world, account, where, hours, most, best)  // where and when acting would move many
mapOf(facts, before)                // the people as a map; given an earlier map, it goes on from there
learned(world.people)               // the values the world has learned
cameOf(facts, posts)                // everyone who came to those posts, one by one
lesson(without, world, candidates, hours, goal)  // what a result taught the world
record(kept)                        // how right the forecasts have been so far
```

What counts as known at a time goes by **when it was observed**, not when it was received.

## Calculation

Every value is the one that best foretells what happened from the data just before it: what matters how much, how much must be
seen of someone before they count as themselves, how fast the past fades. For each post only values seen before it went up are used.

Three questions are asked of the same variables and the same formulas: who comes, what they do when they come, and how large the
numbers get.

- **Little seen means a wide range.** Many explanations that fit what was seen are carried along, and each says something else.
- **Rare and faint things count a little**, and more as they repeat.
- **A hundred reactions to one post are not a hundred proofs.** How far cases of one post or one person move together is
  measured, and they count that much less.
- **The past fades** (`halfLife`) as far as there is evidence that it does; with none, it stays.
- **Learning anew** happens once some kind of data has grown by a tenth or a kind never seen before turns up (`stageOf`). In
  between, new data is read by what was learned last (`recall`).

How finely it computes stands in `fine.ts`. Ranges are 80% ranges (`SURE`).

### What becomes a variable

What every post has, and then **everything there is in the data** (`features.ts`). Start putting in a new kind of data, and the
next world has one more variable.

| Data | Variables |
|---|---|
| What every post has | Length (`length`), hour and weekday (`day`, `week`), what changes as time goes on (`drift`), how long it had been quiet (`gap`), how like the author's last post it is (`again`), how much others said the like lately (`air`), whether it is an answer or a quote (`answer`, `quote`), the size and age of the original (`original …`, `waited`) |
| A post's format and `traits` | Whether the post is so, and whether this person likes such posts (`likes …`) |
| An account's numbers and words | Whether the author is so (`author …`), whether the viewer is so (`person …`), whether they are the same |
| A name shared by post and account | Whether the post and the person are the same in it |
| What people do to people (follow, mention) | Whether the viewer did it to the author (`bond: …`), whether the author did it to them (`bond back: …`), and how lately |
| What is done with products (sign up, buy) | Whether they did it before (`did: …`) |
| The world outside | How it was then, and how much it had changed against an hour to months before (`world …`) |

**An action is told in the same words as a post.** Whatever can be written of a collected post can be written of a draft.
Answers and quotes are `replyTo` and `quoteOf`; where it stands, who gets to see it and what it costs are `traits`. A flyer
is `{ "surface": "station", "copies": 3000, "cost": 200000 }`. For who gets to see it, use the same name for the post and
the account: the data tells whether people whose `city` is the post's `city` come more. For a number, that there is one is
a variable as well (`post cost: any`). A variable that was the same for every post has nothing to say and is left out.

Beyond 128 kinds of a word, the rare ones share places. For a variable that is not in the data, work it out yourself and give it
to `estimate(facts, { more })`.

### Which formula is used

The answer is a mix of several (`formulas.ts`). Each learns from the earlier data and is asked about the latest, which it has not
seen, and it gets as much say as it was right.

| Formula | How it sees the world |
|---|---|
| `sum` | Each variable has a weight, and all are added up |
| `pairs` | Two together do more, or less. Looks at every pair and uses those with most evidence first |
| `trees` | Splits by one question after another. Takes any shape, and data decides how many questions |

A new formula needs only `fit` (learn) and `read`, and is given as `estimate(facts, { formulas })`. How far off each was and
how much say it has is in `says` of `learned`.

### Who moves

For each person their traces are read and the chance that they come to this post is worked out. Coming means doing anything
at all. These traces are read from any data, and the variables above are added to them.

| Trace | Meaning |
|---|---|
| `often` | How often they usually come |
| `tie` | How often they came to this author's posts |
| `answered` | Whether this author ever came to theirs |
| `liking` | How close the post is to those they came to |
| `hour`, `weekday` | Whether they are around at that hour, on that day |
| `lately` | Whether they are active these days |
| `there` | For an answer or a quote, whether they are at the original already |
| `drawn` | How many people usually come to this author's posts |

How to read the traces is learned as well (`shape`).

| | Meaning |
|---|---|
| `pace`, `tie`, `taste`, `rhythm`, `looks`, `drawn`, `kind` | How many times must they be seen to count as themselves and not as anyone |
| `habit`, `liking` | After how many days the past weighs half. Habits and tastes age separately |
| `reach` | How much more they are drawn to those they often go to |

- If a candidate has several actions they are run in order. The next one meets the people the last one changed.

### What they do when they come

Coming and liking are not the same. Whether someone who comes will like it, answer, pass it on, get angry or buy is learned
**for each kind apart** (`doing.ts`). Kinds go by the names in the data. It is learned from what that person usually does,
what people do at this author's posts and at words like these, and from everything known of the person and the post.
What was done by way of a post, such as a purchase, counts as done at that post.

If a kind was never seen at an account's posts, it may be that it cannot be seen there rather than that nobody did it, so
nothing is learned about it from that account.

- `does`: how many will do each kind of thing, and how likely each person is to

### Who brings whom

People come by themselves, or because someone they know was there first. The two are told apart by posts where it was seen
who came first, and the power to bring others (`brings`) is learned. **It differs by what was done**: those who passed it on
and those who liked it are learned apart, and so are ties such as following. When one person moves, it is played out many
times: those who follow them, those who follow those, and so on.

- `passed`: how many of those who come do so along with others
- `carriers`: how many more come if this person does

People who are close also have like tastes, so watching alone cannot fully tell following from being alike. It is a tendency,
not proof of a cause.

### How large the numbers get

Numbers are made by people. Most are not known by name, and those who are stand for them: an unknown person who is like a
known one is taken to move like them.

```
log(1 + value) = account + who came + circumstances + words + age + post + noise
```

- **Age**: numbers grow fast at first and slowly later. Where they bend differs from number to number. It is learned from
  the same post read several times, and bends only as far as there is evidence that it does (`bendsOf`). For an age nobody
  ever read at, the range is wide.
- **Who came** is how many more of the known come than usual, and **which** of them. Behind some people there are many like
  them, behind others few. How many is learned from data for every way in which people differ.
- **Account** is how many unknown people there are for each known one there.
- `stands`: the number shared out among people. How much of it comes from this person and the unknown ones like them. Added
  up, it is the number.
- **Circumstances** are all the variables about the post, the same list as when asking who comes.
- **Sign-ups and purchases are foretold as numbers too**, learned from those of the company's posts by way of which they were
  seen to come.
- **What the company does for the first time is known from others who did it.** Even where everyone posts only once, as in
  crowdfunding, it learns from everybody's posts. What is the account's and what is the post's can be told apart once some
  accounts posted twice or more; if none did, the two are taken as one.
- How far each term can spread is not settled on one value. It walks through the likely explanations (Metropolis), stays
  with each as long as it is likely, and all those it brings back answer together.
- What this sum misses is asked of the other formulas, and they are heard only as far as there is evidence.
- Collected posts and drafts are turned into numbers by **the same function**. It uses groups of letters, not words, so any
  language will do.

### Which one is better

What the candidates can expect is drawn together and compared. One is called the best only if its chance of being best is
over 80%. Otherwise there is no clear winner.

### Proof

For each post that was really made, everyone who came is named, one by one.

- Who of those expected came, and who did not
- Whether they are new to the world, and whether they met the company for the first time
- What they did with the product after. What they did **by way of that post** and what they did **after** reacting are kept
  apart. That it came after does not make the post its cause

### Learning

A result comes in as raw data like anything else. What it taught is shown by running the same drafts in two worlds: one that has
not seen the result (`unseen`) and one that has.

- How much the expected numbers changed
- Who moves more than before, or less; who became known only through the result
- Whether another draft is the best now

One great hit is not simply believed. How far to believe it comes from how much that account and its posts usually vary.

### Openings

What can be asked without a draft.

- **The unexpected** (`newsSince`): the world of some days ago is asked about what came after, and only posts and people far
  from what it expected are kept. Ask often enough and something will stand out by chance, so of those kept no more than
  one in five should be chance.
- **Those who wait** (`waiting`): answers and quotes to the company that it never reacted to.
- **Where and when to act** (`openings`): one post with its words left open is run at every hour ahead, or as an answer to
  each post of others.

### The map

People who move for the same posts, the same people and the same words are placed close together (`mapOf`). What everyone
comes for counts for less, and what only a few come for counts for more. Each place carries the words people there come for
more than others do. A place means only how close people are to each other.

### Not knowing

What cannot be known is not filled in with zero or something near; its name is left in `unknown`. What that is depends on the
data. If it was never seen who came first, passing on is not known; if no sign-up was ever seen coming by way of a post,
becoming a customer is not. This is data from watching, so it does not prove causes.

## Personal data

- The format has no place for names, email addresses, phone numbers or amounts paid. Customers are written only by the
  company's own number for them.
- Accounts are taken as one person only if that person said so (`same_as`). They are never matched by guess.
- The engine only reads the files it is given; it keeps and sends nothing. Who may see what and when it is deleted is up to
  whoever uses the engine.
