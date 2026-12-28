// The file list (§8 "Navigation and layout", M7 items 3 and 8): which files need work, the filter
// and search, and the kind of file (text tables or Lua scripts). Pure: tested without a UI.
import { flagName, needsTranslation, progressCounts, rowState, type ProjectFile, type QaIssue, type Status, type Unit } from '@tw/core';

export type FileKind = 'text' | 'lua';
export const FILE_KINDS: readonly FileKind[] = ['text', 'lua'];
/** Which files the list shows: with rows to translate, with any work (default), with flags or QA findings, or all. */
export type FileFilter = 'untranslated' | 'needs-work' | 'flagged' | 'all';
export const FILE_FILTERS: readonly FileFilter[] = ['untranslated', 'needs-work', 'flagged', 'all'];

/** The status shown for a row. A row that needs no translation says so instead of its stored status. */
export type ShownStatus = Status | 'kept' | 'skipped';
export function shownStatus(u: Unit): ShownStatus {
  const s = rowState(u);
  return s === 'kept' || s === 'skipped' ? s : u.status;
}

export interface RowProgress {
  /** Rows that need a translation: translated or still waiting. */
  total: number;
  translated: number;
  /** Left in the original on purpose, and rows with nothing to translate: apart from the progress. */
  kept: number;
  skipped: number;
}
export function progressOf(f: Pick<ProjectFile, 'units'>): RowProgress {
  const { translated, waiting, kept, skipped } = progressCounts(f.units);
  return { total: translated + waiting, translated, kept, skipped };
}

export const kindOf = (f: Pick<ProjectFile, 'adapter'>): FileKind => (f.adapter.id === 'lua' ? 'lua' : 'text');

/** The file to open for "to translate": the open one while it has rows left, else the first that has; undefined when none has. */
export function fileToTranslate(files: readonly ProjectFile[], kind: FileKind, selected: string | undefined): string | undefined {
  const waiting = files.filter((f) => kindOf(f) === kind && f.units.some(needsTranslation));
  return (waiting.find((f) => f.path === selected) ?? waiting[0])?.path;
}

export interface FileStats {
  total: number;
  translated: number;
  /** Untranslated rows a person has to translate (not placeholders, not marked keep-as-is). */
  untranslated: number;
  review: number;
  mt: number;
  /** Rows with a QA finding or a flag (fuzzy, choose, bulk-replace, source changes…). */
  flagged: number;
  /** A file with no text rows (0/0), such as a Lua script with only code. */
  empty: boolean;
  needsWork: boolean;
}

/** Flags that need no attention: the translator's own decisions (keep-as-is, an accepted QA finding or difference). */
const QUIET_FLAGS = new Set(['keep-as-is', 'qa-ok', 'consistent-ok']);

/** A row that needs a look: a QA finding or a flag that is not the translator's own decision (Alt+Down stops here). */
export function rowFlagged(u: Unit, issues: readonly QaIssue[]): boolean {
  return issues.length > 0 || u.flags.some((x) => !QUIET_FLAGS.has(flagName(x)));
}

/**
 * The index of the next row (step 1) or previous row (step -1) after `from` that passes `test`,
 * wrapping round the end; -1 when none does. `from` -1 starts before the first row.
 */
export function nextMatch(count: number, from: number, step: 1 | -1, test: (i: number) => boolean): number {
  if (count === 0) return -1;
  let i = from < 0 ? (step === 1 ? -1 : count) : from;
  for (let n = 0; n < count; n++) {
    i = (i + step + count) % count;
    if (test(i)) return i;
  }
  return -1;
}

export function fileStats(f: ProjectFile, issuesOf: (u: Unit) => readonly QaIssue[]): FileStats {
  let translated = 0;
  let untranslated = 0;
  let review = 0;
  let mt = 0;
  let flagged = 0;
  for (const u of f.units) {
    if (needsTranslation(u)) untranslated++;
    else if (u.status !== 'untranslated') translated++;
    if (u.status === 'needs-review') review++;
    if (u.status === 'mt') mt++;
    if (rowFlagged(u, issuesOf(u))) flagged++;
  }
  const total = f.units.length;
  return { total, translated, untranslated, review, mt, flagged, empty: total === 0, needsWork: untranslated + review + mt + flagged > 0 };
}

export interface FileQuery {
  kind: FileKind;
  filter: FileFilter;
  /** Show files with no text rows (0/0). Never shown by default. */
  showEmpty: boolean;
  /** Part of the path, any case. */
  search: string;
}

export function filterFiles<F extends ProjectFile>(files: readonly F[], q: FileQuery, stats: (f: F) => FileStats): F[] {
  const s = q.search.trim().toLowerCase();
  return files.filter((f) => {
    if (kindOf(f) !== q.kind) return false;
    if (s && !f.path.toLowerCase().includes(s)) return false;
    const st = stats(f);
    if (st.empty) return q.showEmpty && q.filter === 'all';
    if (q.filter === 'untranslated') return st.untranslated > 0;
    if (q.filter === 'needs-work') return st.needsWork;
    if (q.filter === 'flagged') return st.flagged > 0;
    return true;
  });
}

/** Files with text rows, per kind: the counts on the Text tables | Lua scripts selector. */
export function kindCounts(files: readonly ProjectFile[]): Record<FileKind, number> {
  const out: Record<FileKind, number> = { text: 0, lua: 0 };
  for (const f of files) if (f.units.length > 0) out[kindOf(f)]++;
  return out;
}

/** The kind to show first: text tables when the project has any, else Lua scripts. */
export function defaultKind(files: readonly ProjectFile[]): FileKind {
  const c = kindCounts(files);
  return c.text > 0 || c.lua === 0 ? 'text' : 'lua';
}
