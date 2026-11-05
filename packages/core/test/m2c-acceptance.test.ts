// M2c acceptance (SPEC §11): one word with 6 forms replaced in 20 files; the preview count equals
// the applied count; keys and markup are untouched; one undo restores byte-identical work files.
// Part 1 is a planted project and runs everywhere (CI too). Part 2 repeats it on the imported
// reference mod when data/ is present, writing only to a temp folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applyReplace,
  findHits,
  firstImport,
  loadProject,
  type ProjectFs,
  protectedSpans,
  readReplaceLog,
  readWorkFile,
  sourceHash,
  undoReplace,
} from '../src/index.ts';
import { DATA_DIR } from './corpus.ts';
import { MemFs, NodeFs } from './fs-helpers.ts';

// вождь (chieftain) → ватажок, in 6 forms.
const PAIRS = [
  { find: 'вождь', replace: 'ватажок' },
  { find: 'вождя', replace: 'ватажка' },
  { find: 'вождю', replace: 'ватажку' },
  { find: 'вождем', replace: 'ватажком' },
  { find: 'вожді', replace: 'ватажки' },
  { find: 'вождів', replace: 'ватажків' },
];

const loc = (name: string, rows: string[]) => ['key\ttext\ttooltip', `#Loc;1;text/db/${name}.loc\t\t`, ...rows].join('\n') + '\n';
const WORK = 'key\ttarget\tstatus\torigin\tsourceHash\tnote\tprevSource\tflags';

/**
 * 25 files; 20 of them hold the word, 5 are controls without it. Per word file: 9 hits (all 6
 * forms, one twice, in three cases, next to markup; one after %d; one in the target of a row
 * whose key contains the word), and traps that must not match: longer words, a form inside
 * [[url:]] and inside <...>.
 */
function planted(): { fs: MemFs; expectedHits: number; wordFiles: string[] } {
  const files: Record<string, string> = {
    'project.yaml': 'game: t\nlanguages: { source: en, target: uk }\nfolders: [{ path: text, adapter: tw-loc-tsv }]\n',
  };
  const wordFiles: string[] = [];
  for (let i = 1; i <= 25; i++) {
    const name = `t${String(i).padStart(2, '0')}`;
    const keys = ['вождь_key', `${name}_a`, `${name}_b`, `${name}_c`, `${name}_trap`];
    files[`sources/en/text/db/${name}.loc.tsv`] = loc(name, keys.map((k) => `${k}\tSource ${k}\ttrue`));
    const word = i <= 20;
    const t = word
      ? [
          'Племʼя без вождя',
          '[[col:yellow]]Вождь[[/col]] говорить із ВОЖДЕМ.\\nВожді радяться||вождів багато',
          '%n вождю, а вождю — шана',
          'превождь вождьовий [[url:вождь]]x[[/url]] <вождя> %dвождь',
        ]
      : ['Немає тут нічого', 'Зовсім нічого', 'Ще раз нічого', 'Вождькати'];
    files[`work/uk/text/db/${name}.work.tsv`] = [
      WORK,
      ...[
        `${name}_a\t${t[0]}\treviewed\tmanual\t${sourceHash(`Source ${name}_a`)}\t\t\t`,
        `${name}_b\t${t[1]}\tinherited\tbase:uk\t\t\t\t`,
        `${name}_c\t${t[2]}\tneeds-review\tbase:uk\t\t\tOld text\tkey-renamed:old_${name}`,
        `${name}_trap\t${t[3]}\tedited\tmanual\t\t\t\t`,
        `вождь_key\t${word ? 'вождь у ключі' : 'ключ'}\tedited\tmanual\t\t\t\t`,
      ].sort(),
      '',
    ].join('\n');
    if (word) wordFiles.push(`text/db/${name}.loc.tsv`);
  }
  // Hits per word file: вождя, Вождь, ВОЖДЕМ, Вожді, вождів, вождю, вождю, and the key row's "вождь".
  // (The key itself never matches; the target "вождь у ключі" does.) The %dвождь trap: %d is
  // markup and acts as a boundary, so "вождь" after it IS a whole word and matches.
  const perFile = 7 + 1 + 1;
  return { fs: new MemFs(files), expectedHits: 20 * perFile, wordFiles };
}

async function workSnapshot(pfs: ProjectFs): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const p of await pfs.list('work')) out.set(p, Buffer.from(await pfs.read(`work/${p}`)).toString('hex'));
  return out;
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
    const t01 = new Map(readWorkFile(await mem.read('work/uk/text/db/t01.work.tsv')).map((r) => [r.key, r]));
    expect(t01.get('t01_a')).toMatchObject({ target: 'Племʼя без ватажка', status: 'edited', flags: ['bulk-replace'] });
    expect(t01.get('t01_b')!.target).toBe('[[col:yellow]]Ватажок[[/col]] говорить із ВАТАЖКОМ.\\nВатажки радяться||ватажків багато');
    expect(t01.get('t01_c')).toMatchObject({ target: '%n ватажку, а ватажку — шана', status: 'needs-review', prevSource: 'Old text', flags: ['key-renamed:old_t01', 'bulk-replace'] });
    expect(t01.get('t01_trap')!.target).toBe('превождь вождьовий [[url:вождь]]x[[/url]] <вождя> %dватажок');
    expect(t01.has('вождь_key')).toBe(true);

    const log = await readReplaceLog(mem);
    expect(log.at(-1)).toMatchObject({ id: result.id, applied: hits.length, rows: result.rows, undone: false });

    const u = await undoReplace(mem, await loadProject(mem), result.id);
    expect(u).toEqual({ restoredFiles: 20, revertedRows: 0, conflicts: [] });
    const after = await workSnapshot(mem);
    expect(after).toEqual(before);
  });
});

const hasData = fs.existsSync(path.join(DATA_DIR, 'project.yaml')) && fs.existsSync(path.join(DATA_DIR, 'versions/2025-08'));

describe.skipIf(!hasData)('M2c acceptance: imported reference mod', { timeout: 300_000 }, () => {
  it('finds, applies and undoes on the real work files', async () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-m2c-'));
    try {
      const nfs = new NodeFs(DATA_DIR, out, ['work', 'export', '.cache']);
      const { project } = await firstImport(nfs, await loadProject(nfs), 'uk');
      const before = await workSnapshot(nfs);
      const t0 = performance.now();
      const hits = findHits(project, PAIRS);
      const ms = Math.round(performance.now() - t0);
      const files = new Set(hits.map((h) => h.file));
      console.log(`real data: ${hits.length} hits in ${files.size} files, ${ms} ms`, [...new Set(hits.map((h) => h.match))].slice(0, 12));
      expect(ms).toBeLessThan(2_000);
      if (hits.length === 0) return;
      const result = await applyReplace(nfs, project, hits, { pairs: PAIRS });
      expect(result.applied).toBe(hits.length);
      const reloaded = await loadProject(nfs);
      expect(findHits(reloaded, PAIRS).length).toBe(0);
      await undoReplace(nfs, reloaded, result.id);
      expect(await workSnapshot(nfs)).toEqual(before);
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  });
});
