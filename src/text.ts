// Words as numbers: one function for collected posts and for drafts alike.
// Letter runs rather than words, so it works the same in any language.

export const TEXT_SIZE = 128;

export function textVector(text: string): Float64Array {
  const letters = [...` ${text.toLowerCase().replace(/https?:\/\/\S+/g, " \u0001 ").replace(/\s+/g, " ").trim()} `];
  const counts = new Map<string, number>();
  for (let size = 2; size <= 4; size++) {
    for (let i = 0; i + size <= letters.length; i++) {
      const run = letters.slice(i, i + size).join("");
      counts.set(run, (counts.get(run) ?? 0) + 1);
    }
  }
  const vector = new Float64Array(TEXT_SIZE);
  for (const [run, count] of counts) {
    let hash = 2166136261;
    for (let i = 0; i < run.length; i++) hash = Math.imul(hash ^ run.charCodeAt(i), 16777619);
    hash ^= hash >>> 15;
    vector[(hash >>> 1) % TEXT_SIZE]! += (hash & 1 ? 1 : -1) * Math.log1p(count);
  }
  const length = Math.hypot(...vector);
  return length === 0 ? vector : vector.map((x) => x / length);
}
