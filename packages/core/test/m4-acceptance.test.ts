// M4 acceptance, glossary-driven replace (SPEC §8, built on M2c and M2d): the replace is limited to
// rows whose source contains a glossary term; it previews, applies and undoes byte-identically.
// Part 1 is a planted English test; part 2 runs on the imported reference mod with data/glossary.tsv,
// picking the entry and the word from the data (no Ukrainian is written in this test).
// The planted QA errors and the export block are in qa.test.ts and qa-uk.test.ts.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applyReplace,
  discoverForms,
  findHits,
  firstImport,
  Glossary,
  loadProject,
  type ReplaceScope,
  sourceHash,
  suggestReplacement,
  undoReplace,
  wordsIn,
} from '../src/index.ts';
import { hasData, workSnapshot } from './acceptance-helpers.ts';
import { DATA_DIR } from './corpus.ts';
import { MemFs, NodeFs } from './fs-helpers.ts';

const loc = (rows: string[]) => ['key\ttext\ttooltip', '#Loc;1;text/db/g.loc\t\t', ...rows].join('\n') + '\n';
const WORK = 'key\ttarget\tstatus\torigin\tsourceHash\tnote\tprevSource\tflags';

describe('M4 acceptance: glossary-driven replace, planted', () => {
  it('replaces the old rendering only where the source has the term, and undoes byte-identically', async () => {
    const rows: [string, string, string][] = [
      ['a', 'The chief rides', 'The leader rides'],
      ['b', 'Two chiefs met', 'Two leaders met'], // not "chief" as a whole word: out of scope
      ['c', 'Our Chief speaks', "The leader's voice"],
      ['d', 'A leader of men', 'A leader of men'], // the word without the term in the source: untouched
    ];
    const mem = new MemFs({
      'project.yaml': 'game: t\nlanguages: { source: en, target: en-GB }\nfolders: [{ path: text, adapter: tw-loc-tsv }]\n',
      'glossary.tsv': 'source\ttarget\tnote\nChief\tWarlord\t\n',
      'sources/en/text/db/g.loc.tsv': loc(rows.map(([k, s]) => `${k}\t${s}\t`)),
      'work/en-GB/text/db/g.work.tsv': [WORK, ...rows.map(([k, s, t]) => `${k}\t${t}\treviewed\tmanual\t${sourceHash(s)}\t\t\t`), ''].join('\n'),
    });
    const project = await loadProject(mem);
    const before = await workSnapshot(mem);
    const entry = project.glossary[0]!;
    const scope: ReplaceScope = { sourceTerm: entry.source };
    const d = discoverForms(project, 'leader', { scope });
    expect(d.forms.map((f) => [f.form, f.count])).toEqual([['leader', 1], ["leader's", 1]]);
    const pairs = d.forms.map((f) => ({ find: f.form, replace: suggestReplacement('leader', entry.target.toLowerCase(), f.form) }));
    const hits = findHits(project, pairs, {}, scope);
    expect(hits.map((h) => `${h.key}:${h.match}→${h.replacement}`)).toEqual(['a:leader→warlord', "c:leader's→warlord's"]);
    const result = await applyReplace(mem, project, hits, { pairs, scope });
    expect(result.applied).toBe(hits.length);
    const after = await loadProject(mem);
    expect(after.files[0]!.units.map((u) => u.target)).toEqual(['The warlord rides', 'Two leaders met', "The warlord's voice", 'A leader of men']);
    expect(new Glossary(after.glossary).missing(rows[0]![1], after.files[0]!.units[0]!.target)).toEqual([]);
    await undoReplace(mem, after, result.id);
    expect(await workSnapshot(mem)).toEqual(before);
  });
});

describe.skipIf(!hasData)('M4 acceptance: glossary-driven replace on the reference mod', { timeout: 300_000 }, () => {
  it('previews, applies and undoes byte-identically, touching only rows whose source has the term', async () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-m4-'));
    try {
      const nfs = new NodeFs(DATA_DIR, out, ['work', 'export', '.cache']);
      const { project } = await firstImport(nfs, await loadProject(nfs), 'uk');
      expect(project.glossary.length).toBeGreaterThan(0);
      const glossary = new Glossary(project.glossary);
      const before = await workSnapshot(nfs);
      // The glossary entry whose term occurs in the most translated rows.
      const rowsOf = (e: (typeof project.glossary)[number]) =>
        project.files.flatMap((f) => f.units.filter((u) => u.target !== '' && glossary.sourceHas(e, u.source)));
      const entry = [...project.glossary].sort((a, b) => rowsOf(b).length - rowsOf(a).length)[0]!;
      const scoped = rowsOf(entry);
      // The most frequent long word in those rows' targets: the rendering to replace.
      const counts = new Map<string, number>();
      for (const u of scoped) for (const w of wordsIn(u.target)) if ([...w.text].length >= 6) counts.set(w.text.toLocaleLowerCase(), (counts.get(w.text.toLocaleLowerCase()) ?? 0) + 1);
      const word = [...counts].sort((a, b) => b[1] - a[1])[0]![0];
      const scope: ReplaceScope = { sourceTerm: entry.source };
      const forms = discoverForms(project, word, { scope }).forms.filter((f) => f.form.startsWith(word));
      const pairs = forms.map((f) => ({ find: f.form, replace: suggestReplacement(word, entry.target, f.form) || entry.target }));
      const preview = findHits(project, pairs, {}, scope);
      const unscoped = findHits(project, pairs);
      console.log(
        `glossary-driven replace: ${scoped.length} rows have the term, ${forms.length} forms, ${preview.length} hits in scope (${unscoped.length} in the whole project)`,
      );
      expect(preview.length).toBeGreaterThan(0);
      const scopedKeys = new Set(scoped.map((u) => `${u.file}\u0000${u.key}`));
      expect(preview.every((h) => scopedKeys.has(`${h.file}\u0000${h.key}`))).toBe(true);
      expect(unscoped.length).toBeGreaterThanOrEqual(preview.length);
      const result = await applyReplace(nfs, project, preview, { pairs, scope });
      expect(result.applied).toBe(preview.length);
      expect(result.skipped).toEqual([]);
      await undoReplace(nfs, await loadProject(nfs), result.id);
      expect(await workSnapshot(nfs)).toEqual(before);
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  });
});
