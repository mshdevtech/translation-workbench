// Find and replace across the project, SPEC §8 (M2c; word-form discovery in discover.ts, M2d).
//
// Matching: whole words with Unicode-aware boundaries, so any script works (letters, marks,
// digits and `_` are word characters; an apostrophe between two letters belongs to the word, as
// in `chief's`). JS `\b` is ASCII-only, so it is not used. Markup ([[...]], %n/%d, <...>, the
// literal \n, ||) is blanked out before matching: it is never matched, and it acts as a word
// boundary, so `\nchief` matches. Case: by default the find is case-insensitive and the
// replacement takes the case of each hit (chief→warlord, Chief→Warlord, CHIEF→WARLORD).
// Word forms are separate pairs. No language-specific rules.
//
// Applying is one operation: the work files it touches are snapshotted in .cache/replace/<id>/,
// and the operation is appended to .cache/replace/log.jsonl. Undo puts the snapshots back
// byte for byte, or reverts row by row where a row was edited after the replace.
import { joinPath, type ProjectFs } from './fs.ts';
import { CoreError } from './messages.ts';
import { sourceHash } from './hash.ts';
import type { Status, Unit } from './model.ts';
import { type Project, toWorkRows, workFilePath } from './project.ts';
import { compileTerms } from './terms.ts';
import { readWorkFile, type WorkRow, writeWorkFile } from './workfile.ts';

export interface ReplacePair {
  find: string;
  replace: string;
}

export interface ReplaceOptions {
  /** Match the find text exactly, and insert the replacement as typed. Default false. */
  matchCase?: boolean;
}

export interface ReplaceScope {
  /** Source file paths to search; all when omitted. */
  files?: string[];
  /** Row statuses to search; all with a target when omitted. */
  statuses?: Status[];
  /**
   * Only rows whose source text contains this term as whole words, case ignored (M4: the
   * glossary-driven replace limits itself to rows whose source has the glossary term).
   */
  sourceTerm?: string;
  /** The term belongs to these references: it is looked for in their texts, with other endings too. */
  termRefs?: string[];
}

/** A row filter for a scope: the target must be non-empty, and the row must match the scope. */
export function scopeFilter(scope: ReplaceScope = {}): { file(path: string): boolean; unit(u: Unit): boolean } {
  const files = scope.files ? new Set(scope.files) : undefined;
  const statuses = scope.statuses ? new Set(scope.statuses) : undefined;
  const term = scope.sourceTerm?.trim() ? compileTerms([{ text: scope.sourceTerm, stem: scope.termRefs !== undefined }]) : undefined;
  const hasTerm = (u: Unit) => !term || (scope.termRefs ? scope.termRefs.some((id) => term.has(u.refs[id] ?? '', 0)) : term.has(u.source, 0));
  return {
    file: (path) => !files || files.has(path),
    unit: (u) => u.target !== '' && (!statuses || statuses.has(u.status)) && hasTerm(u),
  };
}

export interface Hit {
  /** Unique within one search: file, key and offset. */
  id: string;
  file: string;
  key: string;
  start: number;
  end: number;
  match: string;
  replacement: string;
  /** Up to 40 characters of target text before and after the hit. */
  before: string;
  after: string;
  /** The whole target the hit was found in; apply skips the row if it changed since. */
  target: string;
}

// `%-` followed by a word is an escaped hyphen ("Left%-click", "25%-of"), not a code such as %-d.
// `<b>` and `</…>` are tags. In `<Empty>` or `<TAB>` the word is text the player reads: only the two
// brackets are kept as they are, so the word can be translated.
const MARKUP =
  /\[\[[^\]]*\]\]|%\+?[A-Za-z]|%-[A-Za-z](?![A-Za-z])|<(?:\/[^<>\n]*|(?:a|b|i|u|p|br|li|ul|em|strong|font|color|size|span|div|img)(?=[\s/>=])[^<>\n]*)>|<(?=[^<>\n]+>)|(?<=<[^<>\n]+)>|\\n|\|\|/g;
export const W = '\\p{L}\\p{M}\\p{N}_';
export const APOS = "'’ʼ";

/** Spans of markup that find and replace never touches. */
export function protectedSpans(text: string): [number, number][] {
  return [...text.matchAll(MARKUP)].map((m) => [m.index, m.index + m[0].length]);
}

/** Markup replaced by a non-word character of the same length, so offsets stay valid. */
export function blankMarkup(text: string): string {
  return text.replace(MARKUP, (m) => '\u0001'.repeat(m.length));
}

const hasCase = (c: string) => c.toUpperCase() !== c.toLowerCase();

/** The replacement in the case pattern of the matched text. */
export function caseLike(model: string, replacement: string): string {
  const letters = [...model].filter(hasCase);
  if (letters.length === 0 || replacement === '') return replacement;
  const upper = letters.every((c) => c === c.toUpperCase());
  const lower = letters.every((c) => c === c.toLowerCase());
  const capitalised = letters[0] === letters[0]!.toUpperCase() && letters.slice(1).every((c) => c === c.toLowerCase());
  if (upper && letters.length > 1) return replacement.toUpperCase();
  if (capitalised) return replacement[0]!.toUpperCase() + replacement.slice(1);
  if (lower) return replacement;
  return replacement;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');

export interface CompiledReplace {
  find(text: string): { start: number; end: number; match: string; replacement: string }[];
  replaceAll(text: string): string;
}

export function compileReplace(pairs: readonly ReplacePair[], options: ReplaceOptions = {}): CompiledReplace {
  const matchCase = options.matchCase ?? false;
  const norm = (s: string) => (matchCase ? s : s.toLocaleLowerCase());
  const byFind = new Map(pairs.map((p) => [norm(p.find), p]));
  const alts = [...pairs].sort((a, b) => b.find.length - a.find.length).map((p) => escape(p.find));
  const re =
    alts.length === 0
      ? undefined
      : new RegExp(`(?<![${W}])(?<![${W}][${APOS}])(?:${alts.join('|')})(?![${W}])(?![${APOS}][${W}])`, matchCase ? 'gu' : 'giu');
  const find = (text: string) => {
    if (!re) return [];
    const scan = blankMarkup(text);
    return [...scan.matchAll(re)].map((m) => {
      const match = text.slice(m.index, m.index + m[0].length);
      const pair = byFind.get(norm(match))!;
      return { start: m.index, end: m.index + m[0].length, match, replacement: matchCase ? pair.replace : caseLike(match, pair.replace) };
    });
  };
  return {
    find,
    replaceAll(text) {
      let out = text;
      for (const h of find(text).reverse()) out = out.slice(0, h.start) + h.replacement + out.slice(h.end);
      return out;
    },
  };
}

/**
 * Pairs from text, one per line: `find = replace` (also `=>`, `->`, `→`). Blank lines and lines
 * starting with # are ignored. A find may be a phrase, but not contain markup.
 */
export function parsePairs(text: string): ReplacePair[] {
  const pairs: ReplacePair[] = [];
  const seen = new Set<string>();
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) return;
    const m = /^(.*?)\s*(?:=>|->|→|=)\s*(.*)$/.exec(line);
    const find = m?.[1]?.trim() ?? '';
    if (!m || find === '') throw new CoreError('replace.pairFormat', { line: i + 1 }, `line ${i + 1}: write a pair as "find = replace"`);
    const replace = m[2]!.trim();
    if (protectedSpans(find).length > 0 || /[\t\u0001]/.test(find)) throw new CoreError('replace.markupInFind', { line: i + 1, find }, `line ${i + 1}: "${find}" contains markup, which is never replaced`);
    const k = find.toLocaleLowerCase();
    if (seen.has(k)) throw new CoreError('replace.duplicateFind', { line: i + 1, find }, `line ${i + 1}: "${find}" appears twice`);
    seen.add(k);
    pairs.push({ find, replace });
  });
  return pairs;
}

/** Every hit in target text, in file and grid order. Rows with an empty target are skipped. */
export function findHits(project: Project, pairs: readonly ReplacePair[], options: ReplaceOptions = {}, scope: ReplaceScope = {}): Hit[] {
  const c = compileReplace(pairs, options);
  const inScope = scopeFilter(scope);
  const hits: Hit[] = [];
  for (const file of project.files) {
    if (!inScope.file(file.path)) continue;
    for (const u of file.units) {
      if (!inScope.unit(u)) continue;
      for (const h of c.find(u.target)) {
        hits.push({
          id: `${file.path}\u0000${u.key}\u0000${h.start}`,
          file: file.path,
          key: u.key,
          ...h,
          before: u.target.slice(Math.max(0, h.start - 40), h.start),
          after: u.target.slice(h.end, h.end + 40),
          target: u.target,
        });
      }
    }
  }
  return hits;
}

// ---------------------------------------------------------------- apply, log, undo

export const REPLACE_DIR = '.cache/replace';
const LOG_PATH = `${REPLACE_DIR}/log.jsonl`;

export interface ReplaceChange {
  file: string;
  key: string;
  /** The work row before the replace. */
  before: WorkRow;
  /** The target after the replace. */
  after: string;
}

export interface ReplaceLogEntry {
  id: string;
  at: string;
  pairs: ReplacePair[];
  options: ReplaceOptions;
  scope: ReplaceScope;
  applied: number;
  rows: number;
  files: { file: string; work: string; existed: boolean; afterHash: string }[];
  changes: ReplaceChange[];
  undone: boolean;
}

export interface ApplyResult {
  id: string;
  applied: number;
  rows: number;
  files: number;
  skipped: { file: string; key: string; reason: string }[];
}

const decoder = new TextDecoder();
const bytesHash = (b: Uint8Array) => sourceHash(decoder.decode(b));

async function readOrNull(fs: ProjectFs, path: string): Promise<Uint8Array | null> {
  try {
    return await fs.read(path);
  } catch {
    return null;
  }
}

export async function readReplaceLog(fs: ProjectFs): Promise<ReplaceLogEntry[]> {
  const bytes = await readOrNull(fs, LOG_PATH);
  if (!bytes) return [];
  const entries: ReplaceLogEntry[] = [];
  for (const line of decoder.decode(bytes).split('\n')) {
    if (line.trim() === '') continue;
    const rec = JSON.parse(line) as ReplaceLogEntry | { undo: string };
    if ('undo' in rec) {
      const e = entries.find((x) => x.id === rec.undo);
      if (e) e.undone = true;
    } else entries.push({ ...rec, undone: false });
  }
  return entries;
}

async function appendLog(fs: ProjectFs, record: object): Promise<void> {
  const old = await readOrNull(fs, LOG_PATH);
  const line = `${JSON.stringify(record)}\n`;
  await fs.write(LOG_PATH, new TextEncoder().encode((old ? decoder.decode(old) : '') + line));
}

const toRow = (u: Unit): WorkRow => ({
  key: u.key, target: u.target, status: u.status, origin: u.origin, sourceHash: u.sourceHash, note: u.note, prevSource: u.prevSource,
  flags: u.flags.filter((f) => f !== 'source-changed'),
});

/**
 * Applies the selected hits as one operation (§8). A changed row gets the flag `bulk-replace`,
 * and a `reviewed` row becomes `edited`; other statuses, prevSource and other flags stay.
 * Updates the project's units in place and writes the touched work files.
 */
export async function applyReplace(
  fs: ProjectFs,
  project: Project,
  hits: readonly Hit[],
  meta: { pairs: ReplacePair[]; options?: ReplaceOptions; scope?: ReplaceScope; now?: Date },
): Promise<ApplyResult> {
  const at = (meta.now ?? new Date()).toISOString();
  const prior = await readReplaceLog(fs);
  const id = `${at.replace(/[-:.]/g, '')}-${prior.length + 1}`;
  const byRow = new Map<string, Hit[]>();
  for (const h of hits) {
    const k = `${h.file}\u0000${h.key}`;
    byRow.set(k, [...(byRow.get(k) ?? []), h]);
  }
  const skipped: ApplyResult['skipped'] = [];
  const changes: ReplaceChange[] = [];
  const touched = new Set<string>();
  const originals: [Unit, Pick<Unit, 'target' | 'status' | 'flags'>][] = [];
  let applied = 0;
  for (const file of project.files) {
    for (const u of file.units) {
      const rowHits = byRow.get(`${file.path}\u0000${u.key}`);
      if (!rowHits) continue;
      if (rowHits.some((h) => h.target !== u.target)) {
        skipped.push({ file: file.path, key: u.key, reason: 'stale' });
        continue;
      }
      const sorted = [...rowHits].sort((a, b) => b.start - a.start);
      let target = u.target;
      let lastStart = Infinity;
      for (const h of sorted) {
        if (h.end > lastStart) continue; // overlapping hits cannot come from one search; ignore
        target = target.slice(0, h.start) + h.replacement + target.slice(h.end);
        lastStart = h.start;
        applied++;
      }
      changes.push({ file: file.path, key: u.key, before: toRow(u), after: target });
      originals.push([u, { target: u.target, status: u.status, flags: u.flags }]);
      Object.assign(u, {
        target,
        status: u.status === 'reviewed' ? 'edited' : u.status,
        flags: u.flags.includes('bulk-replace') ? u.flags : [...u.flags, 'bulk-replace'],
      } satisfies Partial<Unit>);
      touched.add(file.path);
    }
  }

  // Serialize every touched work file before writing any. A value a work file cannot store (a tab
  // or a line break in a replacement) fails here, and nothing changes on disk or in memory.
  let outputs: { file: string; work: string; after: Uint8Array }[];
  try {
    outputs = project.files
      .filter((file) => touched.has(file.path))
      .map((file) => ({ file: file.path, work: workFilePath(project.config, file.path), after: writeWorkFile(toWorkRows(file)) }));
  } catch (e) {
    for (const [u, o] of originals) Object.assign(u, o);
    throw e;
  }
  const files: ReplaceLogEntry['files'] = [];
  for (const { file, work, after } of outputs) {
    const before = await readOrNull(fs, work);
    if (before) await fs.write(joinPath(REPLACE_DIR, id, work), before);
    await fs.write(work, after);
    files.push({ file, work, existed: before !== null, afterHash: bytesHash(after) });
  }
  const rows = changes.length;
  const entry: Omit<ReplaceLogEntry, 'undone'> = {
    id, at, pairs: meta.pairs, options: meta.options ?? {}, scope: meta.scope ?? {}, applied, rows, files, changes,
  };
  if (rows > 0) await appendLog(fs, entry);
  return { id, applied, rows, files: files.length, skipped };
}

export interface UndoResult {
  /** Work files put back byte for byte from the snapshot. */
  restoredFiles: number;
  /** Rows put back one by one, in files that changed after the replace. */
  revertedRows: number;
  conflicts: { file: string; key: string; reason: string }[];
}

/**
 * Undoes one applied replace (§8: one undoable operation). Works from the files on disk; the
 * caller reloads its project afterwards. `_project` is kept for a uniform call shape.
 */
export async function undoReplace(fs: ProjectFs, _project: Project, id: string): Promise<UndoResult> {
  const entry = (await readReplaceLog(fs)).find((e) => e.id === id);
  if (!entry) throw new CoreError('replace.unknownId', { id }, `no replace with id ${id} in the log`);
  if (entry.undone) throw new CoreError('replace.alreadyUndone', { id }, `replace ${id} is already undone`);
  const result: UndoResult = { restoredFiles: 0, revertedRows: 0, conflicts: [] };
  for (const f of entry.files) {
    const current = await readOrNull(fs, f.work);
    if (current && bytesHash(current) === f.afterHash) {
      if (f.existed) await fs.write(f.work, await fs.read(joinPath(REPLACE_DIR, id, f.work)));
      else await fs.remove(f.work);
      result.restoredFiles++;
      continue;
    }
    // The file changed after the replace: revert only rows that still hold the replaced text.
    const rows = new Map((current ? readWorkFile(current) : []).map((r) => [r.key, r]));
    for (const c of entry.changes.filter((x) => x.file === f.file)) {
      const row = rows.get(c.key);
      if (row && row.target === c.after) {
        rows.set(c.key, c.before);
        result.revertedRows++;
      } else {
        result.conflicts.push({ file: c.file, key: c.key, reason: 'editedAfter' });
      }
    }
    await fs.write(f.work, writeWorkFile([...rows.values()]));
  }
  await appendLog(fs, { undo: id, at: new Date().toISOString() });
  return result;
}
