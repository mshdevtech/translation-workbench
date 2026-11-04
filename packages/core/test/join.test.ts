import { describe, expect, it } from 'vitest';
import { isIgnoredFile, joinFiles } from '../src/index.ts';
import { BASES_UK, listRelative, SOURCES_EN } from './corpus.ts';

describe('isIgnoredFile', () => {
  it.each([
    'font/georgia_italic_10.cuf',
    'campaign_maps/main_attila_map/main_attila_map.png',
    'notes.rpfm_reserved.md',
    'settings.rpfm_reserved.json',
    'FONT/X.CUF',
  ])('ignores %s', (p) => expect(isIgnoredFile(p)).toBe(true));

  it.each(['text/db/abilities.loc.tsv', 'lua_scripts/x.lua', 'campaigns/main/startpos.lua', 'readme.md'])(
    'keeps %s',
    (p) => expect(isIgnoredFile(p)).toBe(false),
  );
});

describe('joinFiles', () => {
  it('lists files on both sides and on one side only, sorted, with ignored files apart', () => {
    const report = joinFiles(
      ['text/db/b.loc.tsv', 'text/db/a.loc.tsv', 'text/db/en_only.loc.tsv'],
      [
        'text/db/a.loc.tsv',
        'text/db/b.loc.tsv',
        'text/db/mkscript_x.loc.tsv',
        'font/f.cuf',
        'settings.rpfm_reserved.json',
        'lua_scripts/s.lua',
      ],
    );
    expect(report).toEqual({
      both: ['text/db/a.loc.tsv', 'text/db/b.loc.tsv'],
      onlyLeft: ['text/db/en_only.loc.tsv'],
      onlyRight: ['lua_scripts/s.lua', 'text/db/mkscript_x.loc.tsv'],
      ignoredLeft: [],
      ignoredRight: ['font/f.cuf', 'settings.rpfm_reserved.json'],
    });
  });

  it('normalizes backslashes', () => {
    expect(joinFiles(['text\\db\\a.loc.tsv'], ['text/db/a.loc.tsv']).both).toEqual(['text/db/a.loc.tsv']);
  });
});

describe.skipIf(!SOURCES_EN.present || !BASES_UK.present)('join report en vs uk (corpus)', () => {
  const report = SOURCES_EN.present && BASES_UK.present
    ? joinFiles(listRelative(SOURCES_EN.dir), listRelative(BASES_UK.dir))
    : undefined;

  it('keeps non-text files out of the one-side lists', () => {
    const r = report!;
    for (const p of [...r.both, ...r.onlyLeft, ...r.onlyRight]) expect(isIgnoredFile(p)).toBe(false);
    expect(r.ignoredRight.some((p) => p.endsWith('.cuf'))).toBe(true);
    expect(r.ignoredRight.some((p) => p.endsWith('.png'))).toBe(true);
    expect(r.ignoredRight.some((p) => p.includes('.rpfm_reserved.'))).toBe(true);
  });

  it('accounts for every file exactly once', () => {
    const r = report!;
    const left = r.both.length + r.onlyLeft.length + r.ignoredLeft.length;
    const right = r.both.length + r.onlyRight.length + r.ignoredRight.length;
    expect(left).toBe(listRelative(SOURCES_EN.dir).length);
    expect(right).toBe(listRelative(BASES_UK.dir).length);
  });
});
