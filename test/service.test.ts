import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { market, marketFile } from "../src/market.ts";

const root = new URL("..", import.meta.url).pathname;
const file = JSON.stringify(marketFile(market({ posts: 250, people: 80 })));

test("the small service in the examples takes data, answers, scores, and knows it all again after it was stopped", async (t) => {
  const folder = await mkdtemp("/tmp/dodona-service-");
  t.after(() => rm(folder, { recursive: true }));
  const start = async () => {
    const server = spawn(process.execPath, [join(root, "examples/service.ts"), folder, "x/author-3"], { env: { ...process.env, PORT: "0" }, stdio: ["ignore", "pipe", "inherit"] });
    t.after(() => server.kill());
    const [line] = await server.stdout.take(1).toArray();
    const ask = async (method: string, path: string, body?: string) => { const answer = await fetch(String(line).trim() + path, { method, ...(body && { body }) }); return { status: answer.status, body: await answer.json() as any }; };
    return { ask, stop: () => new Promise((done) => { server.once("exit", done); server.kill(); }) };
  };
  const question = await readFile(join(root, "examples/drafts.json"), "utf8");
  const first = await start();
  assert.equal((await first.ask("POST", "/data", '{"source": 1}')).status, 400);
  assert.equal((await first.ask("POST", "/data", file)).status, 200);
  const { body: answer } = await first.ask("POST", "/ask", question);
  assert.ok(answer.drafts[0].numbers.length > 0 && answer.drafts[0].people[0].chance > 0 && answer.drafts[0].people[0].who.channel === "x");
  assert.ok((await first.ask("GET", "/score")).body.who.posts > 0);
  await first.stop();

  const again = await start();
  const { body: same } = await again.ask("POST", "/ask", question);
  assert.deepEqual(same.drafts.map(({ numbers }: any) => numbers), answer.drafts.map(({ numbers }: any) => numbers));
  await again.stop();
});

test("the code in the guide runs as it is written", async (t) => {
  // Within the package, so that it is found by its name as anywhere else.
  const folder = await mkdtemp(join(root, ".guide-"));
  t.after(() => rm(folder, { recursive: true }));
  const guide = await readFile(join(root, "docs/service.md"), "utf8");
  await writeFile(join(folder, "guide.ts"), /```ts\n(import[\s\S]+?)```/.exec(guide)![1]!);
  await writeFile(join(folder, "market.batch.json"), file);
  const { stdout } = await promisify(execFile)(process.execPath, ["guide.ts"], { cwd: folder });
  assert.match(stdout, /[\d.]+ people we know/);
});
