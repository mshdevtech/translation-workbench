// Long texts in a small space: the part where two translations differ, and the same place in the
// original. Texts of one row have the same sentences in the same order far more often than not, so
// the place is found by the sentence's number; otherwise by how far into the text it is.
import { wordDiff } from './diff.ts';

export interface TextRange {
  start: number;
  end: number;
}

/** The parts of `text` that `than` does not have. A part left out is an empty range at its place. */
export function differingRanges(than: string, text: string): TextRange[] {
  const out: TextRange[] = [];
  let at = 0;
  for (const p of wordDiff(than, text)) {
    if (p.op === 'del') {
      if (out.at(-1)?.end !== at) out.push({ start: at, end: at });
      continue;
    }
    const end = at + p.text.length;
    if (p.op === 'add') {
      const last = out.at(-1);
      if (last?.end === at) last.end = end;
      else out.push({ start: at, end });
    }
    at = end;
  }
  return out;
}

// A sentence ends at its mark, at a line break (the code \n too) or at the bars between a title and its text.
const SENTENCE_END = /[.!?…]+["»”’)]*\s+|(?:\\n|\r?\n|\|\|)+\s*/gu;

export function sentenceRanges(text: string): TextRange[] {
  const out: TextRange[] = [];
  let start = 0;
  const add = (end: number) => {
    if (text.slice(start, end).trim() !== '') out.push({ start, end });
    start = end;
  };
  for (const m of text.matchAll(SENTENCE_END)) add(m.index + m[0].length);
  add(text.length);
  return out;
}

const touches = (s: TextRange, r: TextRange) => s.start <= r.start ? r.start < s.end : s.start < r.end;

/** The place in `other` that says what `range` says in `text`. */
export function samePlace(text: string, range: TextRange, other: string): TextRange {
  const a = sentenceRanges(text);
  const b = sentenceRanges(other);
  const hit = a.flatMap((s, i) => (touches(s, range) ? [i] : []));
  if (a.length === b.length && hit.length > 0) return { start: b[hit[0]!]!.start, end: b[hit.at(-1)!]!.end };
  const scale = other.length / Math.max(1, text.length);
  return { start: Math.floor(range.start * scale), end: Math.min(other.length, Math.ceil(range.end * scale)) };
}

/** About `max` characters of the text around a place, cut between words. The whole text when it is not longer. */
export function excerptAround(text: string, range: TextRange, max: number): TextRange {
  if (text.length <= max) return { start: 0, end: text.length };
  // A place longer than the room shows its beginning.
  const room = Math.max(0, max - (range.end - range.start));
  let start = Math.max(0, Math.min(range.start - Math.floor(room / 2), text.length - max));
  let end = Math.min(text.length, start + max);
  if (start > 0) {
    const space = text.slice(start, range.start).search(/\s/);
    if (space >= 0) start += space + 1;
  }
  if (end < text.length) {
    const space = text.lastIndexOf(' ', end);
    if (space > Math.min(range.end, end - 40)) end = space;
  }
  return { start, end };
}
