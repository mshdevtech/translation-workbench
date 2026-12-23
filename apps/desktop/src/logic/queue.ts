// The rows of All rows (§8), grouped by identical original (normalized as for grouping in §6 step 4),
// or as one list in which rows with the same original stand together.
import { normalizeForMatch, type Unit } from '@tw/core';

/** Texts repeat a lot and never change: normalizing each one once keeps every edit fast. */
const normalized = new Map<string, string>();
function groupKey(source: string): string {
  let k = normalized.get(source);
  if (k === undefined) normalized.set(source, (k = normalizeForMatch(source)));
  return k;
}

export interface SourceGroup {
  id: string;
  source: string;
  units: Unit[];
}

/** Groups in the order their first row comes in the project. */
export function groupBySource(units: Iterable<Unit>): SourceGroup[] {
  const byKey = new Map<string, SourceGroup>();
  for (const u of units) {
    const id = groupKey(u.source);
    const g = byKey.get(id);
    if (g) g.units.push(u);
    else byKey.set(id, { id, source: u.source, units: [u] });
  }
  return [...byKey.values()];
}

/** Every row once, rows with the same original next to each other. */
export const listBySource = (groups: readonly SourceGroup[]): Unit[] => groups.flatMap((g) => g.units);
