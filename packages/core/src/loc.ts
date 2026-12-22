// Binary loc tables, the form the game reads (SPEC §5, M9), and their TSV form.
//
// Layout: FF FE "LOC" 00, version 1, row count, then per row the key and the text (a 16-bit length
// and UTF-16LE) and one true/false byte, the `tooltip` column of the TSV.
// In TSV a line break is two backslashes and `n`, and a tab two backslashes and `t`, as RPFM writes
// them. One backslash and `n` is ordinary text here.
import { FormatError } from './adapter.ts';
import { twLocTsv } from './adapters/tw-loc-tsv.ts';
import type { SourceRow } from './model.ts';

const MAGIC = [0xff, 0xfe, 0x4c, 0x4f, 0x43, 0] as const;
const VERSION = 1;
const HEADER_SIZE = 14;
const MAX_LENGTH = 0xffff;

export const isLocPath = (path: string): boolean => path.toLowerCase().endsWith('.loc');

const escapeText = (s: string) => s.replaceAll('\n', '\\\\n').replaceAll('\t', '\\\\t');
const unescapeText = (s: string) => s.replace(/\\\\([nt])/g, (_, c: string) => (c === 'n' ? '\n' : '\t'));

function flagError(key: string, value: string | number): FormatError {
  return new FormatError('format.locFlag', { key, value }, `row "${key}": the tooltip value must be true or false, found "${value}"`);
}

export function readLoc(bytes: Uint8Array): SourceRow[] {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < HEADER_SIZE || MAGIC.some((b, i) => bytes[i] !== b) || v.getUint32(6, true) !== VERSION) {
    throw new FormatError('format.notLoc', {}, 'not a loc table');
  }
  const count = v.getUint32(10, true);
  const decoder = new TextDecoder('utf-16le', { fatal: true, ignoreBOM: true });
  let at = HEADER_SIZE;
  const need = (n: number) => {
    if (at + n > bytes.length) throw new FormatError('format.cutShort', {}, 'the file is cut short');
  };
  const string = (): string => {
    need(2);
    const size = v.getUint16(at, true) * 2;
    at += 2;
    need(size);
    const part = bytes.subarray(at, at + size);
    at += size;
    try {
      return decoder.decode(part);
    } catch {
      throw new FormatError('format.notUtf16', {}, 'not valid UTF-16');
    }
  };
  const rows: SourceRow[] = [];
  while (rows.length < count) {
    const key = string();
    const raw = string();
    need(1);
    const flag = bytes[at++]!;
    if (flag > 1) throw flagError(key, flag);
    const text = escapeText(raw);
    if (unescapeText(text) !== raw) {
      throw new FormatError('format.locEscape', { key }, `row "${key}" holds two backslashes before n or t, which TSV reads as a line break or tab`);
    }
    rows.push({ key, text, extra: { tooltip: flag === 1 ? 'true' : 'false' } });
  }
  if (at !== bytes.length) throw new FormatError('format.locExtraBytes', { count: bytes.length - at }, `${bytes.length - at} bytes after the last row`);
  return rows;
}

export function writeLoc(rows: readonly SourceRow[]): Uint8Array {
  const cells = rows.map((r) => {
    const text = unescapeText(r.text);
    for (const s of [r.key, text]) {
      if (s.length > MAX_LENGTH) throw new FormatError('format.locTooLong', { key: r.key, max: MAX_LENGTH }, `row "${r.key}" is longer than ${MAX_LENGTH} characters`);
    }
    const flag = r.extra.tooltip ?? '';
    if (flag !== 'true' && flag !== 'false') throw flagError(r.key, flag);
    return { strings: [r.key, text], flag: flag === 'true' ? 1 : 0 };
  });
  const out = new Uint8Array(HEADER_SIZE + cells.reduce((n, c) => n + 5 + (c.strings[0]!.length + c.strings[1]!.length) * 2, 0));
  const v = new DataView(out.buffer);
  out.set(MAGIC, 0);
  v.setUint32(6, VERSION, true);
  v.setUint32(10, rows.length, true);
  let at = HEADER_SIZE;
  for (const c of cells) {
    for (const s of c.strings) {
      v.setUint16(at, s.length, true);
      at += 2;
      for (let i = 0; i < s.length; i++, at += 2) v.setUint16(at, s.charCodeAt(i), true);
    }
    out[at++] = c.flag;
  }
  return out;
}

/** The TSV file RPFM would extract for the table at `path` (its path in the pack). */
export function locToTsv(path: string, bytes: Uint8Array): Uint8Array {
  const columns = ['key', 'text', 'tooltip'];
  return twLocTsv.write({ columns, metadata: `#Loc;${VERSION};${path}\t\t`, eol: 'lf', bom: false, finalNewline: true }, readLoc(bytes));
}

export const tsvToLoc = (tsv: Uint8Array): Uint8Array => writeLoc(twLocTsv.read(tsv).rows);
