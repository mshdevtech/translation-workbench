// "Reviewed" also accepts the row's warnings: a person read the row and decided it is good, so advice
// about it is done. Errors are not accepted this way. A damaged code is easy to miss while reading,
// so each one needs its own decision (§9).
import { acceptRow } from './project.ts';
import type { Unit } from './model.ts';
import { acceptIssues, canAcceptIssue, checkUnit, isLanguageRule, type QaContext, type QaIssue } from './qa.ts';

/** Warnings of the row that marking it reviewed accepts. */
export const reviewableWarnings = (unit: Unit, ctx: QaContext): QaIssue[] =>
  unit.target === '' ? [] : checkUnit(unit, ctx).filter((i) => i.severity === 'warning' && canAcceptIssue(i));

/** The row marked reviewed, with its warnings accepted. Errors stay. */
export function reviewRow(unit: Unit, ctx: QaContext): Unit {
  const next = acceptRow(unit);
  const warnings = reviewableWarnings(next, ctx);
  return warnings.length === 0 ? next : acceptIssues(next, warnings, ctx);
}

/** What marking these rows reviewed would accept, to say it before doing it. */
export function reviewSummary(units: readonly Unit[], ctx: QaContext): { rows: number; warnings: number; language: number; errorRows: number } {
  const out = { rows: units.length, warnings: 0, language: 0, errorRows: 0 };
  for (const u of units) {
    const warnings = reviewableWarnings(u, ctx);
    out.warnings += warnings.length;
    out.language += warnings.filter((i) => isLanguageRule(i.rule)).length;
    if (checkUnit(u, ctx).some((i) => i.severity === 'error')) out.errorRows++;
  }
  return out;
}
