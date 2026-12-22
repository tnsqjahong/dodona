// How things pass from person to person. Everyone may come of their own accord;
// and when someone they have to do with has come, they may come along where they
// would not have otherwise: the likelier the more they do about that someone's
// posts at all, or because they follow them; and by as much as what that someone
// did carries, for sharing a thing brings others in another way than liking it
// does. Those who came along bring others in turn (an independent cascade). Who
// came of their own accord and who came along is told apart by what each was
// likely to do anyway and by who was seen to come first.
//
// People who have to do with each other are also alike, and seeing alone cannot
// tell that fully apart from following. It is what tends to happen, not proof of
// why.
import { FINE } from "./fine.ts";
import { evidence, random } from "./solve.ts";

/** `pulls`: for each way of being brought along, how much of it there was before them; before all who came, if they never did. */
export type Trial = { alone: number; y: number; pulls: Float64Array; weight: number; of: readonly number[] };

/**
 * How strongly each way brings along whoever would not have come: whatever makes
 * what was seen likeliest, believed as far as there is evidence that it brings
 * any at all. `cost`: how unlikely what was seen then still is.
 */
export function fitBrings(all: Trial[], ways: number, start: ArrayLike<number> = new Float64Array(ways)): { brings: Float64Array; cost: number } {
  const rows = all.filter(({ pulls }) => pulls.some((pull) => pull > 0));
  const brings = Float64Array.from(start);
  const missed = (brings: ArrayLike<number>) => rows.map(({ alone, y, pulls, weight }) => {
    let push = 0;
    for (let i = 0; i < ways; i++) push += brings[i]! * pulls[i]!;
    const away = (1 - alone) * Math.exp(-push);
    return -weight * Math.log(Math.max(y ? 1 - away : away, 1e-12));
  });
  const push = Float64Array.from(rows, ({ pulls }) => pulls.reduce((sum, pull, i) => sum + brings[i]! * pull, 0));
  for (let [moved, before] = [Infinity, Infinity]; moved > 1e-3; ) {
    moved = 0;
    for (let i = 0; i < ways; i++) {
      let [slope, curve] = [0, 0];
      rows.forEach(({ alone, y, pulls, weight }, k) => {
        const pull = pulls[i]!;
        if (pull === 0) return;
        if (!y) { slope += weight * pull; return; }
        const away = (1 - alone) * Math.exp(-push[k]!);
        const here = Math.max(1 - away, 1e-12);
        slope -= (weight * pull * away) / here;
        curve += (weight * pull * pull * away) / (here * here);
      });
      const next = curve > 0 ? Math.max(0, brings[i]! - slope / curve) : 0;
      const change = next - brings[i]!;
      if (change === 0) continue;
      rows.forEach(({ pulls }, k) => (push[k]! += change * pulls[i]!));
      brings[i] = next;
      moved = Math.max(moved, Math.abs(change) / (1 + next));
    }
    if (moved >= before) break;
    before = moved;
  }
  const now = missed(brings);
  const of = rows.map(({ of }) => of[0]!);
  return { brings: brings.map((value, i) => (value > 0 ? value * evidence(missed(brings.map((other, k) => (k === i ? 0 : other))), now, of) : 0)), cost: now.reduce((sum, value) => sum + value, 0) };
}

/** Of someone who came with others there before them, who pushed them so much: how likely it is that they came along rather than of their own accord. */
export const cameAlong = (alone: number, push: number) => {
  const brought = (1 - alone) * (1 - Math.exp(-push));
  return brought / (alone + brought || 1);
};

/** Person -> those who may come along with them: `tie` by how much they do about their posts, `bond` because they follow them. */
export type Followers = Map<number, { person: number; tie: number; bond: number }[]>;
/** Someone who may come. `stir`: how strongly what they would do then carries. */
type Comer = { person: number; alone: number; stir: number };

/** In one of the times it happens. Those whom nobody comes along with matter only once someone brings them, and are looked at only then. */
const [ALONE, ALONG, AWAY] = [1, 2, 3];

/**
 * Lets it happen over and over. `after` hears each time how everyone stands, 0
 * for whoever was not looked at, and who was. `bring`: lets someone who has come
 * bring others, and tells whom.
 */
function playOut(people: Comer[], followers: Followers, draws: number, after: (stand: Uint8Array, looked: number[], bring: (i: number) => number[]) => void) {
  const place = new Map(people.map(({ person }, i) => [person, i]));
  const brings = people.map(({ person, stir }) => (followers.get(person) ?? []).flatMap(({ person: other, tie, bond }) => {
    const [to, along] = [place.get(other), 1 - Math.exp(-(stir * tie + bond))];
    return to === undefined || along <= 0 ? [] : [{ to, along }];
  }));
  const leading = Int32Array.from(brings.flatMap((each, i) => (each.length > 0 ? [i] : [])));
  const next = random(1);
  const stand = new Uint8Array(people.length);
  let looked: number[] = [];
  const look = (i: number) => { stand[i] = next() < people[i]!.alone ? ALONE : AWAY; looked.push(i); };
  const bring = (i: number): number[] => {
    const more: number[] = [];
    for (let each: number | undefined = i, k = 0; each !== undefined; each = more[k++]) {
      for (const { to, along } of brings[each]!) {
        if (next() >= along) continue;
        if (stand[to] === 0) look(to);
        if (stand[to] !== AWAY) continue;
        stand[to] = ALONG;
        more.push(to);
      }
    }
    return more;
  };
  for (let draw = 0; draw < draws; draw++) {
    for (const i of leading) look(i);
    const first = leading.filter((i) => stand[i] === ALONE);
    for (const i of first) bring(i);
    after(stand, looked, bring);
    for (const i of looked) stand[i] = 0;
    looked = [];
  }
}

/** Everyone's chance to come once those who come bring others, and those others again. */
export function passOn(people: Comer[], followers: Followers): Map<number, number> {
  const along = new Uint32Array(people.length);
  playOut(people, followers, FINE.cascades, (stand, looked) => { for (const i of looked) if (stand[i] === ALONG) along[i]! += 1; });
  // How often each comes of their own accord is known; only coming along is counted.
  return new Map(people.map(({ person, alone }, i) => [person, Math.min(1, alone + along[i]! / FINE.cascades)]));
}

/** How many more come, near and far, if someone does than if they stay away: for all who ever stayed away and whom anyone follows. */
export function carriersOf(people: Comer[], followers: Followers): Map<number, number> {
  const [times, more] = [new Uint32Array(people.length), new Uint32Array(people.length)];
  playOut(people, followers, FINE.cascades, (stand, looked, bring) => {
    // Each time all has happened, whoever stayed away comes after all; and then it is as if they had not.
    for (const i of looked.filter((i) => stand[i] === AWAY && followers.has(people[i]!.person))) {
      stand[i] = ALONE;
      times[i]! += 1;
      const brought = bring(i);
      more[i]! += brought.length;
      for (const each of brought) stand[each] = AWAY;
      stand[i] = AWAY;
    }
  });
  return new Map(people.flatMap(({ person }, i) => (more[i]! > 0 ? [[person, more[i]! / times[i]!] as const] : [])));
}
