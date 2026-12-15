// Pairing rows of another language (a reference or a base) with the source when some keys are an
// order inside a scope, as the Lua adapter makes them for strings in code ("Check#4", or a repeated
// table path "A.b#2"). Such a key names the same line only while the scope holds the same number of
// strings in both files. When the other file was made from an older original, the order shifts and a
// plain key join shows an unrelated line (M7 item 0). Then the rows are paired through the older
// English: row #i of the other file belongs to the current source row whose text equals line #i of
// the older English. A scope that cannot be paired that way is left out, never shifted.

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

export interface Aligned {
  /** The other file's text by current source key (keys not in the source are kept as they are). */
  rows: Map<string, string>;
  /** Rows paired through an older English. */
  realigned: number;
  /** Non-empty rows left out because their line could not be found. */
  notPaired: number;
}

/**
 * @param source current source text by key, for one file
 * @param other the reference or base rows of the same file, in file order
 * @param older older source versions of the same file (text by key), tried in order
 */
export function alignToSource(
  source: ReadonlyMap<string, string>,
  other: readonly { key: string; text: string }[],
  older: readonly ReadonlyMap<string, string>[],
): Aligned {
  const srcCounts = scopeCounts(source.keys());
  const otherCounts = scopeCounts(other.map((r) => r.key));
  const rows = new Map<string, string>();
  const byScope = new Map<string, { key: string; text: string }[]>();
  for (const r of other) {
    const scope = positionalScope(r.key);
    if (scope === undefined || !srcCounts.has(scope) || srcCounts.get(scope) === otherCounts.get(scope)) rows.set(r.key, r.text);
    else byScope.set(scope, [...(byScope.get(scope) ?? []), r]);
  }
  let realigned = 0;
  let notPaired = 0;
  for (const [scope, list] of byScope) {
    const old = older.find((o) => scopeCounts(o.keys()).get(scope) === list.length);
    if (!old) {
      notPaired += list.filter((r) => r.text !== '').length;
      continue;
    }
    // Current source lines of this scope, in order; each can be taken once.
    const free = [...source.keys()].filter((k) => positionalScope(k) === scope);
    for (const r of list) {
      const was = old.get(r.key);
      const at = was === undefined ? -1 : free.findIndex((k) => source.get(k) === was);
      if (at < 0) {
        if (r.text !== '') notPaired++;
        continue;
      }
      rows.set(free[at]!, r.text);
      free.splice(at, 1);
      if (r.text !== '') realigned++;
    }
  }
  return { rows, realigned, notPaired };
}
