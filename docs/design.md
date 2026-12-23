# Design

**Work out, from raw data, a world made of the company, its customers and every single person in the market; run an
action in that world first; see who moves and why; then decide.**

Every decision about the structure follows from this sentence. What does not serve it is not built. "The company" in
this document is whoever uses the engine to try out what they are about to do.

## Philosophy

**The point is judgment.** Suggestions are easy to come by. But without knowing what would happen if one were followed,
nobody can say whether it is good or bad. What Dodona gives is neither a suggestion nor a shortlist, but a state in which
one can judge. Where to look and what matters differ from one who looks to the next, so it is theirs to say.

**What makes judgment possible is a world of individuals.** A market is not an average; it is people. "40 reactions" is no
ground for a judgment. One has to know which 40 would move, and why. Forty who already know the company and forty who never
met it are different results.

**It is a model of a decision.** Like [Palantir's ontology](https://www.palantir.com/docs/foundry/ontology/why-ontology), it
puts the decision at the center, not the data.

| | In Dodona |
|---|---|
| Data | People (customers and the market), posts, reactions, the ties between them |
| Logic | The model and `compare`. Can be replaced |
| Scenario | What comes of running an action in the world. The world itself stays as it was |
| Action | The chosen one is done for real. Its result comes back as raw data |

**The world comes first.** It is everyone in the market, and the company is one of them. What would happen if anyone at all
did something is asked in the same way. Any decision needs the world, so it is not narrowed to fit one decision. A new kind of
decision adds one more goal; it does not get a calculation of its own.

A draft is run in the same world whether a person or an AI wrote it. Writing is not what Dodona does.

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

- `compare` takes only a `World`. There is no place for raw data or real results, so the types keep the future from
  leaking in. The one boundary is `knowable`.
- What counts as known at a time goes by **when it was observed**, not when it was received.
- `build` states facts and `estimate` guesses, and they are kept apart. Facts stay as they are when the model changes.

## Calculation

**Nothing about how people move is set by hand.** What matters how much, how much must be seen before someone counts as
themselves, how fast the past fades: all of it is variable, and each value is **the one that best foretells what happened
from the data just before it**. As data grows everything is set again from the start, so it improves by itself. Whether it
really does is shown by `over` in `score`, each time there is twice as much data.

**Whatever is asked, the structure is one.** Who comes, what they do when they come and how large the numbers get differ
only in the question. All three look at the same things, ask the same formulas, and let the past fade in the same way.

- **There is one view of a post** (`sketch.ts`). Whether collected or a draft, it is drawn once as it was before anyone saw
  it, and everything looks at that. There is one list of variables too (`features.ts`). Which variable matters to which
  question is decided by data. Add a variable, and all three questions hear it.
- **The past fades in one way** (`halfLife`, `fading`). For each question it is found out after how many days there is half
  as much to learn. The recent past is cut into stretches, each is foretold from what came before it, and the pace that
  does best is taken. It fades only as far as there is evidence that it does; with none, it stays.

**What is known and what was learned are not the same.** Who did what changes with every look. How people and numbers go
is learned from all data together, and a little more hardly moves it. So what is known is always everything up to now
(`recall`), and what was learned is learned anew, all of it, once some kind of data has grown enough or a kind never seen
before turns up (`stageOf`). When a world of the past is asked, it uses only what had been learned by then.

Three things are still set by people.

- **How to put it** (`SURE`, 80%): how wide a range to state, and when to call something the best. It is used in telling,
  never in learning.
- **How finely to compute** (`fine.ts`). Finer takes longer and is only a little sharper.
- **How often to learn anew** (`anew` in `fine.ts`, when one kind of data has grown by 10%). If the world stays as it is the
  answers are the same; if it turns suddenly, it is read as before until the next time. This is traded against the time
  learning takes.

**Nothing is cut off arbitrarily.** Rare words, few cases and many variables are not thrown out by some number. Instead it is
worked out how far to believe them.

- **No yes-or-no cuts.** Whether something faint is chance takes more looking to tell. So it is not thrown away but faintly
  believed: more as it shows again, and less by itself if it does not. That goes for variables, formulas, the power to
  bring others along, and how fast habits fade.
- **No single explanation is picked.** Sometimes data cannot tell whether it was the words, the people who came, or the
  hour. Then it does not settle on one, but carries along the many explanations that account for what was seen about
  equally well. As more is seen, those that do not fit fall away.
- **Evidence is counted by post and by person.** A hundred reactions to one post are one piece of evidence about that post.
  How far cases of the same post or person move together is measured, and they are believed that much less.
- **Little seen means a wide range**, since the explanations each say something else.
- **Nothing seen later is used to learn about what came before.** For each post only values seen before it went up are used.

### What becomes a variable

First comes what every post has, and then **everything there is in the data** (`features.ts`). The code does not know what
the names mean. Start putting in a new kind of data, and the next world has one more variable.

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

A word is not thrown away for being rare. Beyond 128 kinds, the rare ones share places. The weight of a variable that does
not matter nears zero as more is seen. For a variable that is not in the data, work it out yourself and give it to
`estimate(facts, { more })`.

### Which formula is used

**No formula is fixed beforehand, and none is picked alone** (`formulas.ts`). Each learns from the earlier data and is asked
about the latest, which it has not seen. It gets as much say as it was right, and the answer is their mix. At first they
have about equal say; the more is seen, the louder those that are right. Who comes, what they do and how large the numbers
get are each asked of **all the same formulas**.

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

For each post that was really made, everyone who came is named, one by one. Even if the total is right, a judgment was wrong
if other people came.

- Who of those expected came, and who did not
- Whether they are new to the world, and whether they met the company for the first time
- What they did with the product after. What they did **by way of that post** and what they did **after** reacting are kept
  apart. That it came after does not make the post its cause

### Learning

There is no separate step for learning. A result comes in as raw data too, and the world is worked out from raw data again.
What was learned is shown by holding two worlds against each other: one that has not seen the result (`unseen`) and one that
has. What differs when the same drafts are run in both is all that the result taught.

- How much the expected numbers changed
- Who moves more than before, or less; who became known only through the result
- Whether another draft is the best now

One great hit is not simply believed. How far to believe it comes from how much that account and its posts usually vary.

### Openings

Even without a draft, the world speaks first.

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

## Rules checked with every change

1. The world is made of the company and people. Totals and groups are views worked out from it.
2. The world is worked out from raw data alone. There are no weights, labels or approvals set by hand.
3. Facts and estimates are not mixed.
4. No person is made up. Those not known by name are only a number.
5. A forecast reads only the world.
6. Raw data comes in by one way. A customer's purchase is raw data just as a stranger's answer is.
7. Not known is not known. It is not filled in with zero, nor with something near.
8. The engine does not know which company it is, what trade it is in, or where anything is kept.
9. No variable, and no way of learning, exists for one question alone.
10. Each fact is told in one place. Whoever needs it asks there, and does not work it out again.
