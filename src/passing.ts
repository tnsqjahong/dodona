// How reactions pass from person to person. Everyone may come of their own
// accord; and when someone they react to has come, they may come along where
// they would not have otherwise, the likelier the more they react to that
// someone at all; and those who came along bring others in turn (an independent
// cascade). Who came of their own accord and who came along is told apart by
// what each was likely to do anyway and by who was seen to come first.
//
// People who react to each other are also alike, and seeing alone cannot tell
// that fully apart from following. It is what tends to happen, not proof of why.
import { FINE } from "./fine.ts";
import { byLuck, random, SURE } from "./solve.ts";

/**
 * `pull`: how often someone reacts to those who had come before them, added
 * up; to all who came, if they never did.
 */
export type Trial = { alone: number; hit: number; pull: number; weight: number; of: readonly number[] };

/**
 * How strongly such pull brings along whoever would not have come: whatever
 * makes what was seen likeliest, and nothing at all unless that says more than
 * luck would. `cost`: how unlikely what was seen then still is.
 */
export function fitFollow(rows: Trial[]): { follow: number; cost: number } {
  const missed = (follow: number) => rows.map(({ alone, hit, pull, weight }) => {
    const away = (1 - alone) * Math.exp(-follow * pull);
    return -weight * Math.log(Math.max(hit ? 1 - away : away, 1e-12));
  });
  const cost = (follow: number) => missed(follow).reduce((sum, value) => sum + value, 0);
  // Searched along the root, so that small and large strengths are told apart alike.
  let [low, high] = [0, 10];
  while (high - low > 1e-3) {
    const [a, b] = [low + (high - low) * 0.382, low + (high - low) * 0.618];
    if (cost(a * a) < cost(b * b)) high = b;
    else low = a;
  }
  const follow = ((low + high) / 2) ** 2;
  return byLuck(missed(0), missed(follow), rows.map(({ of }) => of[0]!)) < 1 - SURE ? { follow, cost: cost(follow) } : { follow: 0, cost: cost(0) };
}

/** Of someone who came with others there before them: how likely it is that they came along rather than of their own accord. */
export const cameAlong = (alone: number, pull: number, follow: number) => {
  const brought = (1 - alone) * (1 - Math.exp(-follow * pull));
  return brought / (alone + brought || 1);
};

/** Person -> those who react to them, and how likely each is to come along when they come. */
export type Followers = Map<number, { person: number; along: number }[]>;

/** Lets it happen over and over. What each does of their own accord is known exactly; only coming along is counted. `after` hears each time who came: 1 of their own accord, 2 along with others. */
function playOut(people: { person: number; alone: number }[], followers: Followers, draws: number, after: (came: Uint8Array, bring: (i: number) => number) => void) {
  const place = new Map(people.map(({ person }, i) => [person, i]));
  const brings = people.map(({ person }) => (followers.get(person) ?? []).flatMap(({ person: other, along }) => {
    const to = place.get(other);
    return to === undefined ? [] : [{ to, along }];
  }));
  const next = random(1);
  const came = new Uint8Array(people.length);
  /** How many more come once this one has. */
  const bring = (i: number): number => {
    const waiting = [i];
    let more = 0;
    for (const each of waiting) {
      for (const { to, along } of brings[each]!) {
        if (came[to] || next() >= along) continue;
        came[to] = 2;
        more += 1;
        waiting.push(to);
      }
    }
    return more;
  };
  for (let draw = 0; draw < draws; draw++) {
    for (let i = 0; i < people.length; i++) came[i] = next() < people[i]!.alone ? 1 : 0;
    const first = [...came.keys()].filter((i) => came[i]);
    for (const i of first) bring(i);
    after(came, bring);
  }
}

/** Everyone's chance to come once those who come bring others, and those others again. */
export function passOn(people: { person: number; alone: number }[], followers: Followers): Map<number, number> {
  const [along, not] = [new Uint32Array(people.length), new Uint32Array(people.length)];
  playOut(people, followers, FINE.cascades, (came) => {
    for (let i = 0; i < came.length; i++) {
      if (came[i] === 2) along[i]! += 1;
      else if (came[i] === 0) not[i]! += 1;
    }
  });
  return new Map(people.map(({ person, alone }, i) => [person, alone + (1 - alone) * (along[i]! / Math.max(along[i]! + not[i]!, 1))]));
}

/** How many more come, near and far, if someone does than if they stay away: for all who ever stayed away and whom anyone follows. */
export function carriersOf(people: { person: number; alone: number }[], followers: Followers): Map<number, number> {
  const leading = people.flatMap(({ person }, i) => (followers.has(person) ? [i] : []));
  const [times, more] = [new Uint32Array(people.length), new Uint32Array(people.length)];
  playOut(people, followers, FINE.cascades, (came, bring) => {
    // Each time all has happened, whoever stayed away comes after all; and then it is as if they had not.
    const was = came.slice();
    for (const i of leading) {
      if (was[i]) continue;
      came[i] = 1;
      times[i]! += 1;
      const brought = bring(i);
      more[i]! += brought;
      if (brought > 0) came.set(was); else came[i] = 0;
    }
  });
  return new Map(leading.flatMap((i) => (more[i]! > 0 ? [[people[i]!.person, more[i]! / times[i]!] as const] : [])));
}
