import { describe, expect, it } from 'vitest';
import {
  editTarget,
  fileProgress,
  loadProject,
  readWorkFile,
  saveWorkFile,
  setStatus,
  sourceHash,
  toWorkRows,
  workFilePath,
} from '../src/index.ts';
import { MemFs } from './fs-helpers.ts';

const YAML = `
game: test
languages:
  source: en
  reference: [{ id: ru, lang: ru }, { id: ruc, lang: ru }]
  target: uk
folders: [{ path: text, adapter: tw-loc-tsv }]
bases: [{ name: uk }]
`;

const loc = (name: string, rows: string[], eol = '\n') =>
  ['key\ttext\ttooltip', `#Loc;1;text/db/${name}.loc\t\t`, ...rows].join(eol) + eol;

const WORK_HEADER = 'key\ttarget\tstatus\torigin\tsourceHash\tnote';

function project(extra: Record<string, string> = {}) {
  return new MemFs({
    'project.yaml': YAML,
    'sources/en/text/db/a.loc.tsv': loc('a', ['a1\tApple\ttrue', 'a2\tAnt\ttrue', 'shared\tShared A\ttrue']),
    'sources/en/text/db/b.loc.tsv': loc('b', ['b1\tBee\tfalse', 'shared\tShared B\ttrue'], '\r\n'),
    'sources/en/lua_scripts/x.lua': 'x = "y"\n',
    'refs/ru/text/db/a.loc.tsv': loc('a', ['a1\tЯблоко\ttrue', 'a2\t\ttrue', 'zz\tлишний\ttrue']),
    'refs/ruc/text/localisation.loc.tsv': loc('x', ['b1\tПчела\ttrue', 'shared\tОбщий\ttrue', 'nope\tнет\ttrue']),
    'bases/uk/text/db/a.loc.tsv': loc('a', ['a1\tЯблуко\ttrue', 'a2\t\ttrue', 'old\tСтаре\ttrue']),
    'bases/uk/text/db/gone.loc.tsv': loc('gone', ['g\tЗникле\ttrue']),
    'bases/uk/font/f.cuf': 'binary',
    ...extra,
  });
}

describe('loadProject', () => {
  it('reads every source file an adapter handles, sorted, with units in source order', async () => {
    const p = await loadProject(project());
    expect(p.files.map((f) => f.path)).toEqual(['text/db/a.loc.tsv', 'text/db/b.loc.tsv']);
    expect(p.files[0]!.units.map((u) => u.key)).toEqual(['a1', 'a2', 'shared']);
    expect(p.report.skippedFiles).toEqual(['lua_scripts/x.lua']);
    expect(p.report.files).toBe(2);
    expect(p.report.units).toBe(5);
  });

  it('builds units with source, extra and untranslated defaults', async () => {
    const p = await loadProject(project());
    expect(p.files[1]!.units[0]).toEqual({
      key: 'b1',
      file: 'text/db/b.loc.tsv',
      source: 'Bee',
      refs: { ruc: 'Пчела' },
      bases: {},
      mt: {},
      target: '',
      status: 'untranslated',
      origin: '',
      sourceHash: '',
      flags: [],
      note: '',
      prevSource: '',
      extra: { tooltip: 'false' },
    });
  });

  it('joins per-file and combined references by key; an empty reference text is no text', async () => {
    const p = await loadProject(project());
    const [a1, a2, sharedA] = p.files[0]!.units;
    expect(a1!.refs).toEqual({ ru: 'Яблоко' });
    expect(a2!.refs).toEqual({});
    expect(sharedA!.refs).toEqual({ ruc: 'Общий' });
    expect(p.files[1]!.units[1]!.refs).toEqual({ ruc: 'Общий' });
    expect(p.report.refs).toEqual([
      { id: 'ru', files: 1, combinedFiles: 0, rows: 3, mapped: 1, ambiguous: 0, unmapped: 1, realigned: 0, notPaired: 0 },
      { id: 'ruc', files: 1, combinedFiles: 1, rows: 3, mapped: 2, ambiguous: 1, unmapped: 1, realigned: 0, notPaired: 0 },
    ]);
  });

  it('joins bases by key into the bases column only, never into target', async () => {
    const p = await loadProject(project());
    const [a1, a2] = p.files[0]!.units;
    expect(a1!.bases).toEqual({ uk: 'Яблуко' });
    expect(a1!.target).toBe('');
    expect(a2!.bases).toEqual({});
    expect(p.report.bases).toEqual([
      { name: 'uk', files: 2, rows: 4, matched: 1, filesWithoutSource: ['text/db/gone.loc.tsv'], keysWithoutSource: 2, realigned: 0, notPaired: 0 },
    ]);
  });

  it('applies the work file and keeps rows whose key left the source', async () => {
    const work = [WORK_HEADER, `a1\tЯблуко\treviewed\tmanual\t${sourceHash('Apple')}\tok`, 'old\tX\tedited\tmanual\t\t', ''].join('\n');
    const p = await loadProject(project({ 'work/uk/text/db/a.work.tsv': work }));
    const a1 = p.files[0]!.units[0]!;
    expect([a1.target, a1.status, a1.origin, a1.note]).toEqual(['Яблуко', 'reviewed', 'manual', 'ok']);
    expect(p.files[0]!.obsoleteWork.map((r) => r.key)).toEqual(['old']);
    expect(p.report.workFiles).toBe(1);
    expect(p.report.obsoleteWorkRows).toBe(1);
  });

  it('fails with a clear message when project.yaml is missing or a source has duplicate keys', async () => {
    await expect(loadProject(new MemFs({}))).rejects.toThrow(/project\.yaml/);
    const dup = project({ 'sources/en/text/db/a.loc.tsv': loc('a', ['k\tx\t', 'k\ty\t']) });
    await expect(loadProject(dup)).rejects.toThrow(/duplicate key "k"/);
  });
});

describe('editing', () => {
  it('sets target, status edited, origin manual and the source hash', async () => {
    const u = (await loadProject(project())).files[0]!.units[0]!;
    const e = editTarget(u, 'Яблуко');
    expect(e).toMatchObject({ target: 'Яблуко', status: 'edited', origin: 'manual', sourceHash: sourceHash('Apple') });
    expect(u.target).toBe('');
  });

  it('turns real line breaks into the literal \\n and tabs into spaces', async () => {
    const u = (await loadProject(project())).files[0]!.units[0]!;
    expect(editTarget(u, 'a\r\nb\nc\td').target).toBe('a\\nb\\nc d');
  });

  it('marks a row untranslated when the target is cleared', async () => {
    const u = editTarget((await loadProject(project())).files[0]!.units[0]!, 'x');
    expect(editTarget(u, '')).toMatchObject({ target: '', status: 'untranslated', origin: '', sourceHash: '' });
  });

  it('returns the same unit when nothing changes', async () => {
    const u = editTarget((await loadProject(project())).files[0]!.units[0]!, 'x');
    expect(editTarget(u, 'x')).toBe(u);
  });

  it('allows a status only when it fits the target', async () => {
    const u = (await loadProject(project())).files[0]!.units[0]!;
    expect(() => setStatus(u, 'reviewed')).toThrow(/empty target/);
    const e = editTarget(u, 'x');
    expect(setStatus(e, 'reviewed').status).toBe('reviewed');
    expect(() => setStatus(e, 'untranslated')).toThrow(/clear the target/);
  });

  it('counts progress by status', async () => {
    const f = (await loadProject(project())).files[0]!;
    f.units[1] = editTarget(f.units[1]!, 'Мураха');
    expect(fileProgress(f)).toEqual({ total: 3, translated: 1 });
  });
});

describe('work files', () => {
  it('names work files after the source path without its extension', async () => {
    const { config } = await loadProject(project());
    expect(workFilePath(config, 'text/db/names.loc.tsv')).toBe('work/uk/text/db/names.work.tsv');
    expect(workFilePath(config, 'lua_scripts/a.lua')).toBe('work/uk/lua_scripts/a.work.tsv');
  });

  it('writes every key, sorted, plus obsolete rows, and reloads to the same state', async () => {
    const fs = project({ 'work/uk/text/db/a.work.tsv': [WORK_HEADER, 'old\tX\tedited\tmanual\t\t', ''].join('\n') });
    const p = await loadProject(fs);
    const f = p.files[0]!;
    f.units[2] = editTarget(f.units[2]!, 'Спільне');
    expect(toWorkRows(f).map((r) => r.key)).toEqual(['a1', 'a2', 'old', 'shared']);
    const written = await saveWorkFile(fs, p.config, f);
    expect(written).toBe('work/uk/text/db/a.work.tsv');
    const rows = readWorkFile(fs.files.get(written)!);
    expect(rows.find((r) => r.key === 'a1')).toEqual({
      key: 'a1', target: '', status: 'untranslated', origin: '', sourceHash: '', note: '', prevSource: '', flags: [],
    });
    const again = await loadProject(fs);
    expect(again.files[0]!.units).toEqual(f.units);
  });
});
