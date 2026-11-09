// Total War loc table adapter, SPEC §5.
//
// Layout: line 1 is the header (`key text tooltip`), line 2 is metadata (`#Loc;1;text/db/<name>.loc`
// plus empty columns), then one row per line. UTF-8, tab-separated, no quoting: a leading `"` is
// ordinary text, and line breaks inside text are the two characters `\n`.
//
// Round trip: read then write gives the same bytes. The envelope keeps everything that is not a
// row value: the header columns, line 2 verbatim, the line ending (LF or CRLF), a BOM if any, and
// whether the last line ends with a line break.
import { type Adapter, FormatError } from '../adapter.ts';
import type { SourceRow } from '../model.ts';
import {
  assertField,
  assertLine,
  decodeUtf8,
  encodeUtf8,
  joinLines,
  type LineEnding,
  splitLines,
} from '../tsv.ts';

export type { LineEnding };

export interface TwLocEnvelope {
  /** Column names from line 1, e.g. ["key", "text", "tooltip"]. */
  columns: string[];
  /** Line 2 verbatim, without its line ending, e.g. "#Loc;1;text/db/x.loc\t\t". */
  metadata: string;
  eol: LineEnding;
  bom: boolean;
  /** Whether the last line ends with a line ending. */
  finalNewline: boolean;
}

const METADATA_PREFIX = '#Loc;';

function read(bytes: Uint8Array): { envelope: TwLocEnvelope; rows: SourceRow[] } {
  const { text, bom } = decodeUtf8(bytes);
  if (text === '') throw new FormatError('format.emptyFile', {}, 'empty file, expected a header line');
  const { lines, eol, finalNewline } = splitLines(text);

  const columns = lines[0]!.split('\t');
  if (columns[0] !== 'key' || columns[1] !== 'text') {
    throw new FormatError('format.locHeader', { found: lines[0] ?? '' }, `header must start with "key<TAB>text", found "${lines[0]}"`, 1);
  }
  if (new Set(columns).size !== columns.length) {
    throw new FormatError('format.repeatedColumn', {}, 'header has a repeated column name', 1);
  }

  const metadata = lines[1];
  if (metadata === undefined || !metadata.startsWith(METADATA_PREFIX)) {
    throw new FormatError('format.locMetadata', { prefix: METADATA_PREFIX }, `line 2 must be the "${METADATA_PREFIX}..." metadata line`, 2);
  }

  const extraColumns = columns.slice(2);
  const rows: SourceRow[] = [];
  for (let i = 2; i < lines.length; i++) {
    const cells = lines[i]!.split('\t');
    if (cells.length !== columns.length) {
      throw new FormatError('format.columns', { expected: columns.length, found: cells.length }, `expected ${columns.length} columns, found ${cells.length}`, i + 1);
    }
    const extra: Record<string, string> = {};
    extraColumns.forEach((name, j) => {
      extra[name] = cells[j + 2]!;
    });
    rows.push({ key: cells[0]!, text: cells[1]!, extra });
  }

  return { envelope: { columns, metadata, eol, bom, finalNewline }, rows };
}

function write(envelope: TwLocEnvelope, rows: readonly SourceRow[]): Uint8Array {
  const extraColumns = envelope.columns.slice(2);
  const lines = [envelope.columns.join('\t'), envelope.metadata];
  for (const row of rows) {
    const cells = [row.key, row.text, ...extraColumns.map((name) => row.extra[name] ?? '')];
    cells.forEach((cell, j) =>
      assertField(cell, row.key, envelope.columns[j] ?? String(j + 1), true),
    );
    const line = cells.join('\t');
    assertLine(line, envelope.eol, row.key);
    lines.push(line);
  }
  return encodeUtf8(joinLines(lines, envelope.eol, envelope.finalNewline), envelope.bom);
}

/** Rows that carry a CR inside a value (a data defect worth reporting; kept as is on write). */
export function findStrayCr(rows: readonly SourceRow[]): { key: string; column: string }[] {
  const found: { key: string; column: string }[] = [];
  for (const row of rows) {
    if (row.key.includes('\r')) found.push({ key: row.key, column: 'key' });
    if (row.text.includes('\r')) found.push({ key: row.key, column: 'text' });
    for (const [name, value] of Object.entries(row.extra)) {
      if (value.includes('\r')) found.push({ key: row.key, column: name });
    }
  }
  return found;
}

export const twLocTsv: Adapter<TwLocEnvelope> = {
  id: 'tw-loc-tsv',
  detect: (path) => path.toLowerCase().endsWith('.loc.tsv'),
  read,
  write,
};
