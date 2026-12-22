#!/usr/bin/env node
// The engine on one machine: data files and drafts in, what would happen out.
import { readFile } from "node:fs/promises";
import { z } from "zod";
import { parseBatch, words } from "./batch.ts";
import { build } from "./facts.ts";
import { accountId, gather, postId } from "./gather.ts";
import { market, marketFile } from "./market.ts";
import { knowable, type Raw } from "./raw.ts";
import { score } from "./score.ts";
import { watch } from "./watch.ts";
import { compare, estimate } from "./world.ts";

const label = words.min(1);
const Account = z.strictObject({ channel: label, handle: label });
const Question = z.strictObject({
  goal: z.strictObject({ channel: label, metric: label }),
  hours: z.number().positive(),
  drafts: z.array(z.strictObject({
    name: label,
    actions: z.array(z.strictObject({
      account: Account, at: z.iso.datetime({ offset: true }), text: words.nullable(), format: label.nullable(),
      replyTo: z.strictObject({ author: Account, ref: label }).nullable(),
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
const factsOf = (raw: Raw) => build(knowable(raw, Date.now()));

const commands: Record<string, { takes: string; least: number; does: string; run: (...given: string[]) => Promise<unknown> }> = {
  compare: {
    takes: "<drafts.json> <data.json...>", least: 2, does: "what each draft would do, and which does most",
    async run(asked, ...paths) {
      const question = Question.safeParse(JSON.parse(await readFile(asked!, "utf8")));
      if (!question.success) throw new Error(`${asked}: ${z.prettifyError(question.error)}`);
      const { goal, hours, drafts } = question.data;
      const raw = gather(await read(paths), drafts.flatMap(({ actions }) => actions.map(({ account }) => account)));
      const posts = new Set(raw.posts.map(({ id }) => id));
      const candidates = drafts.map(({ name, actions }) => actions.map(({ account, at, text, format, replyTo }) => {
        const answered = replyTo && postId(replyTo.author, replyTo.ref);
        if (answered && !posts.has(answered)) throw new Error(`${name}: answers a post that is not in the data`);
        return { account: accountId(account), at: Date.parse(at), text, format, replyTo: answered };
      }));
      const { changes, best } = compare(estimate(factsOf(raw)), candidates, hours, goal);
      const people = new Map(raw.accounts.map(({ id, channel, handle }) => [id, { channel, handle }]));
      return {
        goal, hours,
        best: best?.candidate == null ? null : drafts[best.candidate]!.name,
        drafts: changes.map(({ numbers, named, movers, unknown }, i) => ({
          name: drafts[i]!.name,
          chanceBest: best?.chances[i] ?? null,
          numbers: numbers.map(({ channel, metric, range }) => ({ channel, metric, ...range })),
          expected: named,
          people: movers.slice(0, 20).map(({ accounts, chance, why }) => ({ ...people.get(accounts[0]!)!, chance, why })),
          unknown,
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
      const [channel, handle] = own!.split(/\/(.*)/s);
      if (!channel || !handle) throw new Error(`not <channel/handle>: ${own}`);
      return watch(factsOf(gather(await read(paths), [{ channel, handle }]))).slice(0, 50)
        .map(({ channel, handle, steps, did }) => ({ channel, handle, steps, did }));
    },
  },
  market: { takes: "", least: 0, does: "writes a made-up market to try all this on", run: async () => marketFile(market()) },
};

const [name, ...given] = process.argv.slice(2);
const command = commands[name ?? ""];
if (!command || given.length < command.least) {
  console.error("dodona <command>");
  for (const [each, { takes, does }] of Object.entries(commands)) console.error(`  ${`${each} ${takes}`.padEnd(40)}${does}`);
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
