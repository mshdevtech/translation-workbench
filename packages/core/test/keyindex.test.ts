import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildKeyIndex, type SourceRow, splitCombined, twLocTsv } from '../src/index.ts';
import { BASES_UK, locFiles, REFS_RU, RU_COMBINED, SOURCES_EN } from './corpus.ts';

const r = (key: string, text = key.toUpperCase()): SourceRow => ({ key, text, extra: { tooltip: '' } });

describe('buildKeyIndex', () => {
  it('maps each key to its files, sorted and without repeats', () => {
    const index = buildKeyIndex([
      { file: 'text/db/b.loc.tsv', keys: ['k1', 'k2'] },
      { file: 'text/db/a.loc.tsv', keys: ['k2', 'k3', 'k3'] },
    ]);
    expect(index.get('k1')).toEqual(['text/db/b.loc.tsv']);
    expect(index.get('k2')).toEqual(['text/db/a.loc.tsv', 'text/db/b.loc.tsv']);
    expect(index.get('k3')).toEqual(['text/db/a.loc.tsv']);
    expect(index.has('k4')).toBe(false);
  });
});

describe('splitCombined', () => {
  it('splits by key, flags ambiguous and unmapped, keeps input order per file', () => {
    const index = buildKeyIndex([
      { file: 'a', keys: ['k3', 'k1', 'dup'] },
      { file: 'b', keys: ['k2', 'dup'] },
    ]);
    const split = splitCombined([r('k1'), r('k2'), r('dup'), r('zz'), r('k3')], index);
    expect(split.byFile.get('a')).toEqual([r('k1'), r('dup'), r('k3')]);
    expect(split.byFile.get('b')).toEqual([r('k2'), r('dup')]);
    expect(split.ambiguous).toEqual([{ row: r('dup'), files: ['a', 'b'] }]);
    expect(split.unmapped).toEqual([r('zz')]);
  });

  it('rejects a combined file with a duplicate key', () => {
    const index = buildKeyIndex([{ file: 'a', keys: ['k1'] }]);
    expect(() => splitCombined([r('k1'), r('k1', 'other')], index)).toThrow(/duplicate/i);
  });
});

function tables(dir: string) {
  return locFiles({ name: '', dir, present: true, required: false }).map((f) => ({
    file: path.relative(dir, f).split(path.sep).join('/'),
    keys: twLocTsv.read(fs.readFileSync(f)).rows.map((row) => row.key),
  }));
}

const haveAll = SOURCES_EN.present && BASES_UK.present && REFS_RU.present;

// Invariants only; the measured counts are recorded in DECISIONS.md (2026-11-04, M1 pre-code check).
describe.skipIf(!haveAll)('combined ru reference file (corpus)', () => {
  const ru = haveAll ? twLocTsv.read(fs.readFileSync(RU_COMBINED)).rows : [];
  const en = haveAll ? tables(SOURCES_EN.dir) : [];
  const uk = haveAll ? tables(BASES_UK.dir) : [];

  it('has globally unique keys', () => {
    expect(new Set(ru.map((x) => x.key)).size).toBe(ru.length);
  });

  it('maps to the source set (en): every row is mapped once per table, or unmapped', () => {
    const split = splitCombined(ru, buildKeyIndex(en));
    const extraCopies = split.ambiguous.reduce((n, a) => n + a.files.length - 1, 0);
    const placed = [...split.byFile.values()].reduce((n, rows) => n + rows.length, 0);
    expect(placed - extraCopies + split.unmapped.length).toBe(ru.length);
    expect(placed).toBeGreaterThan(0);
    for (const file of split.byFile.keys()) expect(en.some((t) => t.file === file)).toBe(true);
  });

  it('flags keys shared by a vanilla table and its mod copy', () => {
    const split = splitCombined(ru, buildKeyIndex([...en, ...uk]));
    expect(split.ambiguous.length).toBeGreaterThan(0);
    for (const a of split.ambiguous) expect(a.files.length).toBeGreaterThan(1);
  });
});
