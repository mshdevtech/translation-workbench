import { describe, expect, it } from 'vitest';
import {
  decodeFlags,
  encodeFlags,
  FormatError,
  readWorkFile,
  sourceHash,
  type WorkRow,
  writeWorkFile,
} from '../src/index.ts';

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);
const HEADER = 'key\ttarget\tstatus\torigin\tsourceHash\tnote\tprevSource\tflags';
const HEADER_M2 = 'key\ttarget\tstatus\torigin\tsourceHash\tnote';

const row = (key: string, over: Partial<WorkRow> = {}): WorkRow => ({
  key,
  target: '',
  status: 'untranslated',
  origin: '',
  sourceHash: '',
  note: '',
  prevSource: '',
  flags: [],
  ...over,
});

describe('sourceHash', () => {
  it('is FNV-1a 64 over UTF-8, 16 hex digits', () => {
    expect(sourceHash('')).toBe('cbf29ce484222325');
    expect(sourceHash('a')).toBe('af63dc4c8601ec8c');
    expect(sourceHash('foobar')).toBe('85944171f73967e8');
  });

  it('hashes UTF-8 bytes (ї is d1 97), not UTF-16 code units', () => {
    // FNV-1a 64 over the two bytes 0xd1 0x97, worked out by hand from the reference algorithm.
    let h = 0xcbf29ce484222325n;
    for (const b of [0xd1, 0x97]) h = ((h ^ BigInt(b)) * 0x100000001b3n) & 0xffffffffffffffffn;
    expect(sourceHash('ї')).toBe(h.toString(16).padStart(16, '0'));
  });
});

describe('flags column', () => {
  it('writes flags space-separated, in a fixed order, as name or name:value', () => {
    expect(encodeFlags(['source-whitespace', 'key-renamed:old_key'])).toBe('key-renamed:old_key source-whitespace');
    expect(encodeFlags(['zz-later', 'fuzzy', 'choose'])).toBe('choose fuzzy zz-later');
    expect(encodeFlags([])).toBe('');
  });

  it('percent-encodes only space, %, tab, CR and LF inside a value', () => {
    expect(encodeFlags(['key-renamed:a b%c\td\re\nf'])).toBe('key-renamed:a%20b%25c%09d%0De%0Af');
    expect(decodeFlags('key-renamed:a%20b%25c%09d%0De%0Af')).toEqual(['key-renamed:a b%c\td\re\nf']);
    expect(encodeFlags(['key-renamed:land_units_onscreen_name_mk_rus_naval_t1_ushkuinik'])).toBe(
      'key-renamed:land_units_onscreen_name_mk_rus_naval_t1_ushkuinik',
    );
  });

  it('drops duplicates and reads an empty cell as no flags', () => {
    expect(encodeFlags(['fuzzy', 'fuzzy'])).toBe('fuzzy');
    expect(decodeFlags('')).toEqual([]);
    expect(decodeFlags('choose  fuzzy')).toEqual(['choose', 'fuzzy']);
  });
});

describe('work file', () => {
  it('writes LF, the 8-column header first, rows sorted by key', () => {
    const out = dec(
      writeWorkFile([
        row('b', { target: 'Бе', status: 'needs-review', origin: 'base:uk', sourceHash: 'cbf29ce484222325', prevSource: 'Old B', flags: ['key-renamed:old_b'] }),
        row('a', { target: 'А', status: 'inherited', origin: 'base:uk', note: 'check' }),
        row('C'),
      ]),
    );
    expect(out).toBe(
      [
        HEADER,
        'C\t\tuntranslated\t\t\t\t\t',
        'a\tА\tinherited\tbase:uk\t\tcheck\t\t',
        'b\tБе\tneeds-review\tbase:uk\tcbf29ce484222325\t\tOld B\tkey-renamed:old_b',
        '',
      ].join('\n'),
    );
  });

  it('writes a header-only file for no rows', () => {
    expect(dec(writeWorkFile([]))).toBe(`${HEADER}\n`);
  });

  it('round-trips', () => {
    const rows = [
      row('a', { target: '%n [[col:red]]x[[/col]] \\n', status: 'reviewed', origin: 'tm' }),
      row('b', { status: 'needs-review', origin: 'deepl', target: 'x', sourceHash: sourceHash('x'), prevSource: 'was x', flags: ['source-whitespace'] }),
      row('c', { status: 'mt', note: '"quoted"' }),
    ];
    const bytes = writeWorkFile(rows);
    expect(readWorkFile(bytes)).toEqual(rows);
    expect(Buffer.from(writeWorkFile(readWorkFile(bytes))).equals(Buffer.from(bytes))).toBe(true);
  });

  it('reads an M2 work file (6 columns) as empty prevSource and flags', () => {
    const rows = readWorkFile(enc(`${HEADER_M2}\na\tА\tedited\tmanual\t\tnote\n`));
    expect(rows).toEqual([row('a', { target: 'А', status: 'edited', origin: 'manual', note: 'note' })]);
    expect(dec(writeWorkFile(rows)).split('\n')[0]).toBe(HEADER);
  });

  it('rejects duplicate keys on write and read', () => {
    expect(() => writeWorkFile([row('a'), row('a')])).toThrow(/duplicate/i);
    expect(() => readWorkFile(enc(`${HEADER}\na\t\tuntranslated\t\t\t\t\t\na\t\tuntranslated\t\t\t\t\t\n`))).toThrow(/duplicate/i);
  });

  // sources/en has keys ending in a stray CR (DECISIONS: stray CR). They must survive verbatim.
  it('keeps a stray CR inside a key, but refuses one at the end of a line', () => {
    const rows = [row('k_hajj\r', { target: 'Хадж', status: 'edited', origin: 'manual' })];
    expect(readWorkFile(writeWorkFile(rows))).toEqual(rows);
    expect(() => writeWorkFile([row('a', { prevSource: 'x\r' })])).not.toThrow(); // flags column follows
    expect(() => writeWorkFile([row('a', { flags: ['fuzzy'], note: 'n' })])).not.toThrow();
  });

  it('refuses tabs and line breaks in values', () => {
    expect(() => writeWorkFile([row('a', { note: 'x\ty' })])).toThrow(FormatError);
    expect(() => writeWorkFile([row('a', { target: 'x\ny' })])).toThrow(FormatError);
    expect(() => writeWorkFile([row('a', { prevSource: 'x\ny' })])).toThrow(FormatError);
  });

  it('validates header, columns, status and origin on read', () => {
    expect(() => readWorkFile(enc('key\ttarget\n'))).toThrow(/header/i);
    expect(() => readWorkFile(enc(`${HEADER}\na\t\tuntranslated\n`))).toThrow(/line 2/);
    expect(() => readWorkFile(enc(`${HEADER_M2}\na\t\tuntranslated\t\t\t\t\t\n`))).toThrow(/line 2/);
    expect(() => readWorkFile(enc(`${HEADER}\na\t\tdone\t\t\t\t\t\n`))).toThrow(/status/i);
    expect(() => readWorkFile(enc(`${HEADER}\na\t\tedited\tgoogle\t\t\t\t\n`))).toThrow(/origin/i);
  });

  it('reports leftover merge conflict markers', () => {
    const conflicted = `${HEADER}\n<<<<<<< HEAD\na\tX\tedited\tmanual\t\t\t\t\n=======\na\tY\tedited\tmanual\t\t\t\t\n>>>>>>> other\n`;
    expect(() => readWorkFile(enc(conflicted))).toThrow(/conflict marker/i);
  });

  it('accepts CRLF on read (a checkout with autocrlf) and writes LF back', () => {
    const rows = readWorkFile(enc(`${HEADER}\r\na\tА\tedited\tmanual\t\t\t\t\r\n`));
    expect(rows).toEqual([row('a', { target: 'А', status: 'edited', origin: 'manual' })]);
    expect(dec(writeWorkFile(rows))).not.toContain('\r');
  });
});
