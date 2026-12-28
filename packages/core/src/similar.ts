// Rows with the same original text (§8 "Group edit"). When one of them is translated, reviewed, marked
// keep-as-is or gets its draft, the same can be offered for the others: the decision is made once.
// Only an identical original counts. The user confirms; a row with another translation is listed but
// not chosen, because the difference may be on purpose.
import type { Unit } from './model.ts';
import { editTarget, type Project, setKeepAsIs } from './project.ts';
import type { QaContext } from './qa.ts';
import { reviewRow } from './review.ts';

export type SourceIndex = ReadonlyMap<string, readonly Unit[]>;

/** Rows by their original text. Originals do not change while a project is open. */
export function sourceIndex(project: Pick<Project, 'files'>): SourceIndex {
  const out = new Map<string, Unit[]>();
  for (const f of project.files) {
    for (const u of f.units) {
      if (u.source.trim() === '') continue;
      const rows = out.get(u.source);
      if (rows) rows.push(u);
      else out.set(u.source, [u]);
    }
  }
  return out;
}

export interface SimilarRow {
  unit: Unit;
  /** The row as it would become. */
  next: Unit;
  /** Offered ticked: no translation yet, or the one the changed row has or had. */
  chosen: boolean;
}

/** A row brought in line with another one: its translation and, when that is reviewed, its status. */
export function followRow(unit: Unit, leader: Unit, ctx: QaContext): Unit {
  if (leader.target === '') return leader.flags.includes('keep-as-is') ? setKeepAsIs(unit, true) : unit;
  let next = unit;
  if (unit.target !== leader.target) {
    const edited = editTarget(unit, leader.target);
    next = { ...edited, status: leader.status === 'mt' ? 'mt' : 'edited', origin: leader.origin };
  }
  return leader.status === 'reviewed' && (next !== unit || unit.status !== 'reviewed') ? reviewRow(next, ctx) : next;
}

/**
 * Rows with the same original as the rows just changed, that would change by following them.
 * `changed` holds each row after the change and its translation before it. When two changed rows
 * share an original but not a translation, neither is a model for the others.
 */
export function similarRows(index: SourceIndex, changed: readonly { unit: Unit; before: string }[], ctx: QaContext): SimilarRow[] {
  const leaders = new Map<string, { unit: Unit; before: Set<string> } | undefined>();
  const own = new Set(changed.map((c) => c.unit));
  for (const { unit, before } of changed) {
    if (!leaders.has(unit.source)) leaders.set(unit.source, { unit, before: new Set([before]) });
    else {
      const l = leaders.get(unit.source);
      if (l && l.unit.target === unit.target) l.before.add(before);
      else leaders.set(unit.source, undefined);
    }
  }
  const out: SimilarRow[] = [];
  for (const [source, l] of leaders) {
    if (!l) continue;
    for (const unit of index.get(source) ?? []) {
      if (own.has(unit)) continue;
      const next = followRow(unit, l.unit, ctx);
      if (next === unit) continue;
      // Keeping a row as is takes out the same translation elsewhere, never another one.
      if (l.unit.target === '' && unit.target !== '' && !l.before.has(unit.target)) continue;
      out.push({ unit, next, chosen: !unit.flags.includes('keep-as-is') && (unit.target === '' || unit.target === l.unit.target || l.before.has(unit.target)) });
    }
  }
  return out;
}
