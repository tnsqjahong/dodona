#!/usr/bin/env node
// The engine on one machine: data files and drafts in, what would happen out.
import { readFile } from "node:fs/promises";
import { z } from "zod";
import { parseBatch, Traits as traitsShape, words } from "./batch.ts";
import { build } from "./facts.ts";
import { accountId, gather, postId } from "./gather.ts";
import { market, marketFile } from "./market.ts";
import { hoursFrom, newsSince, openings, waiting } from "./openings.ts";
import { cameOf, lesson, unseen } from "./proof.ts";
import { knowable, type Raw } from "./raw.ts";
import { score } from "./score.ts";
import { watch } from "./watch.ts";
import { compare, estimate, type Change } from "./world.ts";

const label = words.min(1);
const Account = z.strictObject({ channel: label, handle: label });
const Question = z.strictObject({
  goal: z.strictObject({ channel: label, metric: label }),
  hours: z.number().positive(),
  drafts: z.array(z.strictObject({
    name: label,
    actions: z.array(z.strictObject({
      account: Account, at: z.iso.datetime({ offset: true }), text: words.nullable(), format: label.nullable(), traits: traitsShape.optional(),
      replyTo: z.strictObject({ author: Account, ref: label }).nullable(), quoteOf: z.strictObject({ author: Account, ref: label }).nullable(),
    })).min(1),
  })).min(1),
});

const read = (paths: string[]) => Promise.all(paths.map(async (path) => {
  try {
    return parseBatch(await readFile(path, "utf8"));
  } catch (error) {
    throw new Error(`${path}: ${(error as Error).message}`);
  }
}));
/** Now is when the files last looked. */
const nowOf = (raw: Raw) => [...raw.posts, ...raw.interactions, ...raw.observations].reduce((last, { observedAt }) => Math.max(last, observedAt), 0);
const factsOf = (raw: Raw) => build(knowable(raw, nowOf(raw)));
function ownOf(given: string) {
  const [channel, handle] = given.split(/\/(.*)/s);
  if (!channel || !handle) throw new Error(`not <channel/handle>: ${given}`);
  return { channel, handle };
}

async function ask(path: string, data: string[]) {
  const question = Question.safeParse(JSON.parse(await readFile(path, "utf8")));
  if (!question.success) throw new Error(`${path}: ${z.prettifyError(question.error)}`);
  const { goal, hours, drafts } = question.data;
  const raw = gather(await read(data), drafts.flatMap(({ actions }) => actions.map(({ account }) => account)));
  const posts = new Set(raw.posts.map(({ id }) => id));
  const candidates = drafts.map(({ name, actions }) => actions.map(({ account, at, text, format, traits, replyTo, quoteOf }) => {
    const [answered, quoted] = [replyTo, quoteOf].map((post) => post && postId(post.author, post.ref)) as [string | null, string | null];
    for (const post of [answered, quoted]) if (post && !posts.has(post)) throw new Error(`${name}: answers or quotes a post that is not in the data`);
    return { account: accountId(account), at: Date.parse(at), text, format, traits, replyTo: answered, quoteOf: quoted };
  }));
  const people = new Map(raw.accounts.map(({ id, channel, handle }) => [id, { channel, handle }]));
  const nameOf = (candidate: number | null | undefined) => (candidate == null ? null : drafts[candidate]!.name);
  return { goal, hours, drafts, raw, posts, candidates, who: (accounts: string[]) => people.get(accounts[0]!)!, nameOf };
}
const numbersOf = ({ numbers }: Change) => numbers.map(({ channel, metric, range }) => ({ channel, metric, ...range }));

const commands: Record<string, { takes: string; least: number; does: string; run: (...given: string[]) => Promise<unknown> }> = {
  compare: {
    takes: "<drafts.json> <data.json...>", least: 2, does: "what each draft would do, and which does most",
    async run(asked, ...data) {
      const { goal, hours, drafts, raw, candidates, who, nameOf } = await ask(asked!, data);
      const { changes, best } = compare(estimate(factsOf(raw)), candidates, hours, goal);
      return {
        goal, hours, best: nameOf(best?.candidate),
        drafts: changes.map((change, i) => ({
          name: drafts[i]!.name,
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
      const { goal, hours, drafts, raw, posts, candidates, who, nameOf } = await ask(asked!, data);
      const [, channel, handle, ref] = /^([^/]+)\/(.+)\/([^/]+)$/s.exec(published!) ?? [];
      const post = channel && handle && ref ? postId({ channel, handle }, ref) : "";
      if (!posts.has(post)) throw new Error(`not in the data: ${published}`);
      const world = estimate(factsOf(raw));
      const without = estimate({ ...factsOf(unseen(raw, new Set([post]))), at: world.facts.at });
      const { before, after, people } = lesson(without, world, candidates, hours, goal);
      return {
        came: cameOf(world.facts, [post]).map(({ accounts, at, ...rest }) => ({ ...who(accounts), at: at && new Date(at).toISOString(), ...rest })),
        best: { before: nameOf(before.best?.candidate), after: nameOf(after.best?.candidate) },
        drafts: drafts.map(({ name }, i) => ({
          name, before: numbersOf(before.changes[i]!), after: numbersOf(after.changes[i]!),
          people: people[i]!.map(({ accounts, before, after }) => ({ ...who(accounts), before, after })),
        })),
      };
    },
  },
  score: {
    takes: "<data.json...>", least: 1, does: "how right it is on this data, next to a simple guess",
    run: async (...paths) => score(gather(await read(paths))),
  },
  watch: {
    takes: "<channel/handle> <data.json...>", least: 2, does: "whom to look at next, nearest to this account first",
    async run(own, ...paths) {
      return watch(factsOf(gather(await read(paths), [ownOf(own!)])))
        .map(({ channel, handle, steps, did }) => ({ channel, handle, steps, did }));
    },
  },
  openings: {
    takes: "<channel/handle> <hours> <data.json...>", least: 3, does: "what changed in the last hours, who is waiting, where and when to act",
    async run(own, back, ...paths) {
      const account = ownOf(own!);
      const hours = Number(back);
      if (!(hours > 0)) throw new Error(`not a number of hours: ${back}`);
      const raw = gather(await read(paths), [account]);
      const [now, since] = [nowOf(raw), nowOf(raw) - hours * 3_600_000];
      const world = estimate(factsOf(raw));
      const { facts } = world;
      const who = (ids: string[]) => { const { channel, handle } = facts.accounts.find(({ id }) => id === ids[0])!; return { channel, handle }; };
      const shown = (id: string) => { const post = facts.posts.find((each) => each.id === id)!; return { ...who([facts.accounts[post.account]!.id]), ref: JSON.parse(id)[2], text: post.text }; };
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
