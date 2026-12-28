// The project glossary, SPEC §4 (`glossary.tsv`: source, target, note), §6 step 8 and §8.
//
// Format: UTF-8 TSV with a header line naming the columns. `source` and `target` are required,
// `note` is optional, and the columns may come in any order; other columns are ignored. Blank
// lines and lines starting with # are skipped. A source term may appear once (case is ignored).
//
// Matching (terms.ts): a source term is found as whole words in the source text, ignoring case.
// Its target counts as present when every word of the glossary target occurs in the target text,
// allowing inflected endings (stem matching), so "Province" → "Provincia" is satisfied by
// "provincias". This is a heuristic without a dictionary; the rule it feeds is a warning.
import { FormatError } from './adapter.ts';
import { wordsIn } from './discover.ts';
import { compileTerms, type TermMatcher } from './terms.ts';

export const GLOSSARY_FILE = 'glossary.tsv';

export interface GlossaryEntry {
  source: string;
  target: string;
  note: string;
  /** Line in glossary.tsv, from 1. */
  line: number;
}

export function parseGlossary(text: string): GlossaryEntry[] {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  let header: string[] | undefined;
  let col = { source: -1, target: -1, note: -1 };
  const entries: GlossaryEntry[] = [];
  const seen = new Map<string, number>();
  lines.forEach((raw, i) => {
    const line = i + 1;
    if (raw.trim() === '' || raw.startsWith('#')) return;
    const cells = raw.split('\t');
    if (!header) {
      header = cells.map((c) => c.trim().toLowerCase());
      col = { source: header.indexOf('source'), target: header.indexOf('target'), note: header.indexOf('note') };
      if (col.source < 0 || col.target < 0) {
        throw new FormatError('glossary.header', { found: cells.join(' ') }, `the header must name the columns source and target, found "${cells.join(' ')}"`, line);
      }
      return;
    }
    const source = (cells[col.source] ?? '').trim();
    const target = (cells[col.target] ?? '').trim();
    if (source === '' || target === '') {
      throw new FormatError('glossary.emptyTerm', {}, 'source and target must not be empty', line);
    }
    const k = source.toLocaleLowerCase();
    const first = seen.get(k);
    if (first !== undefined) {
      throw new FormatError('glossary.duplicate', { term: source, first }, `"${source}" is already on line ${first}`, line);
    }
    seen.set(k, line);
    entries.push({ source, target, note: col.note >= 0 ? (cells[col.note] ?? '').trim() : '', line });
  });
  return entries;
}

/** One change to the list: a new term, new text for the term on a line, or its removal. */
export type GlossaryEdit = { line?: number | undefined; entry: { source: string; target: string; note: string } } | { remove: number };

const HEADER = 'source\ttarget\tnote';
const oneLine = (s: string) => s.replace(/\s+/gu, ' ').trim();

/**
 * glossary.tsv with one change. Every other line stays as it is, with its comments, extra columns
 * and column order. The result is checked, so an empty or repeated term is refused, not written.
 */
export function editGlossary(text: string, edit: GlossaryEdit): string {
  const nl = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  while (lines.length > 0 && lines.at(-1)!.trim() === '') lines.pop();
  let head = lines.findIndex((l) => l.replace(/^\uFEFF/, '').trim() !== '' && !l.startsWith('#'));
  if (head < 0) {
    head = lines.length;
    lines.push(HEADER);
  }
  if ('remove' in edit) lines.splice(edit.remove - 1, 1);
  else {
    const e = { source: oneLine(edit.entry.source), target: oneLine(edit.entry.target), note: oneLine(edit.entry.note) };
    if (e.source.startsWith('#')) throw new FormatError('glossary.comment', {}, 'a term cannot start with #');
    let names = lines[head]!.replace(/^\uFEFF/, '').split('\t').map((c) => c.trim().toLowerCase());
    if (!names.includes('note') && e.note !== '') {
      lines[head] += '\tnote';
      names = [...names, 'note'];
    }
    const cells = edit.line === undefined ? [] : lines[edit.line - 1]!.split('\t');
    const row = names.map((n, i) => (n === 'source' || n === 'target' || n === 'note' ? e[n] : (cells[i] ?? ''))).join('\t');
    if (edit.line === undefined) lines.push(row);
    else lines[edit.line - 1] = row;
  }
  const out = lines.join(nl) + nl;
  parseGlossary(out);
  return out;
}

export interface GlossaryHit {
  start: number;
  end: number;
  entry: GlossaryEntry;
}

/** Glossary lookups for QA and highlighting. */
export class Glossary {
  readonly entries: readonly GlossaryEntry[];
  private readonly sources: TermMatcher;
  private readonly targets: TermMatcher;
  private readonly index: Map<GlossaryEntry, number>;

  constructor(entries: readonly GlossaryEntry[]) {
    this.entries = entries;
    this.index = new Map(entries.map((e, i) => [e, i]));
    this.sources = compileTerms(entries.map((e) => ({ text: e.source, stem: false })));
    this.targets = compileTerms(entries.map((e) => ({ text: e.target, stem: true })));
  }

  /** Glossary source terms in a source text. */
  sourceHits(source: string): GlossaryHit[] {
    return this.sources.find(source).map((s) => ({ start: s.start, end: s.end, entry: this.entries[s.term]! }));
  }

  /** The distinct entries whose source term occurs in the text. */
  entriesIn(source: string): GlossaryEntry[] {
    return [...new Set(this.sourceHits(source).map((h) => h.entry))];
  }

  /** True when the entry's target term occurs in the text (inflected endings allowed). */
  hasTarget(entry: GlossaryEntry, target: string): boolean {
    return this.targets.has(target, this.index.get(entry) ?? -1);
  }

  /** Glossary target terms in a target text, limited to the given entries (for highlighting). */
  targetHits(target: string, only?: readonly GlossaryEntry[]): GlossaryHit[] {
    const allowed = only ? new Set(only) : undefined;
    return this.targets
      .find(target)
      .map((s) => ({ start: s.start, end: s.end, entry: this.entries[s.term]! }))
      .filter((h) => !allowed || allowed.has(h.entry));
  }

  /** §6 step 8: entries whose source term occurs in the source and whose target does not occur in the target. */
  missing(source: string, target: string): GlossaryEntry[] {
    return this.entriesIn(source).filter((e) => !this.hasTarget(e, target));
  }

  /** Whether the source text contains this source term (exact words, case ignored). */
  sourceHas(entry: GlossaryEntry, source: string): boolean {
    return this.sources.has(source, this.index.get(entry) ?? -1);
  }
}

/**
 * Words that may be the rendering a glossary-driven replace should change (M4): frequent in the
 * target text of rows whose source has the term but whose target lacks the glossary target, and
 * rare in other rows. Score: (rows with the word among those rows / all rows with the word) ×
 * ln(1 + rows with the word among those rows). Words shorter than 3 characters or without a
 * letter, and rows whose target is a copy of the source, are left out.
 * A suggestion only; the user picks the word.
 */
export function renderingCandidates(
  project: { files: { units: { source: string; target: string }[] }[] },
  glossary: Glossary,
  entry: GlossaryEntry,
  limit = 8,
): { word: string; rows: number }[] {
  const inMissing = new Map<string, number>();
  for (const f of project.files) {
    for (const u of f.units) {
      if (u.target === '' || u.target === u.source || !glossary.sourceHas(entry, u.source) || glossary.hasTarget(entry, u.target)) continue;
      for (const w of new Set(wordsIn(u.target).map((x) => x.text.toLocaleLowerCase()))) {
        if ([...w].length >= 3 && /\p{L}/u.test(w)) inMissing.set(w, (inMissing.get(w) ?? 0) + 1);
      }
    }
  }
  if (inMissing.size === 0) return [];
  const everywhere = new Map<string, number>();
  for (const f of project.files) {
    for (const u of f.units) {
      if (u.target === '') continue;
      for (const w of new Set(wordsIn(u.target).map((x) => x.text.toLocaleLowerCase()))) {
        if (inMissing.has(w)) everywhere.set(w, (everywhere.get(w) ?? 0) + 1);
      }
    }
  }
  return [...inMissing]
    .map(([word, m]) => ({ word, rows: m, score: (m / (everywhere.get(word) ?? m)) * Math.log(1 + m) }))
    .sort((a, b) => b.score - a.score || b.rows - a.rows || (a.word < b.word ? -1 : 1))
    .slice(0, limit)
    .map(({ word, rows }) => ({ word, rows }));
}
