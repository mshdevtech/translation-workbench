// Cutting a text into pieces for display (M9): glossary hits, QA marks and source changes may
// overlap, so the text is cut at every border and each piece knows what covers it.

export interface Range {
  start: number;
  end: number;
}

export interface Piece<A extends Range, B extends Range> extends Range {
  a?: A;
  b?: B;
}

/**
 * Ranges in game text (a line break is the two characters `\\n`) as ranges in the editor's box,
 * where it is one real line break. `text` is what the box holds.
 */
export function toBox<R extends Range>(text: string, ranges: readonly R[]): R[] {
  if (ranges.length === 0) return [];
  const at: number[] = []; // game offset → box offset
  for (let i = 0; i < text.length; i++) {
    at.push(i);
    if (text[i] === '\n') at.push(i);
  }
  at.push(text.length);
  return ranges.map((r) => ({ ...r, start: at[r.start] ?? text.length, end: at[r.end] ?? text.length }));
}

/** The text's pieces from start to end; ranges past the end or empty ones are ignored. */
export function cut<A extends Range, B extends Range>(length: number, as: readonly A[], bs: readonly B[]): Piece<A, B>[] {
  const at = new Set([0, length]);
  for (const r of [...as, ...bs]) if (r.start < r.end) for (const x of [r.start, r.end]) if (x > 0 && x < length) at.add(x);
  const points = [...at].sort((x, y) => x - y);
  const out: Piece<A, B>[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const [start, end] = [points[i]!, points[i + 1]!];
    const over = <R extends Range>(r: R) => r.start <= start && r.end >= end;
    const a = as.find(over);
    const b = bs.find(over);
    out.push({ start, end, ...(a && { a }), ...(b && { b }) });
  }
  return out;
}
