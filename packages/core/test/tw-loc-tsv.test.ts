import { describe, expect, it } from 'vitest';
import { FormatError, findStrayCr, twLocTsv } from '../src/index.ts';

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);

const HEADER = 'key\ttext\ttooltip';
const META = '#Loc;1;text/db/sample.loc\t\t';

function file(rows: string[], eol = '\n', finalNewline = true): string {
  return [HEADER, META, ...rows].join(eol) + (finalNewline ? eol : '');
}

const ROWS = [
  'a_key\tHello [[col:yellow]]world[[/col]]\ttrue',
  'b_key\t\ttrue',
  'c_key\t"Quoted at start" and a literal \\n break\tfalse',
  'd_key\tПривіт, %n воїнів||Опис <p>\t',
  'e_key\tPLACEHOLDER\ttrue',
];

function roundTrip(text: string | Uint8Array): void {
  const bytes = typeof text === 'string' ? enc(text) : text;
  const { envelope, rows } = twLocTsv.read(bytes);
  expect(Buffer.from(twLocTsv.write(envelope, rows)).equals(Buffer.from(bytes))).toBe(true);
}

describe('tw-loc-tsv detect', () => {
  it('detects .loc.tsv files only', () => {
    expect(twLocTsv.detect('text/db/abilities.loc.tsv')).toBe(true);
    expect(twLocTsv.detect('C:\\mod\\text\\db\\names.loc.tsv')).toBe(true);
    expect(twLocTsv.detect('text/localisation.loc.tsv')).toBe(true);
    expect(twLocTsv.detect('data.tsv')).toBe(false);
    expect(twLocTsv.detect('font/georgia_10.cuf')).toBe(false);
    expect(twLocTsv.detect('settings.rpfm_reserved.json')).toBe(false);
  });
});

describe('tw-loc-tsv read', () => {
  it('reads header, metadata and rows', () => {
    const { envelope, rows } = twLocTsv.read(enc(file(ROWS)));
    expect(envelope).toEqual({
      columns: ['key', 'text', 'tooltip'],
      metadata: META,
      eol: 'lf',
      bom: false,
      finalNewline: true,
    });
    expect(rows).toHaveLength(5);
    expect(rows[0]).toEqual({
      key: 'a_key',
      text: 'Hello [[col:yellow]]world[[/col]]',
      extra: { tooltip: 'true' },
    });
    expect(rows[1]).toEqual({ key: 'b_key', text: '', extra: { tooltip: 'true' } });
  });

  it('parses in no-quote mode and keeps literal \\n', () => {
    const { rows } = twLocTsv.read(enc(file(ROWS)));
    expect(rows[2]!.text).toBe('"Quoted at start" and a literal \\n break');
  });

  it('records CRLF', () => {
    const { envelope, rows } = twLocTsv.read(enc(file(ROWS, '\r\n')));
    expect(envelope.eol).toBe('crlf');
    expect(rows[4]!.extra.tooltip).toBe('true');
  });

  it('records a missing final newline and a BOM', () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...enc(file(ROWS, '\n', false))]);
    const { envelope, rows } = twLocTsv.read(bytes);
    expect(envelope.bom).toBe(true);
    expect(envelope.finalNewline).toBe(false);
    expect(rows[0]!.key).toBe('a_key');
  });

  it('accepts a file with no data rows', () => {
    expect(twLocTsv.read(enc(file([]))).rows).toEqual([]);
  });

  it('rejects a row with the wrong number of columns, naming the line', () => {
    const bad = file(['a\tb\tc', 'only\ttwo']);
    expect(() => twLocTsv.read(enc(bad))).toThrow(FormatError);
    expect(() => twLocTsv.read(enc(bad))).toThrow(/line 4/);
  });

  it('rejects an empty line', () => {
    expect(() => twLocTsv.read(enc(file(['a\tb\tc', '', 'd\te\tf'])))).toThrow(FormatError);
  });

  it('rejects mixed line endings', () => {
    const crlfInLf = `${HEADER}\n${META}\r\na\tb\tc\n`;
    expect(() => twLocTsv.read(enc(crlfInLf))).toThrow(/line ending/i);
    const lfInCrlf = `${HEADER}\r\n${META}\r\na\tb\tc\nd\te\tf\r\n`;
    expect(() => twLocTsv.read(enc(lfInCrlf))).toThrow(/line ending/i);
  });

  // Seen in sources/en mkscript_dilemmas and mkscript_effect_bundles: a CR inside a line,
  // e.g. at the end of a key. It is data, not a line ending, and must survive the round trip.
  it('keeps a stray CR inside a line as data', () => {
    for (const eol of ['\n', '\r\n']) {
      const text = file(['k_hajj\r\tThe Hajj\ttrue', 'k2\tUnlawful Territory\r\ttrue'], eol);
      const { rows } = twLocTsv.read(enc(text));
      expect(rows[0]!.key).toBe('k_hajj\r');
      expect(rows[1]!.text).toBe('Unlawful Territory\r');
      roundTrip(text);
    }
  });

  it('rejects invalid UTF-8', () => {
    const bytes = new Uint8Array([...enc(`${HEADER}\n${META}\na\t`), 0xff, ...enc('\tc\n')]);
    expect(() => twLocTsv.read(bytes)).toThrow(FormatError);
  });

  it('rejects a missing header or metadata line', () => {
    expect(() => twLocTsv.read(enc(''))).toThrow(FormatError);
    expect(() => twLocTsv.read(enc('key\tvalue\n#Loc;1;x\t\n'))).toThrow(/header/i);
    expect(() => twLocTsv.read(enc(`${HEADER}\na\tb\tc\n`))).toThrow(/metadata/i);
  });
});

describe('tw-loc-tsv round trip (synthetic)', () => {
  it.each([
    ['LF', file(ROWS)],
    ['CRLF', file(ROWS, '\r\n')],
    ['no final newline', file(ROWS, '\n', false)],
    ['CRLF, no final newline', file(ROWS, '\r\n', false)],
    ['no rows', file([])],
    ['no rows, no final newline', file([], '\n', false)],
  ])('%s is byte-identical', (_name, text) => roundTrip(text));

  it('BOM is byte-identical', () => {
    roundTrip(new Uint8Array([0xef, 0xbb, 0xbf, ...enc(file(ROWS, '\r\n'))]));
  });
});

describe('tw-loc-tsv write', () => {
  it('changes only the edited row', () => {
    const original = file(ROWS, '\r\n');
    const { envelope, rows } = twLocTsv.read(enc(original));
    const edited = rows.map((r) => (r.key === 'b_key' ? { ...r, text: 'Новий текст' } : r));
    const out = dec(twLocTsv.write(envelope, edited)).split('\r\n');
    const before = original.split('\r\n');
    expect(out).toHaveLength(before.length);
    const diff = out.flatMap((l, i) => (l === before[i] ? [] : [i]));
    expect(diff).toEqual([3]);
    expect(out[3]).toBe('b_key\tНовий текст\ttrue');
  });

  it('writes an empty value for a missing extra column', () => {
    const { envelope } = twLocTsv.read(enc(file([])));
    const out = dec(twLocTsv.write(envelope, [{ key: 'k', text: 't', extra: {} }]));
    expect(out).toBe(file(['k\tt\t']));
  });

  it('refuses tabs or line feeds inside a value', () => {
    const { envelope } = twLocTsv.read(enc(file([])));
    for (const text of ['a\tb', 'a\nb', 'a\r\nb']) {
      expect(() => twLocTsv.write(envelope, [{ key: 'k', text, extra: {} }])).toThrow(FormatError);
    }
    expect(() =>
      twLocTsv.write(envelope, [{ key: 'k', text: 't', extra: { tooltip: 'x\ty' } }]),
    ).toThrow(FormatError);
  });

  it('refuses a CR at the end of a line, which would read back as a CRLF line ending', () => {
    const { envelope } = twLocTsv.read(enc(file([])));
    expect(() =>
      twLocTsv.write(envelope, [{ key: 'k', text: 't', extra: { tooltip: 'true\r' } }]),
    ).toThrow(FormatError);
    expect(() => twLocTsv.write(envelope, [{ key: 'k\r', text: 't\r', extra: {} }])).not.toThrow();
  });
});

describe('findStrayCr', () => {
  it('lists rows with a CR in any column', () => {
    const { rows } = twLocTsv.read(enc(file(['ok\tfine\ttrue', 'k\r\tt\ttrue', 'k2\tt\r\ttrue'])));
    expect(findStrayCr(rows)).toEqual([
      { key: 'k\r', column: 'key' },
      { key: 'k2', column: 'text' },
    ]);
  });
});
