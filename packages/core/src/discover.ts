// Word-form discovery for find and replace, SPEC §8 (M2d).
//
// The user types one word. The stem is that word without its last characters (adjustable). Every
// distinct word in the target text that starts with the stem is listed with its counts, the case
// variants seen, and a few example contexts. There is no dictionary:
// forms by the endings of a language pack are marked as sure (inflect.ts), and
// the user ticks the forms that belong to the word and types a replacement for each; the result
// is a list of pairs for the M2c preview, apply, log and undo.
//
// Words are cut with the same rule as M2c matching (Unicode letters, marks, digits and `_`, plus
// an apostrophe between two letters), and markup is skipped, so discovery and replace agree on
// what a word is. Example: for "chief" with the default stem "chie", the list can hold chief,
// chiefs, chief's, chiefdom and chieftain; "mischief" is not listed (the stem is not at its start).
import { formsOf, type Inflection } from './inflect.ts';
import type { Project } from './project.ts';
import { blankMarkup, type ReplaceScope, scopeFilter } from './replace.ts';

const WORD = /[\p{L}\p{M}\p{N}_]+(?:['’ʼ][\p{L}\p{M}\p{N}_]+)*/gu;

/** The words of a target text outside markup, with their offsets. */
export function wordsIn(text: string): { start: number; end: number; text: string }[] {
  const scan = blankMarkup(text);
  return [...scan.matchAll(WORD)].map((m) => ({ start: m.index, end: m.index + m[0].length, text: text.slice(m.index, m.index + m[0].length) }));
}

/** Default stem: the word without its last character, but at least 3 characters (or the whole word if shorter). */
export function defaultStemLength(word: string): number {
  const n = [...word].length;
  return n <= 3 ? n : Math.max(3, n - 1);
}

export interface FormExample {
  file: string;
  key: string;
  before: string;
  match: string;
  after: string;
}

export interface WordForm {
  /** The form in lower case; find is case-insensitive by default. */
  form: string;
  /** Occurrences in the searched targets. */
  count: number;
  /** Rows that contain it. */
  rows: number;
  /** How it is written, with counts (e.g. chief, Chief, CHIEF). */
  variants: Record<string, number>;
  examples: FormExample[];
  /** Looks like a form of the word itself, not only a word with the same beginning (inflect.ts). */
  sure: boolean;
}

export interface Discovery {
  stem: string;
  forms: WordForm[];
}

/**
 * Every distinct word that starts with the stem of `word`, and its forms by the endings of the
 * language, most frequent first. Same scope rules
 * as findHits: rows with an empty target are skipped; keys are never searched.
 */
export function discoverForms(
  project: Project,
  word: string,
  options: { stemLength?: number; scope?: ReplaceScope; maxExamples?: number; inflection?: Inflection | undefined } = {},
): Discovery {
  const chars = [...word.trim()];
  const len = Math.min(chars.length, Math.max(1, options.stemLength ?? defaultStemLength(word.trim())));
  const stem = chars.slice(0, len).join('');
  const stemLower = stem.toLocaleLowerCase();
  const maxExamples = options.maxExamples ?? 3;
  const inScope = scopeFilter(options.scope);
  const byForm = new Map<string, WordForm & { lastRow: string }>();
  const isForm = formsOf(word, options.inflection);
  /** Undefined for a word that does not belong in the list. */
  const seen = new Map<string, boolean | undefined>();
  if (stem === '') return { stem, forms: [] };
  for (const file of project.files) {
    if (!inScope.file(file.path)) continue;
    for (const u of file.units) {
      if (!inScope.unit(u)) continue;
      for (const w of wordsIn(u.target)) {
        const lower = w.text.toLocaleLowerCase();
        if (!seen.has(lower)) seen.set(lower, isForm(lower) || (lower.startsWith(stemLower) ? false : undefined));
        const sure = seen.get(lower);
        if (sure === undefined) continue;
        let f = byForm.get(lower);
        if (!f) byForm.set(lower, (f = { form: lower, count: 0, rows: 0, variants: {}, examples: [], sure, lastRow: '' }));
        f.count++;
        f.variants[w.text] = (f.variants[w.text] ?? 0) + 1;
        const rowId = `${file.path}\u0000${u.key}`;
        if (f.lastRow !== rowId) {
          f.rows++;
          f.lastRow = rowId;
        }
        if (f.examples.length < maxExamples) {
          f.examples.push({
            file: file.path,
            key: u.key,
            before: u.target.slice(Math.max(0, w.start - 40), w.start),
            match: w.text,
            after: u.target.slice(w.end, w.end + 40),
          });
        }
      }
    }
  }
  const forms = [...byForm.values()]
    .map(({ lastRow: _, ...f }) => f)
    .sort((a, b) => b.count - a.count || (a.form < b.form ? -1 : a.form > b.form ? 1 : 0));
  return { stem, forms };
}

/**
 * A starting point for a form's replacement: when the form starts with the typed word, keep its
 * ending after the replacement word (chiefs → warlords, chief's → warlord's). Otherwise empty,
 * for the user to type. Plain string work, no language rules; the user checks every suggestion.
 */
export function suggestReplacement(word: string, replacement: string, form: string): string {
  if (replacement === '') return '';
  const w = word.toLocaleLowerCase();
  const f = form.toLocaleLowerCase();
  if (!f.startsWith(w)) return '';
  return replacement + form.slice(word.length);
}
