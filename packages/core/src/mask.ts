// Masking and normalization, SPEC §6 step 3 and "Normalization for matching".
//
// Markup is the same set that find and replace protects (replace.ts): [[...]], %n/%d with an
// optional +/-, <...>, the literal two-character \n, and ||. Masking turns each span into a
// numbered tag: `<x id="n"/>` for markup, `<br id="n"/>` for \n, `<sep id="n"/>` for || (the
// title/description separator). Masked text is what a machine run would send (M5); tags are not
// billed (DECISIONS M0), so billable characters are the trimmed masked text minus tag characters.
import { protectedSpans } from './replace.ts';

export interface Masked {
  masked: string;
  /** The original markup of each tag, in order; tag id n is tags[n - 1]. */
  tags: string[];
}

const tagFor = (span: string, id: number) =>
  span === '\\n' ? `<br id="${id}"/>` : span === '||' ? `<sep id="${id}"/>` : `<x id="${id}"/>`;

export function maskMarkup(text: string): Masked {
  const tags: string[] = [];
  let masked = '';
  let at = 0;
  for (const [s, e] of protectedSpans(text)) {
    masked += text.slice(at, s);
    tags.push(text.slice(s, e));
    masked += tagFor(text.slice(s, e), tags.length);
    at = e;
  }
  return { masked: masked + text.slice(at), tags };
}

export function unmaskMarkup(masked: string, tags: readonly string[]): string {
  return masked.replace(/<(?:x|br|sep) id="(\d+)"\/>/g, (m, id: string) => tags[Number(id) - 1] ?? m);
}

/** The markup of a text, in order. */
export function markupOf(text: string): string[] {
  return protectedSpans(text).map(([s, e]) => text.slice(s, e));
}

/**
 * The key for exact matching and grouping (§6 steps 4 and 6): whitespace collapsed, ends trimmed,
 * text in lower case. Markup is kept exactly as it is, so two texts match only when their markup
 * is identical and the matched target's markup fits the row it is copied to.
 */
export function normalizeForMatch(text: string): string {
  let out = '';
  let at = 0;
  for (const [s, e] of protectedSpans(text)) {
    out += text.slice(at, s).toLocaleLowerCase() + text.slice(s, e);
    at = e;
  }
  out += text.slice(at).toLocaleLowerCase();
  return out.replace(/\s+/gu, ' ').trim();
}

/** The key for fuzzy scoring: like normalizeForMatch, but each tag counts as one character. */
export function fuzzyKey(text: string): string {
  let out = '';
  let at = 0;
  for (const [s, e] of protectedSpans(text)) {
    out += text.slice(at, s).toLocaleLowerCase() + '\u0001';
    at = e;
  }
  out += text.slice(at).toLocaleLowerCase();
  return out.replace(/\s+/gu, ' ').trim();
}

const codePoints = (s: string) => [...s].length;

/** Characters a machine run would bill for this text: trimmed masked text minus tag characters. */
export function billableChars(text: string): number {
  const { masked } = maskMarkup(text);
  const trimmed = masked.trim();
  const tagChars = (trimmed.match(/<(?:x|br|sep) id="\d+"\/>/g) ?? []).reduce((n, t) => n + t.length, 0);
  return codePoints(trimmed) - tagChars;
}
