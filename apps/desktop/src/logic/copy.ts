// Copying rows and cells as text (M8 item 6), and the rectangular cell range a drag or
// Shift+click selects. Pure: tested without a grid.

/**
 * Cells as tab-separated lines, the form spreadsheets paste. A tab or a real line break inside a
 * cell would split it, so they become a space; game text keeps its literal `\n`.
 */
export function toTsv(rows: readonly (readonly string[])[]): string {
  return rows.map((r) => r.map((c) => c.replace(/\t/g, ' ').replace(/\r\n|\r|\n/g, ' ')).join('\t')).join('\n');
}

/** A cell position: the row's index in display order and the column id. */
export interface CellPos {
  row: number;
  col: string;
}

export interface CellRange {
  anchor: CellPos;
  end: CellPos;
}

/** The rows and columns a range covers, given the columns in display order. */
export function rangeBounds(range: CellRange, columns: readonly string[]): { rows: [number, number]; cols: string[] } {
  const a = columns.indexOf(range.anchor.col);
  const b = columns.indexOf(range.end.col);
  const [c0, c1] = a <= b ? [a, b] : [b, a];
  const rows: [number, number] = range.anchor.row <= range.end.row ? [range.anchor.row, range.end.row] : [range.end.row, range.anchor.row];
  return { rows, cols: c0 < 0 ? [] : columns.slice(c0, c1 + 1) };
}

export function inRange(range: CellRange | undefined, columns: readonly string[], row: number, col: string): boolean {
  if (!range) return false;
  const b = rangeBounds(range, columns);
  return row >= b.rows[0] && row <= b.rows[1] && b.cols.includes(col);
}

/** True when the range is more than one cell. */
export const isMultiCell = (r: CellRange | undefined) => !!r && (r.anchor.row !== r.end.row || r.anchor.col !== r.end.col);
