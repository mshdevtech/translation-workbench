// Term matching for the glossary and forbidden words (SPEC §6 step 8, §9; M4).
//
// A term is one word or a phrase. It is found as whole words, with the same Unicode-aware word
// boundaries as find and replace (replace.ts): letters, marks, digits and `_` are word
// characters, and an apostrophe between two letters belongs to the word. Markup is blanked out
// first, so it is never matched and acts as a boundary. Matching ignores case. Words of a phrase
// may be separated by any run of whitespace.
//
// Two modes, both language-neutral:
//  - exact: each word must match in full (glossary source terms);
//  - stem: a word of 3 or more characters may continue after its stem, which is the word
//    without its last 2 characters, but at least 3 characters (target terms and forbidden words,
//    so inflected forms are found: "Province" with stem "Provin" also finds "provinces", and
//    "men" also finds "menial"). Words of 1 or 2 characters always match exactly.
// No dictionary is used, so stem matching is a heuristic; it only raises warnings, or errors the
// user can switch off per word with `exact`.
import { APOS, blankMarkup, W } from './replace.ts';

export interface TermSpan {
  start: number;
  end: number;
  /** Index of the matched term in the list the matcher was built from. */
  term: number;
}

export interface TermMatcher {
  /** Every match in the text, left to right, without overlaps (longest term first at a position). */
  find(text: string): TermSpan[];
  /** True when the text contains this term. */
  has(text: string, term: number): boolean;
}

/** The stem of a word for stem matching: without its last 2 characters, at least 3. */
export function stemOf(word: string): string {
  const chars = [...word];
  return chars.length <= 3 ? word : chars.slice(0, Math.max(3, chars.length - 2)).join('');
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');
// Built on first use: replace.ts imports this module too, so its constants are not read at load.
const WORD_TAIL = () => `(?:[${W}]|[${APOS}](?=[${W}]))*`;
const BEFORE = () => `(?<![${W}])(?<![${W}][${APOS}])`;
const AFTER = () => `(?![${W}])(?![${APOS}][${W}])`;

/** The words of a term, split on whitespace. */
export const termWords = (term: string): string[] => term.trim().split(/\s+/u).filter((w) => w !== '');

function termPattern(term: string, stem: boolean): string {
  return termWords(term)
    .map((w) => (stem && [...w].length >= 3 ? escape(stemOf(w)) + WORD_TAIL() : escape(w)))
    .join('\\s+');
}

export interface TermSpec {
  text: string;
  /** Stem matching for this term (see the header). */
  stem: boolean;
}

export function compileTerms(terms: readonly TermSpec[]): TermMatcher {
  const usable = terms.map((t, i) => ({ ...t, i, words: termWords(t.text) })).filter((t) => t.words.length > 0);
  // Longest term first, so "Public order" wins over "Public" at the same position.
  const ordered = [...usable].sort((a, b) => b.text.length - a.text.length);
  const single = new Map<number, RegExp>();
  const combined =
    ordered.length === 0
      ? undefined
      : new RegExp(`${BEFORE()}(?:${ordered.map((t) => `(${termPattern(t.text, t.stem)})`).join('|')})${AFTER()}`, 'giu');
  return {
    find(text) {
      if (!combined) return [];
      const scan = blankMarkup(text);
      const out: TermSpan[] = [];
      for (const m of scan.matchAll(combined)) {
        const g = m.slice(1).findIndex((x) => x !== undefined);
        out.push({ start: m.index, end: m.index + m[0].length, term: ordered[g]!.i });
      }
      return out;
    },
    has(text, term) {
      const t = terms[term];
      if (!t || termWords(t.text).length === 0) return false;
      let re = single.get(term);
      if (!re) single.set(term, (re = new RegExp(`${BEFORE()}${termPattern(t.text, t.stem)}${AFTER()}`, 'iu')));
      return re.test(blankMarkup(text));
    },
  };
}
