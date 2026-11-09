// Shared no-quote TSV helpers. Fields never contain tabs or line breaks; nothing is escaped.
import { FormatError } from './adapter.ts';

export type LineEnding = 'lf' | 'crlf';

const BOM = [0xef, 0xbb, 0xbf] as const;

export interface DecodedText {
  text: string;
  bom: boolean;
}

export function decodeUtf8(bytes: Uint8Array): DecodedText {
  const bom = bytes.length >= 3 && bytes[0] === BOM[0] && bytes[1] === BOM[1] && bytes[2] === BOM[2];
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      bom ? bytes.subarray(3) : bytes,
    );
    return { text, bom };
  } catch {
    throw new FormatError('format.notUtf8', {}, 'not valid UTF-8');
  }
}

export function encodeUtf8(text: string, bom = false): Uint8Array {
  const body = new TextEncoder().encode(text);
  if (!bom) return body;
  const out = new Uint8Array(body.length + 3);
  out.set(BOM, 0);
  out.set(body, 3);
  return out;
}

export interface SplitLines {
  lines: string[];
  eol: LineEnding;
  finalNewline: boolean;
}

/**
 * Splits text into lines with one consistent line ending, taken from the first line break.
 * A line ending of the other kind is an error (a CRLF in an LF file, a lone LF in a CRLF file).
 * A CR in the middle of a line is not a line ending: it stays in the line as data, and a join
 * with the same ending gives back the same text.
 */
export function splitLines(text: string): SplitLines {
  const firstLf = text.indexOf('\n');
  const eol: LineEnding = firstLf > 0 && text[firstLf - 1] === '\r' ? 'crlf' : 'lf';
  const sep = eol === 'crlf' ? '\r\n' : '\n';
  const lines = text.split(sep);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const mixed = eol === 'crlf' ? line.includes('\n') : i < lines.length - 1 && line.endsWith('\r');
    if (mixed) {
      throw new FormatError('format.mixedLineEndings', { eol: eol.toUpperCase() }, `mixed line endings (file uses ${eol.toUpperCase()})`, i + 1);
    }
  }
  const finalNewline = lines.length > 1 && lines[lines.length - 1] === '';
  if (finalNewline) lines.pop();
  return { lines, eol, finalNewline };
}

export function joinLines(lines: readonly string[], eol: LineEnding, finalNewline: boolean): string {
  const sep = eol === 'crlf' ? '\r\n' : '\n';
  return lines.join(sep) + (finalNewline && lines.length > 0 ? sep : '');
}

/**
 * Throws if a value cannot be stored in a no-quote TSV field. A CR is refused too unless
 * `allowCr` is set (game files, which must keep stray CRs they were read with).
 */
export function assertField(value: string, key: string, column: string, allowCr = false): void {
  if (/[\t\n]/.test(value) || (!allowCr && value.includes('\r'))) {
    throw new FormatError('format.tabOrLineBreak', { key, column }, `row "${key}", column ${column} contains a tab or line break, which TSV cannot store unquoted`);
  }
}

/** Throws if an LF line would end in CR, which reads back as a CRLF line ending. */
export function assertLine(line: string, eol: LineEnding, key: string): void {
  if (eol === 'lf' && line.endsWith('\r')) {
    throw new FormatError('format.endsWithCr', { key }, `row "${key}" ends with a CR, which would read back as a CRLF line ending`);
  }
}
