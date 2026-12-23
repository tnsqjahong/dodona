import assert from "node:assert/strict";
import { test } from "node:test";
import { build, knowable, mapOf, type Map2D } from "../src/index.ts";
import { market } from "../src/market.ts";

const HOUR = 3_600_000;
const { raw, end } = market({ posts: 300, people: 120, known: true, passing: true });
const cut = end - 8 * 24 * HOUR;
const factsAt = (at: number) => build(knowable(raw, at));
const map = mapOf(factsAt(cut));
const spotsOf = ({ people }: Map2D) => new Map(people.flatMap((person) => person.accounts.map((id) => [id, person] as const)));
const far = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const mean = (list: number[]) => list.reduce((sum, value) => sum + value, 0) / list.length;

test("told more, the map stays as it was, and whoever is new has a place on it", () => {
  const spots = spotsOf(map);
  const now = mapOf(factsAt(cut + 48 * HOUR), spots);
  const size = mean(map.people.map((person) => far(person, { x: mean(map.people.map(({ x }) => x)), y: mean(map.people.map(({ y }) => y)) })));
  const moved = now.people.flatMap((person) => { const before = spots.get(person.accounts[0]!); return before ? [far(person, before)] : []; });
  assert.ok(mean(moved) < mean(mapOf(factsAt(cut + 48 * HOUR)).people.flatMap((person) => { const before = spots.get(person.accounts[0]!); return before ? [far(person, before)] : []; })), `${mean(moved)} of ${size}`);
  assert.ok([...now.people, ...now.words].every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y)));
  assert.deepEqual(mapOf(factsAt(cut + 48 * HOUR), spots), now);
});

