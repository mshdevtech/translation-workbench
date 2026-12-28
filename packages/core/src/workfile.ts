// Work file format, SPEC §4: TSV, UTF-8, LF, a header line, one row per key sorted by key,
// columns key, target, status, origin, sourceHash, note, prevSource, flags. Source text is not
// duplicated (prevSource holds only the previous text of a row whose source changed).
//
// Values are stored verbatim (no quoting or escaping). Game text already writes line breaks as
// the two characters `\n`, so a real tab or line break in a value is refused on write. Flags are
// the exception: their values are percent-encoded for space, %, tab, CR and LF (DECISIONS M2b).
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
  /** Source text before the last update changed it; empty otherwise (§4). */
  prevSource: string;
  /** Stored pipeline flags, each `name` or `name:value` (§4). */
  flags: string[];
}

export const WORK_COLUMNS = ['key', 'target', 'status', 'origin', 'sourceHash', 'note', 'prevSource', 'flags'] as const;
const HEADER = WORK_COLUMNS.join('\t');
/** M2 work files had no prevSource or flags; they still read. */
const HEADER_M2 = WORK_COLUMNS.slice(0, 6).join('\t');

/**
 * Flags that are written to work files: pipeline results that cannot be recomputed. Everything
 * else in `Unit.flags` (QA results, load-time checks) is derived and never stored. `keep-as-is` and
 * `qa-ok` (a QA finding the user accepted, qa.ts) and `consistent-ok` (a difference the user said is right, consistency.ts) are the user's own decisions. The list order is the
 * write order.
 */
export const STORED_FLAGS = ['key-renamed', 'source-whitespace', 'bulk-replace', 'choose', 'fuzzy', 'numbers-differ', 'keep-as-is', 'qa-ok', 'consistent-ok'] as const;

export const flagName = (flag: string) => flag.split(':', 1)[0]!;
export const isStoredFlag = (flag: string) => (STORED_FLAGS as readonly string[]).includes(flagName(flag));

const encodeValue = (v: string) => v.replace(/[ %\t\r\n]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`);
const decodeValue = (v: string) => v.replace(/%([0-9A-Fa-f]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));

function flagOrder(a: string, b: string): number {
  const rank = (f: string) => {
    const i = (STORED_FLAGS as readonly string[]).indexOf(flagName(f));
    return i < 0 ? STORED_FLAGS.length : i;
  };
  return rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0);
}

/** Flags as one cell: space-separated, fixed order, values percent-encoded where needed. */
export function encodeFlags(flags: readonly string[]): string {
  return [...new Set(flags)]
    .sort(flagOrder)
    .map((f) => {
      const i = f.indexOf(':');
      return i < 0 ? f : `${f.slice(0, i)}:${encodeValue(f.slice(i + 1))}`;
    })
    .join(' ');
}

export function decodeFlags(cell: string): string[] {
  return cell
    .split(' ')
    .filter((f) => f !== '')
    .map((f) => {
      const i = f.indexOf(':');
      return i < 0 ? f : `${f.slice(0, i)}:${decodeValue(f.slice(i + 1))}`;
    });
}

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
  const columns = lines[0] === HEADER ? 8 : lines[0] === HEADER_M2 ? 6 : 0;
  if (columns === 0) throw new FormatError('format.workHeader', { columns: WORK_COLUMNS.join(' ') }, `work file header must be "${WORK_COLUMNS.join(' ')}"`, 1);
  const rows: WorkRow[] = [];
  const seen = new Set<string>();
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]!;
    const n = i + 1;
    if (CONFLICT_MARKER.test(line)) throw new FormatError('format.conflictMarker', {}, 'leftover merge conflict marker', n);
    const cells = line.split('\t');
    if (cells.length !== columns) throw new FormatError('format.columns', { expected: columns, found: cells.length }, `expected ${columns} columns, found ${cells.length}`, n);
    const [key, target, status, origin, sourceHash, note, prevSource = '', flags = ''] = cells as string[] as [
      string, string, string, string, string, string, string?, string?,
    ];
    if (!isStatus(status)) throw new FormatError('format.unknownStatus', { value: status }, `unknown status "${status}"`, n);
    if (origin !== '' && !isOrigin(origin)) throw new FormatError('format.unknownOrigin', { value: origin }, `unknown origin "${origin}"`, n);
    if (seen.has(key)) throw new FormatError('format.duplicateKey', { key }, `duplicate key "${key}"`, n);
    seen.add(key);
    rows.push({ key, target, status, origin, sourceHash, note, prevSource, flags: decodeFlags(flags) });
  }
  return rows;
}

export function writeWorkFile(rows: readonly WorkRow[]): Uint8Array {
  const sorted = [...rows].sort((a, b) => compareKeys(a.key, b.key));
  const lines = [HEADER];
  for (let i = 0; i < sorted.length; i++) {
    const r = sorted[i]!;
    if (i > 0 && sorted[i - 1]!.key === r.key) throw new FormatError('format.duplicateKey', { key: r.key }, `duplicate key "${r.key}"`);
    const cells = [r.key, r.target, r.status, r.origin, r.sourceHash, r.note, r.prevSource, encodeFlags(r.flags)];
    // A CR inside a value is kept (source keys and texts can carry one); a CR ending the line is not.
    cells.forEach((c, j) => assertField(c, r.key, WORK_COLUMNS[j] ?? String(j + 1), true));
    const line = cells.join('\t');
    assertLine(line, 'lf', r.key);
    lines.push(line);
  }
  return encodeUtf8(joinLines(lines, 'lf', true));
}
