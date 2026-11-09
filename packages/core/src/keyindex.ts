// Key index and combined-file split, SPEC §4 "Combined reference file".
// A reference language may ship one file for all tables. Its rows are mapped to tables by key,
// through an index built from a set of tables (the source set, per §4). DECISIONS.md, "M1
// pre-code check", explains why the mapping is by key only, not by key prefix or file order.
import { CoreError } from './messages.ts';
import type { SourceRow } from './model.ts';

export interface Table {
  file: string;
  keys: Iterable<string>;
}

/** Key to the files (tables) that hold it, files sorted. */
export type KeyIndex = ReadonlyMap<string, readonly string[]>;

export interface CombinedSplit {
  /** Rows per table file, in input order. A row with an ambiguous key appears under each of its files. */
  byFile: Map<string, SourceRow[]>;
  /** Rows whose key is in more than one table. */
  ambiguous: { row: SourceRow; files: readonly string[] }[];
  /** Rows whose key is in no table (§4: keys missing from the source set are flagged). */
  unmapped: SourceRow[];
}

export function buildKeyIndex(tables: Iterable<Table>): KeyIndex {
  const sets = new Map<string, Set<string>>();
  for (const { file, keys } of tables) {
    for (const key of keys) {
      let s = sets.get(key);
      if (!s) sets.set(key, (s = new Set()));
      s.add(file);
    }
  }
  const index = new Map<string, readonly string[]>();
  for (const [key, files] of sets) index.set(key, [...files].sort());
  return index;
}

export function splitCombined(rows: readonly SourceRow[], index: KeyIndex): CombinedSplit {
  const split: CombinedSplit = { byFile: new Map(), ambiguous: [], unmapped: [] };
  const seen = new Set<string>();
  for (const row of rows) {
    if (seen.has(row.key)) throw new CoreError('format.duplicateKey', { key: row.key }, `combined file has a duplicate key "${row.key}"`);
    seen.add(row.key);
    const files = index.get(row.key);
    if (!files || files.length === 0) {
      split.unmapped.push(row);
      continue;
    }
    if (files.length > 1) split.ambiguous.push({ row, files });
    for (const file of files) {
      let list = split.byFile.get(file);
      if (!list) split.byFile.set(file, (list = []));
      list.push(row);
    }
  }
  return split;
}
