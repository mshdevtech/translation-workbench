// M2c acceptance (SPEC §11): one word with 6 forms replaced in 20 files; the preview count equals
// the applied count; keys and markup are untouched; one undo restores byte-identical work files.
// Part 1 is a planted project in English and runs everywhere (CI too). Part 2 repeats the check
// on the imported reference mod when data/ is present, with a word picked from the data itself
// (the most frequent long word), so the test holds no words of any particular language.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applyReplace,
  findHits,
  firstImport,
  loadProject,
  protectedSpans,
  readReplaceLog,
  readWorkFile,
  sourceHash,
  undoReplace,
} from '../src/index.ts';
import { frequentWord, hasData, workSnapshot } from './acceptance-helpers.ts';
import { DATA_DIR } from './corpus.ts';
import { MemFs, NodeFs } from './fs-helpers.ts';

// "chief" → "warlord", in 6 forms.
const PAIRS = [
  { find: 'chief', replace: 'warlord' },
  { find: 'chiefs', replace: 'warlords' },
  { find: "chief's", replace: "warlord's" },
  { find: 'chieftain', replace: 'warlord' },
  { find: 'chieftains', replace: 'warlords' },
  { find: "chieftain's", replace: "warlord's" },
];

const loc = (name: string, rows: string[]) => ['key\ttext\ttooltip', `#Loc;1;text/db/${name}.loc\t\t`, ...rows].join('\n') + '\n';
const WORK = 'key\ttarget\tstatus\torigin\tsourceHash\tnote\tprevSource\tflags';

/**
 * 25 files; 20 of them hold the word, 5 are controls without it. Per word file: 9 hits (all 6
 * forms in three cases, next to markup; one after %d; one in the target of a row whose key
 * contains the word), and traps that must not match: longer words (mischief, chiefdom) and forms
 * inside [[url:]] and inside <...>.
 */
function planted(): { fs: MemFs; expectedHits: number; wordFiles: string[] } {
  const files: Record<string, string> = {
    'project.yaml': 'game: t\nlanguages: { source: en, target: xx }\nfolders: [{ path: text, adapter: tw-loc-tsv }]\n',
  };
  const wordFiles: string[] = [];
  for (let i = 1; i <= 25; i++) {
    const name = `t${String(i).padStart(2, '0')}`;
    const keys = ['chief_key', `${name}_a`, `${name}_b`, `${name}_c`, `${name}_trap`];
    files[`sources/en/text/db/${name}.loc.tsv`] = loc(name, keys.map((k) => `${k}\tSource ${k}\ttrue`));
    const word = i <= 20;
    const t = word
      ? [
          'A tribe without a chief',
          "[[col:yellow]]Chief[[/col]] speaks with the CHIEFTAIN.\\nChiefs confer||chieftains' rule",
          "%n chief's word, and the chieftain's honour",
          'mischief chiefdom [[url:chief]]x[[/url]] <color=chiefs> %dchief',
        ]
      : ['Nothing here', 'Nothing at all', 'Nothing again', 'Chiefdoms only'];
    files[`work/xx/text/db/${name}.work.tsv`] = [
      WORK,
      ...[
        `${name}_a\t${t[0]}\treviewed\tmanual\t${sourceHash(`Source ${name}_a`)}\t\t\t`,
        `${name}_b\t${t[1]}\tinherited\tbase:old\t\t\t\t`,
        `${name}_c\t${t[2]}\tneeds-review\tbase:old\t\t\tOld text\tkey-renamed:old_${name}`,
        `${name}_trap\t${t[3]}\tedited\tmanual\t\t\t\t`,
        `chief_key\t${word ? 'the chief in the key row' : 'key row'}\tedited\tmanual\t\t\t\t`,
      ].sort(),
      '',
    ].join('\n');
    if (word) wordFiles.push(`text/db/${name}.loc.tsv`);
  }
  // Per word file: chief, Chief, CHIEFTAIN, Chiefs, chieftains, chief's, chieftain's, the %dchief
  // after markup (markup is a boundary), and "chief" in the key row's target = 9.
  return { fs: new MemFs(files), expectedHits: 20 * 9, wordFiles };
}

const NOW = new Date('2026-11-05T12:00:00Z');

describe('M2c acceptance: planted project', () => {
  it('6 forms in 20 files: preview count = applied count, keys and markup untouched, undo is byte-identical', async () => {
    const { fs: mem, expectedHits, wordFiles } = planted();
    const before = await workSnapshot(mem);
    const project = await loadProject(mem);

    const hits = findHits(project, PAIRS);
    expect(hits.length).toBe(expectedHits);
    expect(new Set(hits.map((h) => h.file))).toEqual(new Set(wordFiles)); // exactly the 20 planted files
    expect(new Set(hits.map((h) => h.match.toLowerCase()))).toEqual(new Set(PAIRS.map((p) => p.find)));
    for (const f of wordFiles) expect(hits.filter((h) => h.file === f).length).toBe(9);

    const result = await applyReplace(mem, project, hits, { pairs: PAIRS, now: NOW });
    expect(result.applied).toBe(hits.length);
    expect(result.skipped).toEqual([]);

    // Keys and markup untouched; every planted form replaced with its case.
    for (const [p, hex] of before) {
      const old = readWorkFile(Buffer.from(hex, 'hex'));
      const now = readWorkFile(await mem.read(`work/${p}`));
      expect(now.map((r) => r.key)).toEqual(old.map((r) => r.key));
      now.forEach((r, i) => {
        const spans = (t: string) => protectedSpans(t).map(([s, e]) => t.slice(s, e));
        expect(spans(r.target)).toEqual(spans(old[i]!.target));
      });
    }
    const t01 = new Map(readWorkFile(await mem.read('work/xx/text/db/t01.work.tsv')).map((r) => [r.key, r]));
    expect(t01.get('t01_a')).toMatchObject({ target: 'A tribe without a warlord', status: 'edited', flags: ['bulk-replace'] });
    expect(t01.get('t01_b')!.target).toBe("[[col:yellow]]Warlord[[/col]] speaks with the WARLORD.\\nWarlords confer||warlords' rule");
    expect(t01.get('t01_c')).toMatchObject({
      target: "%n warlord's word, and the warlord's honour", status: 'needs-review', prevSource: 'Old text', flags: ['key-renamed:old_t01', 'bulk-replace'],
    });
    expect(t01.get('t01_trap')!.target).toBe('mischief chiefdom [[url:chief]]x[[/url]] <color=chiefs> %dwarlord');
    expect(t01.get('chief_key')!.target).toBe('the warlord in the key row');

    const log = await readReplaceLog(mem);
    expect(log.at(-1)).toMatchObject({ id: result.id, applied: hits.length, rows: result.rows, undone: false });

    const u = await undoReplace(mem, await loadProject(mem), result.id);
    expect(u).toEqual({ restoredFiles: 20, revertedRows: 0, conflicts: [] });
    expect(await workSnapshot(mem)).toEqual(before);
  });
});

describe.skipIf(!hasData)('M2c acceptance: imported reference mod', { timeout: 300_000 }, () => {
  it('finds, applies and undoes on the real work files', async () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-m2c-'));
    try {
      const nfs = new NodeFs(DATA_DIR, out, ['work', 'export', '.cache']);
      const { project } = await firstImport(nfs, await loadProject(nfs), 'uk');
      const before = await workSnapshot(nfs);
      const { word, count } = frequentWord(project);
      const pairs = [{ find: word, replace: 'REPLACED' }];
      const t0 = performance.now();
      const hits = findHits(project, pairs);
      const ms = Math.round(performance.now() - t0);
      console.log(`real data: the most frequent long word occurs ${count} times; ${hits.length} hits in ${new Set(hits.map((h) => h.file)).size} files, ${ms} ms`);
      expect(hits.length).toBe(count);
      expect(ms).toBeLessThan(2_000);
      const result = await applyReplace(nfs, project, hits, { pairs });
      expect(result.applied).toBe(hits.length);
      const reloaded = await loadProject(nfs);
      expect(findHits(reloaded, pairs).length).toBe(0);
      await undoReplace(nfs, reloaded, result.id);
      expect(await workSnapshot(nfs)).toEqual(before);
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  });
});
