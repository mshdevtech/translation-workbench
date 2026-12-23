// Keys that name a place in an order, as the Lua adapter makes them for strings in code (`Check#4`,
// or a repeated table path `A.b#2`). How two versions of a script are lined up: luapair.ts.

/** The scope of a key made of a scope and an order, e.g. "Check" for "Check#4". */
export const positionalScope = (key: string): string | undefined => /^(.+)#\d+$/.exec(key)?.[1];

export function scopeCounts(keys: Iterable<string>): Map<string, number> {
  const out = new Map<string, number>();
  for (const k of keys) {
    const s = positionalScope(k);
    if (s !== undefined) out.set(s, (out.get(s) ?? 0) + 1);
  }
  return out;
}
