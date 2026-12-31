// The project glossary, SPEC §4 (`glossary.tsv`: source, target, note), §6 step 8 and §8.
//
// Format: UTF-8 TSV with a header line naming the columns. `source` and `target` are required,
// `note` and `lang` are optional, and the columns may come in any order; other columns are ignored.
// Blank lines and lines starting with # are skipped. A source term may appear once per language
// (case is ignored). `lang` is the language of the term: empty means the original; the language of a
// reference means that the term is looked for in the row's references in that language.
//
// Matching (terms.ts): a source term is found as whole words in the source text, ignoring case. A
// term of a reference may have other endings there, as a target may: a reference is often in a
// language that inflects, and its term is not written for the English original.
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
  /** Language of the term when it is not the original's: that of a reference. */
  lang?: string;
  /** Line in glossary.tsv, from 1. */
  line: number;
}

export function parseGlossary(text: string): GlossaryEntry[] {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  let header: string[] | undefined;
  let col = { source: -1, target: -1, note: -1, lang: -1 };
  const entries: GlossaryEntry[] = [];
  const seen = new Map<string, number>();
  lines.forEach((raw, i) => {
    const line = i + 1;
    if (raw.trim() === '' || raw.startsWith('#')) return;
    const cells = raw.split('\t');
    if (!header) {
      header = cells.map((c) => c.trim().toLowerCase());
      col = { source: header.indexOf('source'), target: header.indexOf('target'), note: header.indexOf('note'), lang: header.indexOf('lang') };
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
    const lang = col.lang >= 0 ? (cells[col.lang] ?? '').trim() : '';
    const k = `${lang.toLowerCase()}\t${source.toLocaleLowerCase()}`;
    const first = seen.get(k);
    if (first !== undefined) {
      throw new FormatError('glossary.duplicate', { term: source, first }, `"${source}" is already on line ${first}`, line);
    }
    seen.set(k, line);
    entries.push({ source, target, note: col.note >= 0 ? (cells[col.note] ?? '').trim() : '', ...(lang && { lang }), line });
  });
  return entries;
}

/** One change to the list: a new term, new text for the term on a line, or its removal. Without `lang` a changed term keeps the one it has. */
export type GlossaryEdit = { line?: number | undefined; entry: { source: string; target: string; note: string; lang?: string | undefined } } | { remove: number };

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
    const lang = edit.entry.lang === undefined ? undefined : oneLine(edit.entry.lang);
    for (const [name, value] of [['note', e.note], ['lang', lang]] as const) {
      if (names.includes(name) || !value) continue;
      lines[head] += `\t${name}`;
      names = [...names, name];
    }
    const cells = edit.line === undefined ? [] : lines[edit.line - 1]!.split('\t');
    const row = names.map((n, i) => (n === 'source' || n === 'target' || n === 'note' ? e[n] : n === 'lang' && lang !== undefined ? lang : (cells[i] ?? ''))).join('\t');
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

/** The texts of a row a term may be in. A plain string is the original alone. */
export type TermTexts = string | { source: string; refs?: Readonly<Record<string, string>> | undefined };

/** The languages of a project, as project.yaml names them. */
export interface GlossaryLanguages {
  source: string;
  reference: readonly { id: string; lang: string }[];
}

/** The key of the terms of the original. */
const ORIGINAL = '';

/** Glossary lookups for QA and highlighting. */
export class Glossary {
  readonly entries: readonly GlossaryEntry[];
  /** The terms of each language, with their place in its matcher. */
  private readonly byLang = new Map<string, { entries: GlossaryEntry[]; matcher: TermMatcher }>();
  private readonly targets: TermMatcher;
  private readonly index: Map<GlossaryEntry, number>;
  private readonly languages: GlossaryLanguages;

  constructor(entries: readonly GlossaryEntry[], languages: GlossaryLanguages = { source: '', reference: [] }) {
    this.entries = entries;
    this.languages = languages;
    this.index = new Map(entries.map((e, i) => [e, i]));
    this.targets = compileTerms(entries.map((e) => ({ text: e.target, stem: true })));
    for (const lang of new Set(entries.map((e) => this.langOf(e)))) {
      const own = entries.filter((e) => this.langOf(e) === lang);
      this.byLang.set(lang, { entries: own, matcher: compileTerms(own.map((e) => ({ text: e.source, stem: lang !== ORIGINAL }))) });
    }
  }

  private langOf(entry: GlossaryEntry): string {
    const lang = (entry.lang ?? '').toLowerCase();
    return lang === this.languages.source.toLowerCase() ? ORIGINAL : lang;
  }

  /** The references a term is looked for in; undefined for a term of the original. */
  refsOf(entry: GlossaryEntry): string[] | undefined {
    const lang = this.langOf(entry);
    return lang === ORIGINAL ? undefined : this.languages.reference.filter((r) => r.lang.toLowerCase() === lang).map((r) => r.id);
  }

  private hits(lang: string, text: string): GlossaryHit[] {
    const own = this.byLang.get(lang);
    return own && text !== '' ? own.matcher.find(text).map((s) => ({ start: s.start, end: s.end, entry: own.entries[s.term]! })) : [];
  }

  /** Glossary source terms in a source text. */
  sourceHits(source: string): GlossaryHit[] {
    return this.hits(ORIGINAL, source);
  }

  /** Terms in the language of this reference, in its text. */
  refHits(id: string, text: string): GlossaryHit[] {
    const lang = this.languages.reference.find((r) => r.id === id)?.lang.toLowerCase();
    // A reference in the language of the original has no terms of its own.
    return lang === undefined || lang === this.languages.source.toLowerCase() ? [] : this.hits(lang, text);
  }

  /** The distinct entries whose term occurs in the original or in a reference in its language. */
  entriesIn(row: TermTexts): GlossaryEntry[] {
    if (typeof row === 'string') return [...new Set(this.sourceHits(row).map((h) => h.entry))];
    const hits = this.sourceHits(row.source);
    // Most projects have terms of the original only.
    if (this.byLang.size > (this.byLang.has(ORIGINAL) ? 1 : 0)) for (const r of this.languages.reference) hits.push(...this.refHits(r.id, row.refs?.[r.id] ?? ''));
    return [...new Set(hits.map((h) => h.entry))];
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

  /** §6 step 8: entries whose term occurs in the row and whose target does not occur in the target. */
  missing(row: TermTexts, target: string): GlossaryEntry[] {
    return this.entriesIn(row).filter((e) => !this.hasTarget(e, target));
  }

  /** Whether the row contains this term (case ignored). */
  sourceHas(entry: GlossaryEntry, row: TermTexts): boolean {
    const own = this.byLang.get(this.langOf(entry));
    const at = own?.entries.indexOf(entry) ?? -1;
    if (!own || at < 0) return false;
    const { source, refs } = typeof row === 'string' ? { source: row, refs: undefined } : row;
    const ids = this.refsOf(entry);
    return ids ? ids.some((id) => own.matcher.has(refs?.[id] ?? '', at)) : own.matcher.has(source, at);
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
  project: { files: { units: { source: string; target: string; refs?: Readonly<Record<string, string>> }[] }[] },
  glossary: Glossary,
  entry: GlossaryEntry,
  limit = 8,
): { word: string; rows: number }[] {
  const inMissing = new Map<string, number>();
  for (const f of project.files) {
    for (const u of f.units) {
      if (u.target === '' || u.target === u.source || !glossary.sourceHas(entry, u) || glossary.hasTarget(entry, u.target)) continue;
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
