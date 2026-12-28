// Autoprepare, SPEC §6 (M3): one free, offline action that fills what can be reused and reports
// what is left. It never calls a paid API: there is no network code in this module or below it.
//
// For every row that is not skipped and has an empty target (a target is never overwritten):
//  1. inherit from the best base, in the order of `bases` in project.yaml; flag `choose` when
//     two bases have different texts (§6 step 5);
//  2. else an exact TM match: status inherited, origin tm (step 6);
//  3. else a fuzzy TM match from the batch pass (overlap 0.5): at or above `propose` (0.90) the
//     target is proposed with status needs-review, origin tm and flag `fuzzy:<score>`, plus
//     `numbers-differ` when only digits differ; between `suggest` and `propose` it is a suggestion
//     only and nothing is written (step 7). A fuzzy target is proposed only when its source has
//     the same markup as the row's source, so the copied markup fits.
// Rows are processed per group of identical normalized source (step 4): one lookup per group.
// Glossary checks (step 8) are M4.
import { billableChars, normalizeForMatch } from './mask.ts';
import { isLongCopy } from './copies.ts';
import type { Unit } from './model.ts';
import type { ProjectFs } from './fs.ts';
import { sourceHash } from './hash.ts';
import { protectedSpans } from './replace.ts';
import { type Project, saveWorkFile } from './project.ts';
import { buildTm, sameMarkup, type Tm } from './tm.ts';

export type SkipReason = 'empty' | 'placeholder' | 'no-words' | 'keep-as-is';
export const SKIP_REASONS: SkipReason[] = ['empty', 'placeholder', 'no-words', 'keep-as-is'];

/**
 * §6 step 2. Empty or whitespace-only source; PLACEHOLDER in any case (the reference mod writes
 * 919 PLACEHOLDER and 2,782 placeholder); no letter left once markup is removed (only tags,
 * numbers or punctuation); or the row is marked keep-as-is (a stored flag set by the user).
 */
export function skipReason(unit: Pick<Unit, 'source' | 'flags'>): SkipReason | undefined {
  const s = unit.source.trim();
  if (s === '') return 'empty';
  if (s.toLowerCase() === 'placeholder') return 'placeholder';
  if (unit.flags.includes('keep-as-is')) return 'keep-as-is';
  let text = unit.source;
  for (const [a, b] of protectedSpans(unit.source).reverse()) text = text.slice(0, a) + ' ' + text.slice(b);
  if (!/\p{L}/u.test(text)) return 'no-words';
  return undefined;
}

/** A row a person or DeepL still has to translate: empty, and not one of those above. */
export const needsTranslation = (unit: Pick<Unit, 'source' | 'flags' | 'status'>): boolean => unit.status === 'untranslated' && skipReason(unit) === undefined;

/** What a row is to the project's progress. A copy of the original on a skipped row is no translation. */
export type RowState = 'translated' | 'waiting' | 'kept' | 'skipped';
export function rowState(unit: Pick<Unit, 'source' | 'flags' | 'status' | 'target'>): RowState {
  const original = unit.target === '' || unit.target.trim() === unit.source.trim();
  if (original && unit.flags.includes('keep-as-is')) return 'kept';
  if (original && skipReason(unit) !== undefined) return 'skipped';
  return unit.status === 'untranslated' ? 'waiting' : 'translated';
}

/** Rows per state: "translated" of "translated and waiting" is the progress, the rest is shown apart. */
export function progressCounts(units: readonly Unit[]): Record<RowState, number> {
  const out: Record<RowState, number> = { translated: 0, waiting: 0, kept: 0, skipped: 0 };
  for (const u of units) out[rowState(u)]++;
  return out;
}

export interface FileReport {
  file: string;
  rows: number;
  /** Rows the rules skip; excluded from every other count (§6 step 2). */
  skipped: number;
  skippedBy: Record<SkipReason, number>;
  // After the run, over rows that are not skipped:
  /** Status inherited (from a base or the TM). */
  inherited: number;
  /** Status needs-review with a fuzzy flag. */
  fuzzyForReview: number;
  /** Any other translated status (edited, reviewed, needs-review without fuzzy, mt). */
  otherTranslated: number;
  untranslated: number;
  // What this run filled:
  fromBase: number;
  fromTm: number;
  fuzzy: number;
  /** Untranslated rows with a suggestion between `suggest` and `propose`. */
  suggestions: number;
  /** Bases disagreed (flag choose). */
  choose: number;
  /** Characters a machine run would bill for the untranslated rows, one row per group (§7). */
  billable: number;
}

export interface AutoprepareReport {
  files: FileReport[];
  total: Omit<FileReport, 'file'>;
  /** §6 step 4 over rows that are not skipped. */
  groups: { rows: number; groups: number; duplicateRows: number; duplicateShare: number };
  /** The same over every row, skipped ones included (how §12 measured "about 42%"). */
  groupsAllRows: { rows: number; groups: number; duplicateRows: number; duplicateShare: number };
  tmEntries: number;
}

export interface AutoprepareOptions {
  tm?: Tm;
}

export interface AutopreparePlan {
  /** Per file, the units this run changes (new objects; the project is not touched). */
  changes: Map<string, Unit[]>;
  report: AutoprepareReport;
}

const emptyReport = (file: string): FileReport => ({
  file, rows: 0, skipped: 0, skippedBy: { empty: 0, placeholder: 0, 'no-words': 0, 'keep-as-is': 0 },
  inherited: 0, fuzzyForReview: 0, otherTranslated: 0, untranslated: 0, fromBase: 0, fromTm: 0, fuzzy: 0, suggestions: 0, choose: 0, billable: 0,
});

const share = (rows: number, groups: number) => ({ rows, groups, duplicateRows: rows - groups, duplicateShare: rows === 0 ? 0 : (rows - groups) / rows });

/** Plans a run without changing the project: what would be filled, and the report. */
export function planAutoprepare(project: Project, options: AutoprepareOptions = {}): AutopreparePlan {
  const { config } = project;
  const tm = options.tm ?? buildTm(project);
  const settings = config.tmSettings;
  const changes = new Map<string, Unit[]>();
  const reports = new Map(project.files.map((f) => [f.path, emptyReport(f.path)]));

  // Group rows (not skipped) by normalized source, in file and grid order.
  const groups = new Map<string, { file: string; unit: Unit }[]>();
  const allKeys = new Set<string>();
  let allRows = 0;
  for (const file of project.files) {
    const r = reports.get(file.path)!;
    for (const u of file.units) {
      r.rows++;
      allRows++;
      allKeys.add(normalizeForMatch(u.source));
      const skip = skipReason(u);
      if (skip) {
        r.skipped++;
        r.skippedBy[skip]++;
        continue;
      }
      const k = normalizeForMatch(u.source);
      const g = groups.get(k);
      if (g) g.push({ file: file.path, unit: u });
      else groups.set(k, [{ file: file.path, unit: u }]);
    }
  }

  const put = (file: string, u: Unit) => {
    const list = changes.get(file);
    if (list) list.push(u);
    else changes.set(file, [u]);
  };
  const finalOf = new Map<Unit, Unit>();

  for (const members of groups.values()) {
    const source = members[0]!.unit.source;
    let tmTarget: { target: string } | undefined;
    let fuzzyLookup: { done: boolean; proposal?: { target: string; flags: string[] }; suggestion: boolean } = { done: false, suggestion: false };
    for (const { file, unit: u } of members) {
      if (u.target !== '' || u.status !== 'untranslated') continue;
      const r = reports.get(file)!;
      // 1. Bases, in priority order. A long text the base left in the original is not a translation.
      const texts = config.bases.map((b) => ({ name: b.name, text: u.bases[b.name] })).filter((x): x is { name: string; text: string } => !!x.text && !isLongCopy(u.source, x.text));
      if (texts.length > 0) {
        const best = texts[0]!;
        const disagree = new Set(texts.map((x) => x.text)).size > 1;
        const next: Unit = {
          ...u, target: best.text, status: 'inherited', origin: `base:${best.name}`, sourceHash: sourceHash(u.source),
          flags: disagree ? [...u.flags, 'choose'] : u.flags,
        };
        put(file, next);
        finalOf.set(u, next);
        r.fromBase++;
        if (disagree) r.choose++;
        continue;
      }
      // 2. TM exact, once per group.
      tmTarget ??= tm.exact(source) ?? { target: '' };
      if (tmTarget.target !== '') {
        const next: Unit = { ...u, target: tmTarget.target, status: 'inherited', origin: 'tm', sourceHash: sourceHash(u.source) };
        put(file, next);
        finalOf.set(u, next);
        r.fromTm++;
        continue;
      }
      // 3. TM fuzzy, batch pass, once per group.
      if (!fuzzyLookup.done) {
        const best = tm.fuzzy(source, { overlap: settings.overlapBatch, min: settings.suggest, limit: 1 })[0];
        fuzzyLookup = { done: true, suggestion: false };
        if (best) {
          if (best.score >= settings.propose && sameMarkup(best.entry.source, source)) {
            const flags = [`fuzzy:${(Math.floor(best.score * 100) / 100).toFixed(2)}`];
            if (best.numbersDiffer) flags.push('numbers-differ');
            fuzzyLookup.proposal = { target: best.entry.target, flags };
          } else fuzzyLookup.suggestion = true;
        }
      }
      if (fuzzyLookup.proposal) {
        const next: Unit = {
          ...u, target: fuzzyLookup.proposal.target, status: 'needs-review', origin: 'tm', sourceHash: sourceHash(u.source),
          flags: [...u.flags, ...fuzzyLookup.proposal.flags],
        };
        put(file, next);
        finalOf.set(u, next);
        r.fuzzy++;
      } else if (fuzzyLookup.suggestion) {
        r.suggestions++;
      }
    }
  }

  // The state after the run, and billable characters (one row per untranslated group).
  const billedGroups = new Set<string>();
  for (const file of project.files) {
    const r = reports.get(file.path)!;
    for (const orig of file.units) {
      if (skipReason(orig)) continue;
      const u = finalOf.get(orig) ?? orig;
      if (u.status === 'untranslated') {
        r.untranslated++;
        const k = normalizeForMatch(u.source);
        if (!billedGroups.has(k)) {
          billedGroups.add(k);
          r.billable += billableChars(u.source);
        }
      } else if (u.status === 'inherited') r.inherited++;
      else if (u.status === 'needs-review' && u.flags.some((f) => f === 'fuzzy' || f.startsWith('fuzzy:'))) r.fuzzyForReview++;
      else r.otherTranslated++;
    }
  }

  const files = [...reports.values()];
  const total = emptyReport('');
  for (const f of files) {
    for (const k of Object.keys(total) as (keyof FileReport)[]) {
      if (k === 'file') continue;
      if (k === 'skippedBy') for (const s of SKIP_REASONS) total.skippedBy[s] += f.skippedBy[s];
      else (total[k] as number) += f[k] as number;
    }
  }
  const { file: _, ...totalOut } = total;
  const nonSkipped = [...groups.values()].reduce((n, g) => n + g.length, 0);
  return {
    changes,
    report: {
      files,
      total: totalOut,
      groups: share(nonSkipped, groups.size),
      groupsAllRows: share(allRows, allKeys.size),
      tmEntries: tm.size,
    },
  };
}

/** Writes a plan: updates the project's units in place and saves the work files it touches. */
export async function applyAutoprepare(fs: ProjectFs, project: Project, plan: AutopreparePlan): Promise<{ files: number; rows: number }> {
  let rows = 0;
  for (const file of project.files) {
    const changed = plan.changes.get(file.path);
    if (!changed) continue;
    const byKey = new Map(changed.map((u) => [u.key, u]));
    for (const u of file.units) {
      const next = byKey.get(u.key);
      if (next && u.target === '') {
        Object.assign(u, next);
        rows++;
      }
    }
    await saveWorkFile(fs, project.config, file);
  }
  return { files: plan.changes.size, rows };
}
