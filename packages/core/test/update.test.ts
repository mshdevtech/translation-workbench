import { describe, expect, it } from 'vitest';
import {
  acceptRow,
  editTarget,
  firstImport,
  isWhitespaceOnly,
  loadProject,
  matchRenames,
  readWorkFile,
  saveWorkFile,
  setStatus,
  sourceHash,
  updateSource,
  wordDiff,
} from '../src/index.ts';
import { MemFs } from './fs-helpers.ts';

const loc = (name: string, rows: string[]) =>
  ['key\ttext\ttooltip', `#Loc;1;text/db/${name}.loc\t\t`, ...rows].join('\n') + '\n';

const YAML = `
game: test
languages: { source: en, target: uk }
folders: [{ path: text, adapter: tw-loc-tsv }]
versions:
  - id: v1
    sources: { en: versions/v1/sources/en }
bases:
  - name: uk
    made_from: v1
`;

/**
 * v1 → current, file a:  k1 unchanged · k2 whitespace only · k3 changed · rus_naval_boat renamed
 * to naval_rus_boat · gone removed · fresh new · blank has an empty base text.
 * File b exists only in v1, file c only in the current source. The base also has an orphan key.
 */
function project(yaml = YAML) {
  return new MemFs({
    'project.yaml': yaml,
    'versions/v1/sources/en/text/db/a.loc.tsv': loc('a', [
      'k1\tApple\ttrue',
      'k2\tAnt  hill\ttrue',
      'k3\tAxe\ttrue',
      'rus_naval_boat\tBoat\ttrue',
      'gone\tGone\ttrue',
      'blank\tBlank\ttrue',
    ]),
    'versions/v1/sources/en/text/db/b.loc.tsv': loc('b', ['bx\tOld table\ttrue']),
    'sources/en/text/db/a.loc.tsv': loc('a', [
      'k1\tApple\ttrue',
      'k2\tAnt hill\ttrue',
      'k3\tAxe!\ttrue',
      'naval_rus_boat\tBoat\ttrue',
      'fresh\tFresh\ttrue',
      'blank\tBlank\ttrue',
    ]),
    'sources/en/text/db/c.loc.tsv': loc('c', ['c1\tNew table\ttrue']),
    'bases/uk/text/db/a.loc.tsv': loc('a', [
      'k1\tЯблуко\ttrue',
      'k2\tМурашник\ttrue',
      'k3\tСокира\ttrue',
      'rus_naval_boat\tЧовен\ttrue',
      'gone\tЗникле\ttrue',
      'blank\t\ttrue',
      'orphan\tСирота\ttrue',
    ]),
    'bases/uk/text/db/b.loc.tsv': loc('b', ['bx\tСтара таблиця\ttrue']),
  });
}

const workOf = (fs: MemFs, p: string) => new Map(readWorkFile(fs.files.get(p)!).map((r) => [r.key, r]));

describe('matchRenames', () => {
  it('matches keys whose _-separated parts are the same multiset, unique in both directions', () => {
    expect(
      matchRenames(
        ['land_mk_rus_naval_t1', 'a_b', 'b_a_x', 'dup_one_x'],
        ['land_mk_naval_rus_t1', 'b_a', 'a_b_x', 'x_one_dup', 'one_dup_x'],
      ),
    ).toEqual(
      new Map([
        ['land_mk_rus_naval_t1', 'land_mk_naval_rus_t1'],
        ['a_b', 'b_a'],
        ['b_a_x', 'a_b_x'],
      ]),
    );
  });

  it('counts repeated parts, so a_a_b does not match a_b_b', () => {
    expect(matchRenames(['a_a_b'], ['a_b_b']).size).toBe(0);
  });
});

describe('isWhitespaceOnly', () => {
  it('is true when texts differ only in whitespace runs and ends, CR and NBSP included', () => {
    expect(isWhitespaceOnly('Spiesser  (Early)', 'Spiesser (Early)')).toBe(true);
    expect(isWhitespaceOnly('Unlawful Territory', 'Unlawful Territory\r')).toBe(true);
    expect(isWhitespaceOnly('a b', 'a b')).toBe(true);
    expect(isWhitespaceOnly(' a', 'a ')).toBe(true);
  });

  it('is false for equal texts, real changes, and a change of the literal \\n', () => {
    expect(isWhitespaceOnly('a b', 'a b')).toBe(false);
    expect(isWhitespaceOnly('a b', 'a c')).toBe(false);
    expect(isWhitespaceOnly('a\\nb', 'a b')).toBe(false);
    expect(isWhitespaceOnly('ab', 'a b')).toBe(false);
  });
});

describe('wordDiff', () => {
  it('marks removed and added words, keeping the rest', () => {
    expect(wordDiff('Hinder a rival agent', 'Hinder an enemy agent')).toEqual([
      { op: 'same', text: 'Hinder ' },
      { op: 'del', text: 'a rival' },
      { op: 'add', text: 'an enemy' },
      { op: 'same', text: ' agent' },
    ]);
  });

  it('handles empty sides and Cyrillic words', () => {
    expect(wordDiff('', 'Нове')).toEqual([{ op: 'add', text: 'Нове' }]);
    expect(wordDiff('Старе слово', 'Старе')).toEqual([
      { op: 'same', text: 'Старе' },
      { op: 'del', text: ' слово' },
    ]);
  });
});

describe('firstImport with made_from', () => {
  it('imports the base against the old version, then updates to the current source', async () => {
    const fs = project();
    const { report } = await firstImport(fs, await loadProject(fs), 'uk');
    expect(report).toMatchObject({
      base: 'uk',
      fromVersion: 'v1',
      imported: 6,
      baseEmpty: 1,
      baseKeysWithoutSource: 1,
      unchanged: 2,
      changed: 1,
      whitespaceOnly: 1,
      renamed: 1,
      added: 2,
      removed: 2,
      obsoleteRows: 3,
    });

    const a = workOf(fs, 'work/uk/text/db/a.work.tsv');
    expect([...a.keys()]).toEqual(['blank', 'fresh', 'k1', 'k2', 'k3', 'naval_rus_boat']);
    expect(a.get('k1')).toEqual({
      key: 'k1', target: 'Яблуко', status: 'inherited', origin: 'base:uk', sourceHash: sourceHash('Apple'), note: '', prevSource: '', flags: [],
    });
    expect(a.get('k2')).toMatchObject({
      target: 'Мурашник', status: 'inherited', sourceHash: sourceHash('Ant hill'), prevSource: 'Ant  hill', flags: ['source-whitespace'],
    });
    expect(a.get('k3')).toMatchObject({ target: 'Сокира', status: 'needs-review', sourceHash: sourceHash('Axe!'), prevSource: 'Axe' });
    expect(a.get('naval_rus_boat')).toMatchObject({
      target: 'Човен', status: 'needs-review', origin: 'base:uk', sourceHash: sourceHash('Boat'), prevSource: '', flags: ['key-renamed:rus_naval_boat'],
    });
    expect(a.get('fresh')).toMatchObject({ target: '', status: 'untranslated', sourceHash: '' });
    expect(a.get('blank')).toMatchObject({ target: '', status: 'untranslated' });

    expect([...workOf(fs, 'work/uk/text/db/c.work.tsv').keys()]).toEqual(['c1']);
    expect([...workOf(fs, 'work/_obsolete/text/db/a.work.tsv').keys()]).toEqual(['gone', 'orphan']);
    expect(workOf(fs, 'work/_obsolete/text/db/a.work.tsv').get('gone')).toMatchObject({ target: 'Зникле', origin: 'base:uk' });
    expect([...workOf(fs, 'work/_obsolete/text/db/b.work.tsv').keys()]).toEqual(['bx']);
  });

  it('marks the whole import reviewed when asked', async () => {
    const fs = project();
    await firstImport(fs, await loadProject(fs), 'uk', { status: 'reviewed' });
    const a = workOf(fs, 'work/uk/text/db/a.work.tsv');
    expect(a.get('k1')!.status).toBe('reviewed');
    expect(a.get('k3')!.status).toBe('needs-review');
  });

  it('without made_from joins the base to the current source and detects nothing as changed', async () => {
    const fs = project(YAML.replace('    made_from: v1\n', ''));
    const { report } = await firstImport(fs, await loadProject(fs), 'uk');
    // rus_naval_boat (base) still matches naval_rus_boat (source) by key parts: §10 step 4.
    expect(report).toMatchObject({ fromVersion: undefined, imported: 3, changed: 0, renamed: 1, baseKeysWithoutSource: 3 });
    expect(workOf(fs, 'work/uk/text/db/a.work.tsv').get('k3')).toMatchObject({ status: 'inherited', sourceHash: sourceHash('Axe!') });
  });

  it('returns a reloaded project whose units carry the imported state', async () => {
    const fs = project();
    const { project: p } = await firstImport(fs, await loadProject(fs), 'uk');
    const k2 = p.files.find((f) => f.path === 'text/db/a.loc.tsv')!.units.find((u) => u.key === 'k2')!;
    expect(k2).toMatchObject({ target: 'Мурашник', prevSource: 'Ant  hill', flags: ['source-whitespace'] });
  });

  it('refuses when every file already has translations', async () => {
    const fs = project();
    await firstImport(fs, await loadProject(fs), 'uk');
    // c.loc.tsv got nothing from the base, so it is still new; give it a translation too.
    const p = await loadProject(fs);
    const c = p.files.find((f) => f.path === 'text/db/c.loc.tsv')!;
    c.units[0] = editTarget(c.units[0]!, 'Нова таблиця');
    await saveWorkFile(fs, p.config, c);
    await expect(firstImport(fs, await loadProject(fs), 'uk')).rejects.toThrow(/already has translations/);
  });

  it('pairs strings of a script by the code around them, and leaves out what it cannot pair', async () => {
    const fs = project();
    const put = (p: string, text: string) => fs.files.set(p, new TextEncoder().encode(text));
    put('project.yaml', fs.text('project.yaml').replace(/^folders:.*$/m, (l) => (l.includes('[') ? l.replace('[', '[{ path: lua, adapter: lua }, ') : `${l}\n  - { path: lua, adapter: lua }`)));
    const show = 'function Show(u)\n  u:SetStateText("Shown");\nend\n';
    const en = `function Check(u)\n  u:SetStateText("First");\n  if a then u:SetTooltipText("Second") end\nend\n${show}`;
    put('versions/v1/sources/en/lua/e.lua', en);
    put('sources/en/lua/e.lua', en);
    put('bases/uk/lua/e.lua', `function Check(u)\n  old_call(b, "Нульовий рядок", c, d, e, f);\n  u:SetStateText("Перший");\n  if a then u:SetTooltipText("Другий") end\nend\n${show.replace('Shown', 'Показано')}`);
    const { project: p, report } = await firstImport(fs, await loadProject(fs), 'uk');
    expect(report.misaligned).toBe(1);
    const e = p.files.find((f) => f.path === 'lua/e.lua')!.units;
    expect(e.map((u) => [u.key, u.target, u.status])).toEqual([
      ['Check+#1', 'Перший', 'inherited'],
      ['Check+#2', 'Другий', 'inherited'],
      ['Show+#1', 'Показано', 'inherited'],
    ]);
  });

  it('fills files added later and never touches files already worked on (M6: Lua scripts)', async () => {
    const fs = project();
    await firstImport(fs, await loadProject(fs), 'uk');
    const before = new Map([...fs.files].filter(([k]) => k.startsWith('work/')).map(([k, v]) => [k, new TextDecoder().decode(v)]));
    // A new table appears in the source, the version and the base (as the lua folders did).
    fs.files.set('versions/v1/sources/en/text/db/d.loc.tsv', new TextEncoder().encode(loc('d', ['d1\tOld new text\ttrue', 'd2\tSame\ttrue'])));
    fs.files.set('sources/en/text/db/d.loc.tsv', new TextEncoder().encode(loc('d', ['d1\tNew new text\ttrue', 'd2\tSame\ttrue'])));
    fs.files.set('bases/uk/text/db/d.loc.tsv', new TextEncoder().encode(loc('d', ['d1\tСтарий текст\ttrue', 'd2\tТой самий\ttrue'])));
    const { project: after, report } = await firstImport(fs, await loadProject(fs), 'uk');
    expect(report).toMatchObject({ imported: 2, changed: 1 });
    const d = after.files.find((f) => f.path === 'text/db/d.loc.tsv')!.units;
    expect(d.map((u) => [u.key, u.target, u.status, u.prevSource])).toEqual([
      ['d1', 'Старий текст', 'needs-review', 'Old new text'],
      ['d2', 'Той самий', 'inherited', ''],
    ]);
    for (const [k, text] of before) expect(new TextDecoder().decode(fs.files.get(k)!), k).toBe(text);
  });
});

describe('updateSource', () => {
  /**
   * After the first import (and an edit of `fresh`), a new release: k1 changed, k3 whitespace-only
   * (but k3 is still in review from the import), naval_rus_boat renamed again to boat_rus_naval,
   * brand_new added, table c removed (untranslated only), table d added.
   */
  async function imported() {
    const fs = project();
    await firstImport(fs, await loadProject(fs), 'uk');
    let p = await loadProject(fs);
    const a = p.files.find((f) => f.path === 'text/db/a.loc.tsv')!;
    const i = a.units.findIndex((u) => u.key === 'fresh');
    a.units[i] = editTarget(a.units[i]!, 'Свіже');
    const { saveWorkFile } = await import('../src/index.ts');
    await saveWorkFile(fs, p.config, a);
    p = await loadProject(fs);
    const next = new MemFs({
      'text/db/a.loc.tsv': loc('a', [
        'k1\tApple pie\ttrue',
        'k2\tAnt hill\ttrue',
        'k3\t Axe! \ttrue',
        'boat_rus_naval\tBoat\ttrue',
        'fresh\tFresh\ttrue',
        'blank\tBlank\ttrue',
        'brand_new\tBrand new\ttrue',
      ]),
      'text/db/d.loc.tsv': loc('d', ['d1\tD\ttrue']),
      'lua_scripts/s.lua': 'x = 1\n',
    });
    return { fs, p, next };
  }

  it('reports exact counts and moves rows as §10 says', async () => {
    const { fs, p, next } = await imported();
    const before = fs.text('work/uk/text/db/a.work.tsv').split('\n');
    const { report } = await updateSource(fs, p, next);
    expect(report).toMatchObject({ unchanged: 3, changed: 1, whitespaceOnly: 1, renamed: 1, added: 2, removed: 0, removedEmpty: 1, obsoleteRows: 0 });

    const a = workOf(fs, 'work/uk/text/db/a.work.tsv');
    expect(a.get('k1')).toMatchObject({ status: 'needs-review', prevSource: 'Apple', sourceHash: sourceHash('Apple pie') });
    // k3 was still in review: it keeps the text its target was made for, and gets no whitespace flag.
    expect(a.get('k3')).toMatchObject({ status: 'needs-review', prevSource: 'Axe', sourceHash: sourceHash(' Axe! '), flags: [] });
    // A second rename records the key it had just before this update.
    expect(a.get('boat_rus_naval')).toMatchObject({ target: 'Човен', status: 'needs-review', flags: ['key-renamed:naval_rus_boat'] });
    expect(a.get('fresh')).toMatchObject({ target: 'Свіже', status: 'edited' });
    expect(a.get('brand_new')).toMatchObject({ status: 'untranslated' });

    // Work files differ only on the rows that changed.
    const after = fs.text('work/uk/text/db/a.work.tsv').split('\n');
    const changedKeys = new Set(['k1', 'k3', 'naval_rus_boat', 'boat_rus_naval', 'brand_new']);
    const strip = (lines: string[]) => lines.filter((l) => !changedKeys.has(l.split('\t')[0]!));
    expect(strip(after)).toEqual(strip(before));
  });

  it('replaces sources/ wholesale and removes the work file of a removed source file', async () => {
    const { fs, p, next } = await imported();
    await updateSource(fs, p, next);
    expect(await fs.list('sources/en')).toEqual(['lua_scripts/s.lua', 'text/db/a.loc.tsv', 'text/db/d.loc.tsv']);
    expect(fs.text('sources/en/text/db/a.loc.tsv')).toBe(new TextDecoder().decode(await next.read('text/db/a.loc.tsv')));
    expect(fs.files.has('work/uk/text/db/c.work.tsv')).toBe(false);
    expect(await fs.list('versions/v1/sources/en')).toEqual(['text/db/a.loc.tsv', 'text/db/b.loc.tsv']);
  });

  it('a second identical update changes nothing', async () => {
    const { fs, p, next } = await imported();
    const { project: p2 } = await updateSource(fs, p, next);
    const snapshot = new Map([...fs.files].map(([k, v]) => [k, Buffer.from(v).toString('base64')]));
    const { report } = await updateSource(fs, p2, next);
    expect(report).toMatchObject({ changed: 0, whitespaceOnly: 0, renamed: 0, added: 0, removed: 0 });
    for (const [k, v] of fs.files) expect(Buffer.from(v).toString('base64'), k).toBe(snapshot.get(k));
  });
});

describe('load-time check', () => {
  it('sends a translated row whose source changed outside the app to review', async () => {
    const fs = project();
    await firstImport(fs, await loadProject(fs), 'uk');
    fs.files.set('sources/en/text/db/a.loc.tsv', new TextEncoder().encode(loc('a', ['k1\tApple tree\ttrue'])));
    const p = await loadProject(fs);
    const k1 = p.files[0]!.units[0]!;
    expect(k1).toMatchObject({ status: 'needs-review', prevSource: '' });
    expect(k1.flags).toContain('source-changed');
    expect(p.report.sourceChangedOutside).toBe(1);
  });
});

describe('accepting a row in review', () => {
  async function inReview() {
    const fs = project();
    const { project: p } = await firstImport(fs, await loadProject(fs), 'uk');
    const units = p.files[0]!.units;
    return { k3: units.find((u) => u.key === 'k3')!, boat: units.find((u) => u.key === 'naval_rus_boat')!, k2: units.find((u) => u.key === 'k2')! };
  }

  it('Accept sets reviewed and clears prevSource and the review flags', async () => {
    const { k3, boat, k2 } = await inReview();
    expect(acceptRow(k3)).toMatchObject({ status: 'reviewed', prevSource: '', target: 'Сокира' });
    expect(acceptRow(boat)).toMatchObject({ status: 'reviewed', flags: [] });
    expect(acceptRow(k2)).toMatchObject({ status: 'reviewed', prevSource: '', flags: [] });
  });

  it('editing the target or setting a status by hand also accepts', async () => {
    const { k3, boat } = await inReview();
    expect(editTarget(k3, 'Сокира!')).toMatchObject({ status: 'edited', prevSource: '', flags: [] });
    expect(setStatus(boat, 'edited')).toMatchObject({ status: 'edited', flags: [] });
  });
});
