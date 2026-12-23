import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { build, gather, knowable, parseBatch } from "../src/index.ts";

const day1 = "2026-12-20T10:00:00Z";
const day2 = "2026-12-21T10:00:00Z";
const on = (handle: string) => ({ channel: "x", handle });
const post = (key: string, ref: string, handle: string, observed_at: string, content: object | null = {}) => ({
  key, ref, author: on(handle), observed_at,
  content: content && { posted_at: "2026-12-20T09:00:00Z", text: "a post", format: null, reply_to: null, quote_of: null, ...content },
});
const views = (key: string, value: number, observed_at: string) => ({ target: { post: key }, metric: "views", value, observed_at });
const file = (body: object) => parseBatch(JSON.stringify({ source: "test", method: "test", posts: [], interactions: [], observations: [], ...body }));

test("the documented example reads back as who did what", async () => {
  const guide = await readFile(new URL("../docs/raw-format.md", import.meta.url), "utf8");
  const facts = build(knowable(gather([parseBatch(guide.split("```json\n")[1]!.split("```")[0]!)]), Date.parse(day1)));
  const name = (person: number) => facts.people[person]!.accounts.map((i) => facts.accounts[i]!.handle).sort();
  const menu = facts.posts.find(({ text }) => text === "Our new menu is out")!;
  assert.deepEqual([...menu.reactors].map(([person, { kinds }]) => [name(person), [...kinds.keys()]]).sort(), [[["joon"], ["like"]], [["mina", "mina.kr"], ["reply"]], [["u_102"], ["purchase"]]]);
  assert.deepEqual(menu.numbers.get("views"), [{ at: Date.parse(day1), value: 1200 }]);
});

test("files give the same facts in whichever order they come, and twice is once", () => {
  const like = (observed_at: string, via: string | null) => ({ actor: on("joon"), kind: "like", target: { post: "a" }, via, at: null, observed_at });
  const first = file({
    posts: [post("a", "1", "acme", day1), post("b", "2", "mina", day1, null)], interactions: [like(day1, null)], observations: [views("a", 10, day1)],
  });
  const second = file({
    posts: [post("a", "1", "acme", day2, { text: "an edited post" }), post("b", "2", "mina", day2, { text: "an answer", reply_to: "a" })],
    interactions: [like(day2, "b")], observations: [views("a", 20, day2)],
  });
  for (const files of [[first, second], [second, first], [first, second, first]]) {
    const raw = gather(files);
    const [a, b] = ["1", "2"].map((ref) => raw.posts.find(({ id }) => JSON.parse(id)[2] === ref)!);
    assert.deepEqual([a!.text, a!.readAt], ["a post", Date.parse(day1)]);
    assert.deepEqual([b!.text, b!.replyTo, b!.observedAt, b!.readAt], ["an answer", a!.id, Date.parse(day1), Date.parse(day2)]);
    assert.deepEqual(raw.interactions.map(({ via, observedAt }) => [via, observedAt]), [[b!.id, Date.parse(day1)]]);
    assert.deepEqual(raw.observations.map(({ value }) => value).sort(), [10, 20]);
  }
});

test("data and drafts in, what would happen out", async () => {
  const dir = await mkdtemp(join(tmpdir(), "dodona-"));
  const run = (...given: string[]) =>
    promisify(execFile)(process.execPath, [new URL("../src/cli.ts", import.meta.url).pathname, ...given], { maxBuffer: 1 << 25 });
  try {
    const [data, asked] = [join(dir, "market.json"), new URL("../examples/drafts.json", import.meta.url).pathname];
    await writeFile(data, (await run("market")).stdout);
    const { best, drafts } = JSON.parse((await run("compare", asked, data)).stdout);
    assert.ok(best === null || drafts.some(({ name }: any) => name === best));
    assert.ok(drafts.every(({ people, numbers }: any) => people[0].handle && numbers.some(({ metric }: any) => metric === "views")));
    const question = join(dir, "question.json");
    await writeFile(question, JSON.stringify({ of: "posts", where: [{ name: "by.handle", is: "=", value: "author-3" }], sort: { by: "numbers.views", down: true }, count: 3 }));
    const { total, found } = JSON.parse((await run("find", question, data)).stdout);
    assert.ok(total > 3 && found.length === 3 && found.every(({ by }: any) => by.handle === "author-3") && found[0].numbers.views >= found[1].numbers.views);

    await writeFile(data, JSON.stringify({ posts: [] }));
    await assert.rejects(run("compare", asked, data), ({ code, stderr }: any) => code === 1 && stderr.includes("market.json"));
  } finally {
    await rm(dir, { recursive: true });
  }
});
