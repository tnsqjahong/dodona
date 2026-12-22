// Words as numbers: one function for collected posts and for drafts alike.
// Letter runs rather than words, so it works the same in any language.

import { FINE } from "./fine.ts";

export const TEXT_SIZE = FINE.text;

const mixed = (hash: number, text: string): number => { for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619); return hash; };
const ended = (hash: number): number => hash ^ (hash >>> 15);
const BEGUN = 2166136261;
export const hashOf = (text: string): number => ended(mixed(BEGUN, text));

// The same text is asked for again and again: as a post, as what came before the next, as what is in the air.
const seen = new Map<string, Float64Array>();
export function textVector(text: string): Float64Array {
  const known = seen.get(text);
  if (known) return known;
  const letters = [...` ${text.toLowerCase().replace(/https?:\/\/\S+/g, " \u0001 ").replace(/\s+/g, " ").trim()} `];
  // Each run of two to four letters by its hash.
  const counts = new Map<number, number>();
  for (let i = 0; i < letters.length; i++) {
    let hash = mixed(BEGUN, letters[i]!);
    for (let j = i + 1; j < Math.min(i + 4, letters.length); j++) {
      hash = mixed(hash, letters[j]!);
      const run = ended(hash);
      counts.set(run, (counts.get(run) ?? 0) + 1);
    }
  }
  const vector = new Float64Array(TEXT_SIZE);
  for (const [run, count] of counts) vector[(run >>> 1) % TEXT_SIZE]! += (run & 1 ? 1 : -1) * Math.log1p(count);
  const length = Math.hypot(...vector);
  const words = length === 0 ? vector : vector.map((x) => x / length);
  if (seen.size >= FINE.texts) seen.clear();
  seen.set(text, words);
  return words;
}
