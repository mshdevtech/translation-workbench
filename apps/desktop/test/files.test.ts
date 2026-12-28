import { luaAdapter, type ProjectFile, type QaIssue, twLocTsv, type Unit } from '@tw/core';
import { describe, expect, it } from 'vitest';
import { defaultKind, fileStats, filterFiles, kindCounts, kindOf, nextMatch, progressOf, rowFlagged, shownStatus, type FileQuery } from '../src/logic/files.ts';

const unit = (key: string, over: Partial<Unit> = {}): Unit => ({
  key,
  file: '',
  source: `Source text ${key}`,
  refs: {},
  bases: {},
  mt: {},
  target: '',
  status: 'untranslated',
  origin: '',
  sourceHash: '',
  prevSource: '',
  flags: [],
  note: '',
  extra: {},
  ...over,
});
const file = (path: string, units: Unit[]): ProjectFile =>
  ({ path, adapter: path.endsWith('.lua') ? luaAdapter : twLocTsv, envelope: undefined, units: units.map((u) => ({ ...u, file: path })), obsoleteWork: [] }) as ProjectFile;
const done = (key: string) => unit(key, { target: 'Готово', status: 'reviewed' });

// The shape of the owner's project: Lua paths sort before text/, and many Lua files have no text.
const files = [
  file('campaigns/a/empty.lua', []),
  file('campaigns/a/story.lua', [unit('F#1')]),
  file('lua_scripts/done.lua', [done('x')]),
  file('text/db/names.loc.tsv', [unit('n1'), done('n2')]),
  file('text/db/done.loc.tsv', [done('d1')]),
  file('text/db/review.loc.tsv', [unit('r1', { target: 'Т', status: 'needs-review' })]),
  file('text/db/flagged.loc.tsv', [done('f1')]),
  file('text/db/empty.loc.tsv', []),
];
const issues: Record<string, QaIssue[]> = { 'text/db/flagged.loc.tsv': [{ rule: 'space-double', severity: 'warning', params: {} }] };
const stats = (f: ProjectFile) => fileStats(f, (u) => issues[u.file] ?? []);
const q = (over: Partial<FileQuery> = {}): FileQuery => ({ kind: 'text', filter: 'needs-work', showEmpty: false, search: '', ...over });
const paths = (fs: ProjectFile[]) => fs.map((f) => f.path);

describe('file list (M7 items 3 and 8)', () => {
  it('lists text tables even when Lua scripts sort first (item 8: the .loc files were below 156 Lua files)', () => {
    expect(kindOf(files[0]!)).toBe('lua');
    expect(kindOf(files[3]!)).toBe('text');
    expect(defaultKind(files)).toBe('text');
    expect(paths(filterFiles(files, q({ filter: 'all' }), stats))).toEqual([
      'text/db/names.loc.tsv',
      'text/db/done.loc.tsv',
      'text/db/review.loc.tsv',
      'text/db/flagged.loc.tsv',
    ]);
    expect(paths(filterFiles(files, q({ kind: 'lua', filter: 'all' }), stats))).toEqual(['campaigns/a/story.lua', 'lua_scripts/done.lua']);
  });

  it('counts files with text per kind, leaving out 0/0 files', () => {
    expect(kindCounts(files)).toEqual({ text: 4, lua: 2 });
    expect(defaultKind([files[1]!])).toBe('lua');
  });

  it('shows only files that need work by default, and never 0/0 files', () => {
    expect(paths(filterFiles(files, q(), stats))).toEqual(['text/db/names.loc.tsv', 'text/db/review.loc.tsv', 'text/db/flagged.loc.tsv']);
    expect(paths(filterFiles(files, q({ kind: 'lua' }), stats))).toEqual(['campaigns/a/story.lua']);
    expect(paths(filterFiles(files, q({ showEmpty: true }), stats))).not.toContain('text/db/empty.loc.tsv');
  });

  it('shows 0/0 files only in All files with Show empty files on', () => {
    expect(paths(filterFiles(files, q({ filter: 'all', showEmpty: true }), stats))).toContain('text/db/empty.loc.tsv');
    expect(paths(filterFiles(files, q({ filter: 'all', showEmpty: true, kind: 'lua' }), stats))).toContain('campaigns/a/empty.lua');
  });

  it('filters by flags and by search', () => {
    expect(paths(filterFiles(files, q({ filter: 'flagged' }), stats))).toEqual(['text/db/flagged.loc.tsv']);
    expect(paths(filterFiles(files, q({ filter: 'all', search: 'NAM' }), stats))).toEqual(['text/db/names.loc.tsv']);
  });

  it('does not count placeholders or keep-as-is rows as work', () => {
    const f = file('text/db/p.loc.tsv', [unit('p', { source: 'PLACEHOLDER' }), unit('k', { flags: ['keep-as-is'] })]);
    const s = fileStats(f, () => []);
    expect(s.untranslated).toBe(0);
    expect(s.needsWork).toBe(false);
    expect(s.total).toBe(2);
  });
});

describe('next flagged row (Alt+Down)', () => {
  const flagged = new Set([2, 5]);
  const test = (i: number) => flagged.has(i);
  it('goes forward and wraps round', () => {
    expect(nextMatch(8, -1, 1, test)).toBe(2);
    expect(nextMatch(8, 2, 1, test)).toBe(5);
    expect(nextMatch(8, 5, 1, test)).toBe(2);
  });
  it('goes back and wraps round', () => {
    expect(nextMatch(8, 5, -1, test)).toBe(2);
    expect(nextMatch(8, 2, -1, test)).toBe(5);
    expect(nextMatch(8, -1, -1, test)).toBe(5);
  });
  it('finds the only flagged row again and reports none', () => {
    expect(nextMatch(3, 1, 1, (i) => i === 1)).toBe(1);
    expect(nextMatch(3, 0, 1, () => false)).toBe(-1);
    expect(nextMatch(0, -1, 1, () => true)).toBe(-1);
  });
  it('counts QA findings and flags, but not keep-as-is', () => {
    const u = (flags: string[]) => ({ flags }) as unknown as Parameters<typeof rowFlagged>[0];
    expect(rowFlagged(u(['keep-as-is']), [])).toBe(false);
    expect(rowFlagged(u(['fuzzy']), [])).toBe(true);
    expect(rowFlagged(u([]), [{} as never])).toBe(true);
  });
});

describe('rows that need no translation', () => {
  const kept = unit('k', { flags: ['keep-as-is'] });
  const code = unit('p', { source: 'PLACEHOLDER' });
  it('are shown with their own status and not as untranslated', () => {
    expect([kept, code, unit('n'), done('d'), unit('t', { target: 'Т', status: 'edited', flags: ['keep-as-is'] })].map(shownStatus)).toEqual(['kept', 'skipped', 'untranslated', 'reviewed', 'edited']);
  });
  it('count apart from the progress, and their file is not listed among those to translate', () => {
    const f = file('text/db/kept.loc.tsv', [kept, code, done('d')]);
    expect(progressOf(f)).toEqual({ total: 1, translated: 1, kept: 1, skipped: 1 });
    expect(paths(filterFiles([...files, f], q({ filter: 'untranslated' }), stats))).toEqual(['text/db/names.loc.tsv']);
  });
});
