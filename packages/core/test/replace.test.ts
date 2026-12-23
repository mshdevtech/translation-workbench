import { describe, expect, it } from 'vitest';
import {
  acceptRow,
  acceptUnchangedRename,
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
  { find: 'chief', replace: 'warlord' },
  { find: 'chiefs', replace: 'warlords' },
  { find: "chief's", replace: "warlord's" },
];

const run = (text: string, pairs = PAIRS, matchCase = false) => compileReplace(pairs, { matchCase }).replaceAll(text);
const hitsIn = (text: string, pairs = PAIRS) => compileReplace(pairs, {}).find(text).map((h) => h.match);

describe('caseLike', () => {
  it('copies all-lower, capitalised and all-upper case from the match', () => {
    expect(caseLike('chief', 'warlord')).toBe('warlord');
    expect(caseLike('Chief', 'warlord')).toBe('Warlord');
    expect(caseLike('CHIEF', 'warlord')).toBe('WARLORD');
  });

  it('keeps the replacement as typed for mixed case, and capitalises a one-letter match', () => {
    expect(caseLike('cHief', 'warlord')).toBe('warlord');
    expect(caseLike('A', 'the')).toBe('The');
    expect(caseLike('chief', 'Warlord')).toBe('Warlord');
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
    expect(hitsIn("Chief, chiefs and the CHIEF'S hall")).toEqual(['Chief', 'chiefs', "CHIEF'S"]);
    expect(hitsIn('mischief chiefdom chieftain')).toEqual([]);
  });

  it('treats an apostrophe between letters as part of a word', () => {
    expect(hitsIn("the chief's banner", [{ find: 'chief', replace: 'x' }])).toEqual([]);
    expect(hitsIn("'chief'", [{ find: 'chief', replace: 'x' }])).toEqual(['chief']);
  });

  it('matches next to markup but never inside it', () => {
    expect(hitsIn('\\nchief')).toEqual(['chief']);
    expect(hitsIn('[[col:yellow]]Chief[[/col]]')).toEqual(['Chief']);
    expect(hitsIn('[[url:chief]]x[[/url]] <color=chief> %n||chiefs')).toEqual(['chiefs']);
    // <Empty> is text in brackets, not a tag: its word is replaced like any other.
    expect(hitsIn('<Chief>')).toEqual(['Chief']);
  });

  it('prefers the longest phrase', () => {
    const pairs = [...PAIRS, { find: 'high chief', replace: 'high king' }];
    expect(run('High chief and chief', pairs)).toBe('High king and warlord');
  });

  it('can match case exactly instead', () => {
    expect(run('Chief chief CHIEF', PAIRS, true)).toBe('Chief warlord CHIEF');
  });

  it('replaces with the case of each hit and leaves markup alone', () => {
    expect(run("[[col:yellow]]Chief[[/col]] %n chief's.\\nCHIEFS||chief")).toBe("[[col:yellow]]Warlord[[/col]] %n warlord's.\\nWARLORDS||warlord");
  });

  // Technical check only, not an example: boundaries must work in a non-Latin script too.
  it('technical: Unicode boundaries in a non-Latin script (Cyrillic)', () => {
    const pairs = [{ find: '\u0441\u043b\u043e\u0432\u043e', replace: '\u0442\u0435\u0440\u043c\u0456\u043d' }];
    const word = '\u0421\u043b\u043e\u0432\u043e';
    const text = `${word}, \u043f\u0435\u0440\u0435${word.toLowerCase()} ${word.toLowerCase()}\u0432\u0438\u0439 \\n${word.toUpperCase()} \u043c'${word.toLowerCase()}`;
    expect(hitsIn(text, pairs)).toEqual([word, word.toUpperCase()]);
    expect(run(text, pairs)).toContain('\u0422\u0435\u0440\u043c\u0456\u043d');
    expect(run(text, pairs)).toContain('\\n\u0422\u0415\u0420\u041c\u0406\u041d');
  });
});

describe('parsePairs', () => {
  it('reads one pair per line with =, => or →, ignoring blank lines and # comments', () => {
    expect(parsePairs("chief = warlord\n\n# forms\nchiefs => warlords\nchief's → warlord's\n")).toEqual(PAIRS);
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
    'project.yaml': 'game: t\nlanguages: { source: en, target: xx }\nfolders: [{ path: text, adapter: tw-loc-tsv }]\n',
    'sources/en/text/db/a.loc.tsv': loc('a', ['a_chief\tChief\ttrue', 'a2\tThe chief\ttrue', 'a3\tChiefs\ttrue', 'a4\tNone\ttrue']),
    'sources/en/text/db/b.loc.tsv': loc('b', ['b1\tTo the chief\ttrue']),
    'work/xx/text/db/a.work.tsv': [
      WORK,
      "a2\t[[col:yellow]]Chief[[/col]] chief's\treviewed\tmanual\t\t\t\t",
      'a3\tCHIEFS %n\tneeds-review\tbase:old\t\t\tOld\t',
      'a4\tnothing\tedited\tmanual\t\t\t\t',
      'a_chief\tchief\tinherited\tbase:old\t\t\t\t',
      '',
    ].join('\n'),
    'work/xx/text/db/b.work.tsv': [WORK, 'b1\tchiefs\tedited\tmanual\t\t\t\t', ''].join('\n'),
  });
}

const NOW = new Date('2026-11-05T12:00:00Z');

describe('findHits', () => {
  it('lists every hit in target text with context, in grid order, never in keys or untranslated rows', async () => {
    const p = await loadProject(project());
    const hits = findHits(p, PAIRS);
    expect(hits.map((h) => `${h.file}:${h.key}:${h.match}>${h.replacement}`)).toEqual([
      'text/db/a.loc.tsv:a_chief:chief>warlord',
      'text/db/a.loc.tsv:a2:Chief>Warlord',
      "text/db/a.loc.tsv:a2:chief's>warlord's",
      'text/db/a.loc.tsv:a3:CHIEFS>WARLORDS',
      'text/db/b.loc.tsv:b1:chiefs>warlords',
    ]);
    expect(hits[2]).toMatchObject({ before: '[[col:yellow]]Chief[[/col]] ', after: '' });
    expect(new Set(hits.map((h) => h.id)).size).toBe(hits.length);
  });

  it('can be limited to some files or statuses', async () => {
    const p = await loadProject(project());
    expect(findHits(p, PAIRS, {}, { files: ['text/db/b.loc.tsv'] }).map((h) => h.key)).toEqual(['b1']);
    expect(findHits(p, PAIRS, {}, { statuses: ['reviewed'] }).map((h) => h.key)).toEqual(['a2', 'a2']);
  });
});

describe('applyReplace and undoReplace', () => {
  it('writes nothing, on disk or in memory, when one touched file cannot be written', async () => {
    // File a sorts first and is fine; file b gets a real line break, which a work file cannot
    // store. Before the fix, a was already written (without a log entry) when b failed.
    const fs = project();
    const p = await loadProject(fs);
    const pairs = [{ find: 'chiefs', replace: 'war\nlords' }];
    const hits = findHits(p, pairs);
    expect(new Set(hits.map((h) => h.file))).toEqual(new Set(['text/db/a.loc.tsv', 'text/db/b.loc.tsv']));
    const targets = p.files.flatMap((f) => f.units.map((u) => [u.target, u.status, u.flags.join(' ')]));
    await expect(applyReplace(fs, p, hits, { pairs, now: NOW })).rejects.toMatchObject({ code: 'format.tabOrLineBreak' });
    expect(fs.writes).toEqual([]);
    expect(p.files.flatMap((f) => f.units.map((u) => [u.target, u.status, u.flags.join(' ')]))).toEqual(targets);
    expect(await readReplaceLog(fs)).toEqual([]);
  });

  it('applies the selected hits as one operation, flags rows, and logs it in .cache/', async () => {
    const fs = project();
    const p = await loadProject(fs);
    const hits = findHits(p, PAIRS);
    const selected = hits.filter((h) => h.key !== 'a_chief');
    const r = await applyReplace(fs, p, selected, { pairs: PAIRS, now: NOW });
    expect(r).toMatchObject({ applied: 4, rows: 3, files: 2, skipped: [] });

    const a = new Map(readWorkFile(fs.files.get('work/xx/text/db/a.work.tsv')!).map((w) => [w.key, w]));
    expect(a.get('a2')).toMatchObject({ target: "[[col:yellow]]Warlord[[/col]] warlord's", status: 'edited', flags: ['bulk-replace'] });
    expect(a.get('a3')).toMatchObject({ target: 'WARLORDS %n', status: 'needs-review', prevSource: 'Old', flags: ['bulk-replace'] });
    expect(a.get('a_chief')).toMatchObject({ target: 'chief', status: 'inherited', flags: [] });
    expect(a.get('a4')!.target).toBe('nothing');

    const log = await readReplaceLog(fs);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ id: r.id, at: NOW.toISOString(), applied: 4, rows: 3, undone: false, pairs: PAIRS });
    expect(log[0]!.changes.map((c) => c.key)).toEqual(['a2', 'a3', 'b1']);
  });

  it('applies only the selected hits of a row', async () => {
    const fs = project();
    const p = await loadProject(fs);
    const one = findHits(p, PAIRS).filter((h) => h.key === 'a2' && h.match === "chief's");
    await applyReplace(fs, p, one, { pairs: PAIRS, now: NOW });
    const a2 = readWorkFile(fs.files.get('work/xx/text/db/a.work.tsv')!).find((w) => w.key === 'a2')!;
    expect(a2.target).toBe("[[col:yellow]]Chief[[/col]] warlord's");
  });

  it('skips a hit whose row changed after the preview', async () => {
    const fs = project();
    const p = await loadProject(fs);
    const hits = findHits(p, PAIRS);
    const f = p.files[1]!;
    f.units[0] = editTarget(f.units[0]!, 'other text');
    const r = await applyReplace(fs, p, hits, { pairs: PAIRS, now: NOW });
    expect(r.skipped).toEqual([{ file: 'text/db/b.loc.tsv', key: 'b1', reason: 'stale' }]);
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
    b.units[0] = editTarget(b.units[0]!, 'my own edit');
    await saveWorkFile(fs, p.config, b);
    const u = await undoReplace(fs, await loadProject(fs), r.id);
    expect(u.conflicts).toEqual([{ file: 'text/db/b.loc.tsv', key: 'b1', reason: 'editedAfter' }]);
    const rows = readWorkFile(fs.files.get('work/xx/text/db/b.work.tsv')!);
    expect(rows[0]!.target).toBe('my own edit');
    const a2 = readWorkFile(fs.files.get('work/xx/text/db/a.work.tsv')!).find((w) => w.key === 'a2')!;
    expect(a2).toMatchObject({ target: "[[col:yellow]]Chief[[/col]] chief's", status: 'reviewed', flags: [] });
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

  // M2d fix: these rows were never reviewed by a person, so the shortcut does not say "reviewed".
  it('acceptUnchangedRename restores the status the origin implies, not reviewed', async () => {
    const p = await loadProject(project());
    const u = p.files[0]!.units[0]!;
    const renamed = { ...u, status: 'needs-review' as const, target: 'x', flags: ['key-renamed:old_key', 'bulk-replace'] };
    expect(acceptUnchangedRename({ ...renamed, origin: 'base:old' })).toMatchObject({ status: 'inherited', flags: ['bulk-replace'], prevSource: '' });
    expect(acceptUnchangedRename({ ...renamed, origin: 'tm' }).status).toBe('inherited');
    expect(acceptUnchangedRename({ ...renamed, origin: 'manual' }).status).toBe('edited');
    expect(acceptUnchangedRename({ ...renamed, origin: 'deepl' }).status).toBe('mt');
    expect(() => acceptUnchangedRename({ ...renamed, prevSource: 'changed' })).toThrow(/source text changed/);
    // The normal Accept still means a person reviewed it.
    expect(acceptRow(renamed).status).toBe('reviewed');
  });
});
