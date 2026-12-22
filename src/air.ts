// What else is in the air: how much was lately said by others that is like a
// post. Whether that wears people out or warms them up is for the data to say.
import type { Facts } from "./facts.ts";
import { TEXT_SIZE, textVector } from "./text.ts";

const DAY = 86_400_000;
/** After these times something said is half as much in the air; which of them matters is weighed like all else. */
const SPANS = [DAY, 7 * DAY];

/** How much like these words was in the air on a channel before a time, one's own left out: once for each span, on the log scale. */
export type Air = (channel: string, account: number, at: number, words: Float64Array | null) => number[];

type Fading = { times: number[]; sums: Float32Array[] };

export function airOf(facts: Facts): Air {
  const channels = new Map<string, Fading>();
  const accounts = new Map<number, Fading>();
  const say = <K>(map: Map<K, Fading>, key: K, at: number, words: Float64Array) => {
    if (!map.has(key)) map.set(key, { times: [], sums: [] });
    const { times, sums } = map.get(key)!;
    const [last, before] = [sums.at(-1), times.at(-1) ?? at];
    const sum = new Float32Array(SPANS.length * TEXT_SIZE);
    SPANS.forEach((span, s) => {
      const left = 2 ** ((before - at) / span);
      for (let i = 0; i < TEXT_SIZE; i++) sum[s * TEXT_SIZE + i] = (last?.[s * TEXT_SIZE + i] ?? 0) * left + words[i]!;
    });
    times.push(at);
    sums.push(sum);
  };
  const spoken = facts.posts.filter(({ postedAt, text }) => postedAt !== null && text !== null).sort((a, b) => a.postedAt! - b.postedAt!);
  for (const { channel, account, postedAt, text } of spoken) {
    const words = textVector(text!);
    say(channels, channel, postedAt!, words);
    say(accounts, account, postedAt!, words);
  }
  const like = (fading: Fading | undefined, at: number, words: Float64Array, s: number) => {
    let [low, high] = [0, fading?.times.length ?? 0];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (fading!.times[middle]! < at) low = middle + 1;
      else high = middle;
    }
    if (low === 0) return 0;
    const sum = fading!.sums[low - 1]!;
    let near = 0;
    for (let i = 0; i < TEXT_SIZE; i++) near += words[i]! * sum[s * TEXT_SIZE + i]!;
    // What was said after the last look is not known, so what was known then stays as it was.
    return near * 2 ** ((fading!.times[low - 1]! - Math.min(at, facts.at)) / SPANS[s]!);
  };
  return (channel, account, at, words) => SPANS.map((_, s) =>
    (words ? Math.log1p(Math.max(0, like(channels.get(channel), at, words, s) - like(accounts.get(account), at, words, s))) : 0));
}
