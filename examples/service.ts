// A whole small service on Dodona: files in, questions out. Copy it and make it yours.
//
//   node service.ts <folder> <channel/handle you speak from>...
//
//   POST /data    a file of what was seen (docs/raw-format.md)
//   POST /ask     drafts (examples/drafts.json) -> who would move, why, how large the numbers, which is best
//   GET  /score   how right it is on this data, next to a simple guess
//
// The engine keeps nothing, so this does: the files as they came, and what was
// worked out from them, which may be thrown away at any time.
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage } from "node:http";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { isMainThread, Worker, workerData } from "node:worker_threads";
import { accountOf, build, compare, estimate, gather, knowable, loreOf, pack, packLore, parseBatch, parseQuestion, recall, score, stageOf, unpack, unpackLore, type World } from "dodona";

const [folder = "data", ...own] = process.argv.slice(2);
const [files, made] = [join(folder, "files"), join(folder, "made")];
const hash = (said: string) => createHash("sha256").update(said).digest("hex");
const kept = (name: string) => readFile(join(made, name)).catch(() => null);
/** Whole or not at all, so that nobody ever reads half of it. */
async function keep(path: string, body: string | Uint8Array) {
  await writeFile(`${path}.new`, body);
  await rename(`${path}.new`, path);
}

const namesOf = async () => (await readdir(files)).filter((name) => name.endsWith(".json")).sort();
const rawOf = async () => gather(
  await Promise.all((await namesOf()).map(async (name) => parseBatch(await readFile(join(files, name), "utf8")))),
  own.map((each) => { const [channel, handle] = each.split(/\/(.*)/s); return { channel: channel!, handle: handle! }; }),
);

/** What takes long, done in a thread of its own so that the server goes on answering. */
const jobs = {
  async world() {
    const facts = build(knowable(await rawOf()));
    // How people and numbers go is learned anew only once there is so much more to learn from.
    const name = `lore-${hash(stageOf(facts))}`;
    const lore = await kept(name);
    const world = lore ? recall(facts, unpackLore(lore)) : estimate(facts);
    if (!lore) await keep(join(made, name), packLore(loreOf(world)));
    await keep(join(made, "world"), pack(world));
  },
  async score() {
    await keep(join(made, `score-${hash((await namesOf()).join())}`), JSON.stringify(score(await rawOf())));
  },
};
const apart = (job: keyof typeof jobs) => new Promise<void>((done, fail) => {
  new Worker(new URL(import.meta.url), { workerData: job, argv: process.argv.slice(2) })
    .once("error", fail).once("exit", (code) => (code === 0 ? done() : fail(new Error(`${job} stopped with ${code}`))));
});

let world: World | null = null;
let [making, more]: [Promise<void> | null, boolean] = [null, false];
/** Makes the world of all there is by now. Until it is done, the last one answers. */
function renew(): Promise<void> {
  more = true;
  making ??= (async () => {
    while (more) {
      more = false;
      await apart("world");
      world = unpack((await kept("world"))!);
    }
  })().finally(() => { making = null; });
  return making;
}

class Wrong extends Error {}
/** What was sent, read by the engine; whatever it finds wrong is told to whoever sent it. */
async function sent<T>(request: IncomingMessage, parse: (body: string) => T): Promise<{ body: string; value: T }> {
  const body = await text(request);
  try {
    return { body, value: parse(body) };
  } catch (error) {
    throw new Wrong((error as Error).message);
  }
}

const answers: Record<string, (request: IncomingMessage) => Promise<unknown>> = {
  async "POST /data"(request) {
    const { body } = await sent(request, parseBatch);
    await keep(join(files, `${hash(body)}.json`), body);
    renew().catch(console.error);
    return { taken: true };
  },
  async "POST /ask"(request) {
    const { goal, hours, names, candidates } = (await sent(request, parseQuestion)).value;
    if (!world) await renew();
    const { changes, best } = compare(world!, candidates, hours, goal);
    return {
      asOf: new Date(world!.facts.at).toISOString(),
      best: best?.candidate == null ? null : names[best.candidate],
      drafts: changes.map(({ numbers, named, movers, unknown }, i) => ({
        name: names[i], numbers, expected: named, unknown,
        people: movers.slice(0, 20).map(({ accounts, chance, why, does }) => ({ who: accountOf(accounts[0]!), chance, why, does })),
      })),
    };
  },
  async "GET /score"() {
    const name = `score-${hash((await namesOf()).join())}`;
    if (!await kept(name)) await apart("score");
    return JSON.parse((await kept(name))!.toString());
  },
};

if (!isMainThread) await jobs[workerData as keyof typeof jobs]();
else {
  await Promise.all([files, made].map((each) => mkdir(each, { recursive: true })));
  const before = await kept("world");
  if (before) world = unpack(before);
  if ((await namesOf()).length) renew().catch(console.error);
  // Anyone who reaches it may use it: who may ask what is yours to add.
  const server = createServer(async (request, response) => {
    const answer = answers[`${request.method} ${request.url}`];
    const [status, body] = !answer ? [404, { error: "no such thing" }]
      : await answer(request).then((said) => [200, said], (error) => (error instanceof Wrong ? [400, { error: error.message }] : (console.error(error), [500, { error: "failed" }])));
    response.writeHead(status as number, { "content-type": "application/json; charset=utf-8" }).end(JSON.stringify(body));
  }).listen(Number(process.env.PORT ?? 8787), "127.0.0.1", () => console.log(`http://127.0.0.1:${(server.address() as { port: number }).port}`));
}
