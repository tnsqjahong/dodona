// What else is in the air: how much was lately said by others that is like a
// post. Whether that wears people out or warms them up is for the data to say.
import { spansOf, type Facts } from "./facts.ts";
import { TEXT_SIZE, textVector } from "./text.ts";

/** How much like these words was in the air on a channel before a time, one's own left out, on the log scale: once for each time after which something said is half as much in the air (`spansOf`). */
export type Air = (channel: string, account: number, at: number, words: Float64Array | null) => number[];

type Fading = { times: number[]; sums: Float32Array[] };

export function airOf(facts: Facts, spans = spansOf(facts)): Air {
  const channels = new Map<string, Fading>();
  const accounts = new Map<number, Fading>();
  const say = <K>(map: Map<K, Fading>, key: K, at: number, words: Float64Array) => {
    if (!map.has(key)) map.set(key, { times: [], sums: [] });
    const { times, sums } = map.get(key)!;
    const [last, before] = [sums.at(-1), times.at(-1) ?? at];
    const sum = new Float32Array(spans.length * TEXT_SIZE);
    spans.forEach((span, s) => {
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
    return near * 2 ** ((fading!.times[low - 1]! - Math.min(at, facts.at)) / spans[s]!);
  };
  return (channel, account, at, words) => spans.map((_, s) =>
    (words ? Math.log1p(Math.max(0, like(channels.get(channel), at, words, s) - like(accounts.get(account), at, words, s))) : 0));
}
