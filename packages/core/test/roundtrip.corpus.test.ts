// SPEC §5 round-trip requirement on the real corpus, in both line-ending forms.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { twLocTsv } from '../src/index.ts';
import {
  BASES_UK,
  type Corpus,
  FIXTURES,
  locFiles,
  REFS_RU,
  REFS_RU_ORIGIN,
  REQUIRE_DATA,
  SOURCES_EN,
  toCrlf,
  toLf,
} from './corpus.ts';

function expectRoundTrip(bytes: Buffer, eol: 'lf' | 'crlf'): void {
  const { envelope, rows } = twLocTsv.read(bytes);
  expect(envelope.eol).toBe(eol);
  const out = twLocTsv.write(envelope, rows);
  // Compare with equals() first: a failing toEqual on 20 MB buffers is unreadable.
  if (!Buffer.from(out).equals(bytes)) {
    expect(Buffer.from(out).toString('utf8')).toBe(bytes.toString('utf8'));
  }
}

function corpusSuite(c: Corpus, files: string[]): void {
  describe.skipIf(!c.present && !(REQUIRE_DATA && c.required))(`round trip: ${c.name}`, () => {
    it('has files', () => {
      expect(c.present, `${c.dir} is missing`).toBe(true);
      expect(files.length).toBeGreaterThan(0);
    });

    it.each(files.map((f) => [path.relative(c.dir, f).split(path.sep).join('/'), f] as const))(
      '%s',
      (_rel, f) => {
        const original = fs.readFileSync(f);
        expectRoundTrip(original, original.includes('\r\n') ? 'crlf' : 'lf');
        expectRoundTrip(toLf(original), 'lf');
        expectRoundTrip(toCrlf(original), 'crlf');
      },
    );
  });
}

corpusSuite(SOURCES_EN, locFiles(SOURCES_EN));
corpusSuite(BASES_UK, locFiles(BASES_UK));
corpusSuite(REFS_RU, locFiles(REFS_RU));
corpusSuite(REFS_RU_ORIGIN, locFiles(REFS_RU_ORIGIN));
corpusSuite(FIXTURES, locFiles(FIXTURES));

describe.skipIf(!BASES_UK.present)('reference mod size (SPEC §12)', () => {
  it('has 188 loc files and 81,180 rows', () => {
    const files = locFiles(BASES_UK);
    const rows = files.reduce((n, f) => n + twLocTsv.read(fs.readFileSync(f)).rows.length, 0);
    expect(files).toHaveLength(188);
    expect(rows).toBe(81_180);
  });
});
