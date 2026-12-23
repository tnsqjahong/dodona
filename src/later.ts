// A world asked about posts it has not seen, out of facts that came later.
import { airOf } from "./air.ts";
import { saidBy, thereAt, type Facts, type Post } from "./facts.ts";
import type { Followers } from "./passing.ts";
import { isOn } from "./memory.ts";
import { crowdOf, followersAt, someAlone, someOn, whoReacts, type Likely } from "./people.ts";
import { originalOf, sketchOf, type Context } from "./sketch.ts";
import type { Guess } from "./solve.ts";
import { ageOf, growthOf, onward } from "./totals.ts";
import { modelOf, type World } from "./world.ts";

/** What the world held likely about one such post, next to what came. People and accounts are numbered as in the world asked. */
export type Asked = {
  account: number;
  /** Null where only its numbers were asked for, and for a post it had already seen: who came first is no longer to be foretold. */
  likely: Likely[] | null;
  /** Of the people it knew, those who came; and of those, who did each kind of thing. */
  reacted: Set<number>;
  did: Map<string, Set<number>>;
  /** On the log scale: `actual` against what was held likely. `growth` is what age adds. */
  numbers: { metric: string; at: number; age: number; guess: Guess; actual: number; growth: (age: number) => number }[];
};

/** Asked about a post it had seen, it goes on from the last it knew; null where nothing came since. `who`: whether it is asked who comes, or only what numbers the post gets. */
export function asker(world: World, all: Facts): (post: Post & { postedAt: number }, who?: boolean) => Asked | null {
  const { facts, people } = world;
  const accountHere = new Map(facts.accounts.map(({ id }, i) => [id, i]));
  const here = (account: number) => accountHere.get(all.accounts[account]!.id)!;
  const personHere = (person: number) => all.people[person]!.accounts.map((account) => facts.accounts[here(account)]!.person).find((known) => known >= 0) ?? -1;
  const there = new Map(all.accounts.map((_, i) => [here(i), i]));
  const [said, air] = [saidBy(all), airOf(all, world.lore.spans)];
  // The same variables and the same weights; only what was said since is new.
  const context: Context = {
    facts, features: world.features, said: new Map([...said].map(([account, list]) => [here(account), list])),
    air: (channel: string, account: number, at: number, words: Float64Array | null) => air(channel, there.get(account)!, at, words),
    // Whoever answers sees what stands there by then, also what came after the world last looked.
    there: (post, at) => new Set([...thereAt(post, at)].map(personHere)),
  };
  const postHere = new Map(facts.posts.map(({ id }, i) => [id, i]));
  const together = new Map<string, Followers>();
  const followers = (channel: string) => {
    if (!together.has(channel)) together.set(channel, followersAt(people!, channel, facts.at));
    return together.get(channel)!;
  };
  const some = new Map<string, ReturnType<typeof someOn>>();
  const someHere = (channel: string) => {
    if (!some.has(channel)) some.set(channel, someOn(people!, channel));
    return some.get(channel)!;
  };
  return (post, who = true) => {
    const { channel, postedAt: at, text, format, traits } = post;
    const account = here(post.account);
    const index = postHere.get(post.id);
    const known = index === undefined ? null : facts.posts[index]!;
    const crowd = people?.memory.channels.get(channel)?.people;
    const sketch = sketchOf(context, { account, at, text, format, traits, answers: post.replyTo !== null, quotes: post.quoteOf !== null, original: originalOf(all, post) });
    const unseen = people && crowd && !known;
    const likely = unseen && who ? whoReacts(people, sketch, followers(channel)) : null;
    const moved = likely ?? (unseen ? someAlone(people, sketch, someHere(channel)) : []);
    const asked = { sketch, crowd: moved.length ? crowdOf(people!, moved) : (index !== undefined && people?.crowds.get(index)) || null };
    const numbers = [...post.numbers].flatMap(([metric, readings]) => {
      const last = readings.at(-1)!;
      const model = modelOf(world, channel, metric, account);
      if (!model || (known && last.at <= facts.at)) return [];
      const age = ageOf(last.at, at);
      return [{ metric, at: last.at, age, guess: onward(model, asked, known?.numbers.get(metric) ?? [], age), actual: Math.log1p(last.value), growth: growthOf(model) }];
    });
    if (known && numbers.length === 0) return null;
    const came = [...post.reactors].map(([person, { kinds }]) => ({ person: personHere(person), kinds })).filter(({ person }) => people && isOn(people.memory, person, channel));
    const did = new Map([...new Set(came.flatMap(({ kinds }) => [...kinds.keys()]))].map((kind) => [kind, new Set(came.filter(({ kinds }) => kinds.has(kind)).map(({ person }) => person))]));
    return { account, likely, numbers, reacted: new Set(came.map(({ person }) => person)), did };
  };
}
