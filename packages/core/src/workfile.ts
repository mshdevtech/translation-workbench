// Work file format, SPEC §4: TSV, UTF-8, LF, a header line, one row per key sorted by key,
// columns key, target, status, origin, sourceHash, note. Source text is not duplicated.
//
// Values are stored verbatim (no quoting or escaping). Game text already writes line breaks as
// the two characters `\n`, so a real tab or line break in a value is refused on write.
import { FormatError } from './adapter.ts';
import { isOrigin, isStatus, type Origin, type Status } from './model.ts';
import { assertField, assertLine, decodeUtf8, encodeUtf8, joinLines, splitLines } from './tsv.ts';

export interface WorkRow {
  key: string;
  target: string;
  status: Status;
  origin: Origin | '';
  sourceHash: string;
  note: string;
}

export const WORK_COLUMNS = ['key', 'target', 'status', 'origin', 'sourceHash', 'note'] as const;
const HEADER = WORK_COLUMNS.join('\t');

/** UTF-16 code-unit order: the same on every machine and locale. */
export function compareKeys(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

const CONFLICT_MARKER = /^(<{7}|={7}|>{7}|\|{7})( |$)/;

/**
 * Reads a work file. CRLF is accepted, because a checkout with `core.autocrlf=true` produces it;
 * `writeWorkFile` always writes LF. A leftover merge conflict marker is an error (§10).
 */
export function readWorkFile(bytes: Uint8Array): WorkRow[] {
  const { text } = decodeUtf8(bytes);
  const { lines } = splitLines(text);
  if (lines[0] !== HEADER) {
    throw new FormatError(`work file header must be "${WORK_COLUMNS.join(' ')}"`, 1);
  }
  const rows: WorkRow[] = [];
  const seen = new Set<string>();
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]!;
    const n = i + 1;
    if (CONFLICT_MARKER.test(line)) throw new FormatError('leftover merge conflict marker', n);
    const cells = line.split('\t');
    if (cells.length !== WORK_COLUMNS.length) {
      throw new FormatError(`expected ${WORK_COLUMNS.length} columns, found ${cells.length}`, n);
    }
    const [key, target, status, origin, sourceHash, note] = cells as [
      string,
      string,
      string,
      string,
      string,
      string,
    ];
    if (!isStatus(status)) throw new FormatError(`unknown status "${status}"`, n);
    if (origin !== '' && !isOrigin(origin)) throw new FormatError(`unknown origin "${origin}"`, n);
    if (seen.has(key)) throw new FormatError(`duplicate key "${key}"`, n);
    seen.add(key);
    rows.push({ key, target, status, origin, sourceHash, note });
  }
  return rows;
}

export function writeWorkFile(rows: readonly WorkRow[]): Uint8Array {
  const sorted = [...rows].sort((a, b) => compareKeys(a.key, b.key));
  const lines = [HEADER];
  for (let i = 0; i < sorted.length; i++) {
    const r = sorted[i]!;
    if (i > 0 && sorted[i - 1]!.key === r.key) throw new FormatError(`duplicate key "${r.key}"`);
    const cells = [r.key, r.target, r.status, r.origin, r.sourceHash, r.note];
    // A CR inside a value is kept (source keys can carry one); a CR ending the line is not.
    cells.forEach((c, j) => assertField(c, `work row "${r.key}", column ${WORK_COLUMNS[j]}`, true));
    const line = cells.join('\t');
    assertLine(line, 'lf', `work row "${r.key}"`);
    lines.push(line);
  }
  return encodeUtf8(joinLines(lines, 'lf', true));
}
