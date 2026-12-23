#!/usr/bin/env node
// The engine on one machine: data files and drafts in, what would happen out.
import { readFile } from "node:fs/promises";
import { parseBatch } from "./batch.ts";
import { build } from "./facts.ts";
import { find, type Question } from "./find.ts";
import { accountId, gather, postId, refOf } from "./gather.ts";
import { mapOf } from "./map.ts";
import { market, marketFile } from "./market.ts";
import { hoursFrom, newsSince, openings, waiting } from "./openings.ts";
import { cameOf, lesson, unseen } from "./proof.ts";
import { parseQuestion } from "./question.ts";
import { knowable, type Raw } from "./raw.ts";
import { score } from "./score.ts";
import { compare, estimate, type Change } from "./world.ts";

async function opened<T>(path: string, parse: (file: string) => T): Promise<T> {
  try {
    return parse(await readFile(path, "utf8"));
  } catch (error) {
    throw new Error(`${path}: ${(error as Error).message}`);
  }
}
const read = (paths: string[]) => Promise.all(paths.map((path) => opened(path, parseBatch)));
const factsOf = (raw: Raw) => build(knowable(raw));
function ownOf(given: string) {
  const [channel, handle] = given.split(/\/(.*)/s);
  if (!channel || !handle) throw new Error(`not <channel/handle>: ${given}`);
  return { channel, handle };
}

async function ask(path: string, data: string[]) {
  const { goal, hours, names, candidates, own } = await opened(path, parseQuestion);
  const raw = gather(await read(data), own);
  const posts = new Set(raw.posts.map(({ id }) => id));
  candidates.forEach((actions, i) => {
    for (const { replyTo, quoteOf } of actions) for (const post of [replyTo, quoteOf]) if (post && !posts.has(post)) throw new Error(`${names[i]}: answers or quotes a post that is not in the data: ${post}`);
  });
  const people = new Map(raw.accounts.map(({ id, channel, handle }) => [id, { channel, handle }]));
  const nameOf = (candidate: number | null | undefined) => (candidate == null ? null : names[candidate]!);
  return { goal, hours, names, raw, posts, candidates, who: (accounts: string[]) => people.get(accounts[0]!)!, nameOf };
}
const numbersOf = ({ numbers }: Change) => numbers.map(({ channel, metric, range }) => ({ channel, metric, ...range }));

const commands: Record<string, { takes: string; least: number; does: string; run: (...given: string[]) => Promise<unknown> }> = {
  compare: {
    takes: "<drafts.json> <data.json...>", least: 2, does: "what each draft would do, and which does most",
    async run(asked, ...data) {
      const { goal, hours, names, raw, candidates, who, nameOf } = await ask(asked!, data);
      const { changes, best } = compare(estimate(factsOf(raw)), candidates, hours, goal);
      return {
        goal, hours, best: nameOf(best?.candidate),
        drafts: changes.map((change, i) => ({
          name: names[i],
          chanceBest: best?.chances[i] ?? null,
          numbers: numbersOf(change),
          expected: change.named,
          does: change.does,
          people: change.movers.map(({ accounts, chance, why, does }) => ({ ...who(accounts), chance, why, does })),
          unknown: change.unknown,
        })),
      };
    },
  },
  proof: {
    takes: "<drafts.json> <channel/handle/ref> <data.json...>", least: 3, does: "who came of a post, and how it changed the answer",
    async run(asked, published, ...data) {
      const { goal, hours, names, raw, posts, candidates, who, nameOf } = await ask(asked!, data);
      const [, channel, handle, ref] = /^([^/]+)\/(.+)\/([^/]+)$/s.exec(published!) ?? [];
      const post = channel && handle && ref ? postId({ channel, handle }, ref) : "";
      if (!posts.has(post)) throw new Error(`not in the data: ${published}`);
      const world = estimate(factsOf(raw));
      const without = estimate(unseen(raw, new Set([post]), world));
      const { before, after, people } = lesson(without, world, candidates, hours, goal);
      return {
        came: cameOf(world.facts, [post]).map(({ accounts, at, ...rest }) => ({ ...who(accounts), at: at && new Date(at).toISOString(), ...rest })),
        best: { before: nameOf(before.best?.candidate), after: nameOf(after.best?.candidate) },
        drafts: names.map((name, i) => ({
          name, before: numbersOf(before.changes[i]!), after: numbersOf(after.changes[i]!),
          people: people[i]!.map(({ accounts, before, after }) => ({ ...who(accounts), before, after })),
        })),
      };
    },
  },
  score: {
    takes: "<channel/handle> <data.json...>", least: 2, does: "how right it is on this data, next to a simple guess",
    run: async (own, ...paths) => score(gather(await read(paths), [ownOf(own!)])),
  },
  find: {
    takes: "<question.json> <data.json...>", least: 2, does: "people or posts by whatever is known of them",
    async run(asked, ...paths) {
      const facts = factsOf(gather(await read(paths)));
      const question = await opened(asked!, (file) => JSON.parse(file) as Question);
      return find(facts, question, question.near === undefined ? undefined : mapOf(facts));
    },
  },
  openings: {
    takes: "<channel/handle> <hours> <data.json...>", least: 3, does: "what changed in the last hours, who is waiting, where and when to act",
    async run(own, back, ...paths) {
      const account = ownOf(own!);
      const hours = Number(back);
      if (!(hours > 0)) throw new Error(`not a number of hours: ${back}`);
      const raw = gather(await read(paths), [account]);
      const world = estimate(factsOf(raw));
      const { facts } = world;
      const [now, since] = [facts.at, facts.at - hours * 3_600_000];
      const who = (ids: string[]) => { const { channel, handle } = facts.accounts.find(({ id }) => id === ids[0])!; return { channel, handle }; };
      const shown = (id: string) => { const post = facts.posts.find((each) => each.id === id)!; return { ...who([facts.accounts[post.account]!.id]), ref: refOf(id), text: post.text }; };
      const news = newsSince(estimate(build(knowable(raw, since))), facts);
      const others = facts.posts.filter(({ postedAt, person, channel }) => (postedAt ?? 0) > since && channel === account.channel && person !== facts.accounts.find(({ id }) => id === accountId(account))!.person);
      const plain = ({ post, at, people, ...rest }: ReturnType<typeof openings>[number]) =>
        ({ ...(post ? { answers: shown(post) } : {}), at: new Date(at).toISOString(), ...rest, people: people.map(({ accounts, chance, why }) => ({ ...who(accounts), chance, why })) });
      const most = (list: ReturnType<typeof openings>) => list.toSorted((a, b) => b.named - a.named).map(plain);
      return {
        news: {
          posts: news.posts.map(({ post, ...rest }) => ({ ...shown(post), ...rest })), people: news.people.map(({ accounts, ...rest }) => ({ ...who(accounts), ...rest })),
          met: news.met.map(({ accounts, at }) => ({ ...who(accounts), at: new Date(at).toISOString() })),
        },
        waiting: waiting(facts).map(shown),
        // Until answers were seen moving anyone, one place cannot be told from another.
        places: world.people?.answers ? most(openings(world, accountId(account), others.map(({ id }) => ({ at: now, post: id })), 24, 5)) : null,
        hours: most(openings(world, accountId(account), hoursFrom(now), 24, 5)),
      };
    },
  },
  market: { takes: "", least: 0, does: "writes a made-up market to try all this on", run: async () => marketFile(market()) },
};

const [name, ...given] = process.argv.slice(2);
const command = commands[name ?? ""];
if (!command || given.length < command.least) {
  console.error("dodona <command>");
  for (const [each, { takes, does }] of Object.entries(commands)) console.error(`  ${`${each} ${takes}`.padEnd(58)}${does}`);
  process.exit(2);
}
try {
  const answer = await command.run(...given);
  // Three figures say all there is to say about an estimate.
  const short = (_: string, value: unknown) => (typeof value === "number" && !Number.isInteger(value) ? Number(value.toPrecision(3)) : value);
  console.log(name === "market" ? JSON.stringify(answer) : JSON.stringify(answer, short, 2));
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
