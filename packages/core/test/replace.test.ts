import { describe, expect, it } from 'vitest';
import {
  acceptRow,
  applyReplace,
  caseLike,
  compileReplace,
  editTarget,
  findHits,
  isUnchangedRename,
  loadProject,
  parsePairs,
  protectedSpans,
  readReplaceLog,
  readWorkFile,
  saveWorkFile,
  setStatus,
  undoReplace,
} from '../src/index.ts';
import { MemFs } from './fs-helpers.ts';

const PAIRS = [
  { find: 'вождь', replace: 'ватажок' },
  { find: 'вождя', replace: 'ватажка' },
  { find: 'вождю', replace: 'ватажку' },
];

const run = (text: string, pairs = PAIRS, matchCase = false) => compileReplace(pairs, { matchCase }).replaceAll(text);
const hitsIn = (text: string, pairs = PAIRS) => compileReplace(pairs, {}).find(text).map((h) => h.match);

describe('caseLike', () => {
  it('copies all-lower, capitalised and all-upper case from the match', () => {
    expect(caseLike('вождь', 'ватажок')).toBe('ватажок');
    expect(caseLike('Вождь', 'ватажок')).toBe('Ватажок');
    expect(caseLike('ВОЖДЬ', 'ватажок')).toBe('ВАТАЖОК');
  });

  it('keeps the replacement as typed for mixed case, and capitalises a one-letter match', () => {
    expect(caseLike('вОждь', 'ватажок')).toBe('ватажок');
    expect(caseLike('Я', 'ми')).toBe('Ми');
    expect(caseLike('вождь', 'Ватажок')).toBe('Ватажок');
  });
});

describe('protectedSpans', () => {
  it('finds [[...]], %n/%d/%+n, <...>, literal \\n and ||', () => {
    const t = '[[col:yellow]]x[[/col]] %n %+d <p> a\\nb ||c';
    const spans = protectedSpans(t).map(([s, e]) => t.slice(s, e));
    expect(spans).toEqual(['[[col:yellow]]', '[[/col]]', '%n', '%+d', '<p>', '\\n', '||']);
  });
});

describe('whole-word matching (Unicode, no \\b)', () => {
  it('finds every form, whole words only, any case', () => {
    expect(hitsIn('Вождь, вождя і ВОЖДЮ')).toEqual(['Вождь', 'вождя', 'ВОЖДЮ']);
    expect(hitsIn('превождь вождьові вождяк')).toEqual([]);
  });

  it('treats an apostrophe between letters as part of a word', () => {
    expect(hitsIn("м'ясо ясо", [{ find: 'ясо', replace: 'x' }])).toEqual(['ясо']);
    expect(hitsIn("'вождь'")).toEqual(['вождь']);
  });

  it('matches next to markup but never inside it', () => {
    expect(hitsIn('\\nвождь')).toEqual(['вождь']);
    expect(hitsIn('[[col:yellow]]Вождь[[/col]]')).toEqual(['Вождь']);
    expect(hitsIn('[[url:вождь]]x[[/url]] <вождь> %n||вождя')).toEqual(['вождя']);
  });

  it('prefers the longest phrase', () => {
    const pairs = [...PAIRS, { find: 'великий вождь', replace: 'великий отаман' }];
    expect(run('Великий вождь і вождь', pairs)).toBe('Великий отаман і ватажок');
  });

  it('can match case exactly instead', () => {
    expect(run('Вождь вождь ВОЖДЬ', PAIRS, true)).toBe('Вождь ватажок ВОЖДЬ');
  });

  it('replaces with the case of each hit and leaves markup alone', () => {
    expect(run('[[col:yellow]]Вождь[[/col]] %n вождю.\\nВОЖДЯ||вождь')).toBe('[[col:yellow]]Ватажок[[/col]] %n ватажку.\\nВАТАЖКА||ватажок');
  });

  it('works for Latin text too', () => {
    expect(hitsIn('Chief chiefs chief.', [{ find: 'chief', replace: 'leader' }])).toEqual(['Chief', 'chief']);
  });
});

describe('parsePairs', () => {
  it('reads one pair per line with =, => or →, ignoring blank lines and # comments', () => {
    expect(parsePairs('вождь = ватажок\n\n# forms\nвождя => ватажка\nвождю → ватажку\n')).toEqual(PAIRS);
  });

  it('rejects an empty find, a duplicate find, and markup in a find', () => {
    expect(() => parsePairs('= x')).toThrow(/line 1/);
    expect(() => parsePairs('a = b\nA = c')).toThrow(/twice/);
    expect(() => parsePairs('%n = x')).toThrow(/markup/);
    expect(() => parsePairs('just text')).toThrow(/line 1/);
  });
});

// A small project with work: rows in several statuses, markup, and a key that contains the word.
const loc = (name: string, rows: string[]) => ['key\ttext\ttooltip', `#Loc;1;text/db/${name}.loc\t\t`, ...rows].join('\n') + '\n';
const WORK = 'key\ttarget\tstatus\torigin\tsourceHash\tnote\tprevSource\tflags';

function project() {
  return new MemFs({
    'project.yaml': 'game: t\nlanguages: { source: en, target: uk }\nfolders: [{ path: text, adapter: tw-loc-tsv }]\n',
    'sources/en/text/db/a.loc.tsv': loc('a', ['a_vozhd\tChief\ttrue', 'a2\tThe chief\ttrue', 'a3\tChiefs\ttrue', 'a4\tNone\ttrue']),
    'sources/en/text/db/b.loc.tsv': loc('b', ['b1\tTo the chief\ttrue']),
    'work/uk/text/db/a.work.tsv': [
      WORK,
      'a2\t[[col:yellow]]Вождь[[/col]] вождя\treviewed\tmanual\t\t\t\t',
      'a3\tВОЖДЮ %n\tneeds-review\tbase:uk\t\t\tOld\t',
      'a4\tнічого\tedited\tmanual\t\t\t\t',
      'a_vozhd\tвождь\tinherited\tbase:uk\t\t\t\t',
      '',
    ].join('\n'),
    'work/uk/text/db/b.work.tsv': [WORK, 'b1\tвождю\tedited\tmanual\t\t\t\t', ''].join('\n'),
  });
}

const NOW = new Date('2026-11-05T12:00:00Z');

describe('findHits', () => {
  it('lists every hit in target text with context, in grid order, never in keys or untranslated rows', async () => {
    const p = await loadProject(project());
    const hits = findHits(p, PAIRS);
    expect(hits.map((h) => `${h.file}:${h.key}:${h.match}>${h.replacement}`)).toEqual([
      'text/db/a.loc.tsv:a_vozhd:вождь>ватажок',
      'text/db/a.loc.tsv:a2:Вождь>Ватажок',
      'text/db/a.loc.tsv:a2:вождя>ватажка',
      'text/db/a.loc.tsv:a3:ВОЖДЮ>ВАТАЖКУ',
      'text/db/b.loc.tsv:b1:вождю>ватажку',
    ]);
    expect(hits[2]).toMatchObject({ before: '[[col:yellow]]Вождь[[/col]] ', after: '' });
    expect(new Set(hits.map((h) => h.id)).size).toBe(hits.length);
  });

  it('can be limited to some files or statuses', async () => {
    const p = await loadProject(project());
    expect(findHits(p, PAIRS, {}, { files: ['text/db/b.loc.tsv'] }).map((h) => h.key)).toEqual(['b1']);
    expect(findHits(p, PAIRS, {}, { statuses: ['reviewed'] }).map((h) => h.key)).toEqual(['a2', 'a2']);
  });
});

describe('applyReplace and undoReplace', () => {
  it('applies the selected hits as one operation, flags rows, and logs it in .cache/', async () => {
    const fs = project();
    const p = await loadProject(fs);
    const hits = findHits(p, PAIRS);
    const selected = hits.filter((h) => h.key !== 'a_vozhd');
    const r = await applyReplace(fs, p, selected, { pairs: PAIRS, now: NOW });
    expect(r).toMatchObject({ applied: 4, rows: 3, files: 2, skipped: [] });

    const a = new Map(readWorkFile(fs.files.get('work/uk/text/db/a.work.tsv')!).map((w) => [w.key, w]));
    expect(a.get('a2')).toMatchObject({ target: '[[col:yellow]]Ватажок[[/col]] ватажка', status: 'edited', flags: ['bulk-replace'] });
    expect(a.get('a3')).toMatchObject({ target: 'ВАТАЖКУ %n', status: 'needs-review', prevSource: 'Old', flags: ['bulk-replace'] });
    expect(a.get('a_vozhd')).toMatchObject({ target: 'вождь', status: 'inherited', flags: [] });
    expect(a.get('a4')!.target).toBe('нічого');

    const log = await readReplaceLog(fs);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ id: r.id, at: NOW.toISOString(), applied: 4, rows: 3, undone: false, pairs: PAIRS });
    expect(log[0]!.changes.map((c) => c.key)).toEqual(['a2', 'a3', 'b1']);
  });

  it('applies only the selected hits of a row', async () => {
    const fs = project();
    const p = await loadProject(fs);
    const one = findHits(p, PAIRS).filter((h) => h.key === 'a2' && h.match === 'вождя');
    await applyReplace(fs, p, one, { pairs: PAIRS, now: NOW });
    const a2 = readWorkFile(fs.files.get('work/uk/text/db/a.work.tsv')!).find((w) => w.key === 'a2')!;
    expect(a2.target).toBe('[[col:yellow]]Вождь[[/col]] ватажка');
  });

  it('skips a hit whose row changed after the preview', async () => {
    const fs = project();
    const p = await loadProject(fs);
    const hits = findHits(p, PAIRS);
    const f = p.files[1]!;
    f.units[0] = editTarget(f.units[0]!, 'інший текст');
    const r = await applyReplace(fs, p, hits, { pairs: PAIRS, now: NOW });
    expect(r.skipped).toEqual([{ file: 'text/db/b.loc.tsv', key: 'b1', reason: 'target changed since the preview' }]);
    expect(r.applied).toBe(4);
  });

  it('undo restores byte-identical work files and marks the entry undone', async () => {
    const fs = project();
    const before = new Map([...fs.files].filter(([k]) => k.startsWith('work/')).map(([k, v]) => [k, Buffer.from(v).toString('hex')]));
    const p = await loadProject(fs);
    const r = await applyReplace(fs, p, findHits(p, PAIRS), { pairs: PAIRS, now: NOW });
    const u = await undoReplace(fs, await loadProject(fs), r.id);
    expect(u).toMatchObject({ restoredFiles: 2, conflicts: [] });
    for (const [k, v] of before) expect(Buffer.from(fs.files.get(k)!).toString('hex'), k).toBe(v);
    expect((await readReplaceLog(fs))[0]!.undone).toBe(true);
    await expect(undoReplace(fs, await loadProject(fs), r.id)).rejects.toThrow(/already undone/);
  });

  it('undo keeps a row edited after the replace and reports it', async () => {
    const fs = project();
    let p = await loadProject(fs);
    const r = await applyReplace(fs, p, findHits(p, PAIRS), { pairs: PAIRS, now: NOW });
    p = await loadProject(fs);
    const b = p.files[1]!;
    b.units[0] = editTarget(b.units[0]!, 'моя правка');
    await saveWorkFile(fs, p.config, b);
    const u = await undoReplace(fs, await loadProject(fs), r.id);
    expect(u.conflicts).toEqual([{ file: 'text/db/b.loc.tsv', key: 'b1', reason: 'edited after the replace; kept' }]);
    const rows = readWorkFile(fs.files.get('work/uk/text/db/b.work.tsv')!);
    expect(rows[0]!.target).toBe('моя правка');
    const a2 = readWorkFile(fs.files.get('work/uk/text/db/a.work.tsv')!).find((w) => w.key === 'a2')!;
    expect(a2).toMatchObject({ target: '[[col:yellow]]Вождь[[/col]] вождя', status: 'reviewed', flags: [] });
  });
});

describe('bulk-replace flag and accepting', () => {
  it('is cleared when the row is accepted or edited by hand', async () => {
    const fs = project();
    const p = await loadProject(fs);
    await applyReplace(fs, p, findHits(p, PAIRS), { pairs: PAIRS, now: NOW });
    const a2 = (await loadProject(fs)).files[0]!.units.find((u) => u.key === 'a2')!;
    expect(a2.flags).toEqual(['bulk-replace']);
    expect(acceptRow(a2).flags).toEqual([]);
    expect(setStatus(a2, 'reviewed').flags).toEqual([]);
    expect(editTarget(a2, 'x').flags).toEqual([]);
  });

  it('isUnchangedRename: a key-renamed row with no source change', async () => {
    const p = await loadProject(project());
    const u = p.files[0]!.units[0]!;
    const renamed = { ...u, status: 'needs-review' as const, target: 'x', flags: ['key-renamed:old_key'] };
    expect(isUnchangedRename(renamed)).toBe(true);
    expect(isUnchangedRename({ ...renamed, prevSource: 'Old text' })).toBe(false);
    expect(isUnchangedRename({ ...renamed, flags: ['key-renamed:old_key', 'source-changed'] })).toBe(false);
    expect(isUnchangedRename({ ...renamed, flags: [] })).toBe(false);
    expect(isUnchangedRename({ ...renamed, status: 'reviewed' })).toBe(false);
  });
});
