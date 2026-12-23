// M2d acceptance (SPEC §11): planted test with English forms (chief, chiefs, chief's, and chiefdom
// as a false positive the user unticks): all stem forms are listed with correct counts; applying
// the ticked forms matches the preview; one undo restores byte-identical work files.
// Part 2 runs the same flow on the imported reference mod with a word picked from the data.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applyReplace,
  discoverForms,
  findHits,
  firstImport,
  loadProject,
  readWorkFile,
  suggestReplacement,
  undoReplace,
} from '../src/index.ts';
import { DATA_DIR } from './corpus.ts';
import { MemFs, NodeFs } from './fs-helpers.ts';
import { frequentWords, hasData, workSnapshot } from './acceptance-helpers.ts';

const loc = (name: string, rows: string[]) => ['key\ttext\ttooltip', `#Loc;1;text/db/${name}.loc\t\t`, ...rows].join('\n') + '\n';
const WORK = 'key\ttarget\tstatus\torigin\tsourceHash\tnote\tprevSource\tflags';

/**
 * 12 files. File i holds: "chief" i times (cycling through three cases), "chiefs" in even files,
 * "chief's" in every third file, "chiefdom" in files 1 to 4, plus "mischief" and forms inside
 * markup, which must never be listed. Counts are computed here independently of the code under test.
 */
function planted() {
  const files: Record<string, string> = {
    'project.yaml': 'game: t\nlanguages: { source: en, target: xx }\nfolders: [{ path: text, adapter: tw-loc-tsv }]\n',
  };
  const expected = { chief: 0, chiefs: 0, "chief's": 0, chiefdom: 0 };
  for (let i = 1; i <= 12; i++) {
    const name = `f${String(i).padStart(2, '0')}`;
    const cases = ['chief', 'Chief', 'CHIEF'];
    const rows = [
      `${name}_1\t${Array.from({ length: i }, (_, k) => cases[k % 3]).join(' and ')}.`,
      `${name}_2\t${i % 2 === 0 ? 'The chiefs gather.' : 'Nobody gathers.'}`,
      `${name}_3\t${i % 3 === 0 ? "The chief's banner." : 'A banner.'}`,
      `${name}_4\t${i <= 4 ? 'Lands of the chiefdom.' : 'Lands.'} mischief [[url:chiefs]]x[[/url]] <color=chief>`,
    ];
    expected.chief += i;
    if (i % 2 === 0) expected.chiefs++;
    if (i % 3 === 0) expected["chief's"]++;
    if (i <= 4) expected.chiefdom++;
    files[`sources/en/text/db/${name}.loc.tsv`] = loc(name, rows.map((r) => `${r.split('\t')[0]}\tSource\ttrue`));
    files[`work/xx/text/db/${name}.work.tsv`] = [WORK, ...rows.map((r) => `${r}\tedited\tmanual\t\t\t\t`), ''].join('\n');
  }
  return { fs: new MemFs(files), expected };
}

describe('M2d acceptance: planted English forms', () => {
  it('lists all stem forms with correct counts; applying the ticked forms matches the preview; undo is byte-identical', async () => {
    const { fs: mem, expected } = planted();
    const before = await workSnapshot(mem);
    const project = await loadProject(mem);

    // 1. Discover: every form that shares the stem, with the right counts. mischief is not listed.
    const { forms } = discoverForms(project, 'chief');
    expect(Object.fromEntries(forms.map((f) => [f.form, f.count]))).toEqual(expected);

    // 2. The user ticks chief, chiefs and chief's, unticks chiefdom, and types one replacement;
    //    the other replacements come from the suggestion.
    const ticked = forms.filter((f) => f.form !== 'chiefdom');
    const pairs = ticked.map((f) => ({ find: f.form, replace: suggestReplacement('chief', 'warlord', f.form) }));
    expect(pairs).toEqual([
      { find: 'chief', replace: 'warlord' },
      { find: 'chiefs', replace: 'warlords' },
      { find: "chief's", replace: "warlord's" },
    ]);

    // 3. Preview and apply: the applied count equals the preview count, which equals the listed counts.
    const hits = findHits(project, pairs);
    expect(hits.length).toBe(expected.chief + expected.chiefs + expected["chief's"]);
    const result = await applyReplace(mem, project, hits, { pairs });
    expect(result.applied).toBe(hits.length);
    const f04 = new Map(readWorkFile(await mem.read('work/xx/text/db/f04.work.tsv')).map((r) => [r.key, r.target]));
    expect(f04.get('f04_1')).toBe('warlord and Warlord and WARLORD and warlord.');
    expect(f04.get('f04_4')).toBe('Lands of the chiefdom. mischief [[url:chiefs]]x[[/url]] <color=chief>');
    expect(discoverForms(await loadProject(mem), 'chief').forms.map((f) => [f.form, f.count])).toEqual([['chiefdom', 4]]);

    // 4. One undo restores byte-identical work files.
    await undoReplace(mem, await loadProject(mem), result.id);
    expect(await workSnapshot(mem)).toEqual(before);
  });
});

describe.skipIf(!hasData)('M2d acceptance: imported reference mod', { timeout: 300_000 }, () => {
  it('discovers the forms of a frequent word, applies the ones that start with it, and undoes', async () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-m2d-'));
    try {
      const nfs = new NodeFs(DATA_DIR, out, ['work', 'export', '.cache']);
      const { project } = await firstImport(nfs, await loadProject(nfs), 'uk');
      const before = await workSnapshot(nfs);
      // The most frequent long word that has at least 3 forms starting with it.
      let word = '';
      let forms: ReturnType<typeof discoverForms>['forms'] = [];
      let ms = 0;
      for (const { word: w } of frequentWords(project).slice(0, 30)) {
        const t0 = performance.now();
        const d = discoverForms(project, w);
        ms = Math.round(performance.now() - t0);
        if (d.forms.filter((f) => f.form.startsWith(w)).length >= 3) {
          word = w;
          forms = d.forms;
          break;
        }
      }
      expect(word).not.toBe('');
      const ticked = forms.filter((f) => f.form.startsWith(word));
      console.log(`real data: ${forms.length} forms share the stem of a frequent word, ${ticked.length} start with it (${ticked.reduce((n, f) => n + f.count, 0)} hits), ${ms} ms`);
      expect(ms).toBeLessThan(3_000);
      const pairs = ticked.map((f) => ({ find: f.form, replace: suggestReplacement(word, 'REPLACED', f.form) }));
      const hits = findHits(project, pairs);
      expect(hits.length).toBe(ticked.reduce((n, f) => n + f.count, 0));
      const result = await applyReplace(nfs, project, hits, { pairs });
      expect(result.applied).toBe(hits.length);
      await undoReplace(nfs, await loadProject(nfs), result.id);
      expect(await workSnapshot(nfs)).toEqual(before);
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  });
});
