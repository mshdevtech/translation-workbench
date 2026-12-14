// M2 acceptance (SPEC §11): open the reference mod, edit 10 rows, export; the diff against the
// original (the en source, DECISIONS 2026-11-04 answer 1) shows only those 10 rows.
// Runs on data/ when it has a project.yaml; writes go to a temp folder, data/ is never touched.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
// M4: the 10 edits use rows without markup, so the plain test text passes QA (a QA error blocks export).
import { editTarget, exportProject, loadProject, markupOf, saveWorkFile, twLocTsv } from '../src/index.ts';
import { DATA_DIR } from './corpus.ts';
import { NodeFs } from './fs-helpers.ts';

const hasProject = fs.existsSync(path.join(DATA_DIR, 'project.yaml'));

describe.skipIf(!hasProject)('M2 acceptance on data/', () => {
  it('edit 10 rows, export: only those 10 rows differ from the source', { timeout: 120_000 }, async () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-m2-'));
    try {
      // The user's own work/ and export/ in data/ are hidden, so the test starts from a clean project.
      const nfs = new NodeFs(DATA_DIR, out, ['work', 'export']);
      const t0 = performance.now();
      const project = await loadProject(nfs);
      const loadMs = performance.now() - t0;
      console.log(`loaded ${project.report.files} files, ${project.report.units} units in ${Math.round(loadMs)} ms`);

      // 10 rows spread over different files, skipping rows that are already translated.
      const edited = new Map<string, Set<string>>();
      const step = Math.floor(project.files.length / 10);
      for (let i = 0, start = 0; i < 10; i++, start = i * step) {
        // From this file on, the first file that has an untranslated row with source text.
        let fi = start;
        let j = -1;
        for (; fi < project.files.length; fi++) {
          if (edited.has(project.files[fi]!.path)) continue;
          j = project.files[fi]!.units.findIndex((u) => u.status === 'untranslated' && u.source !== '' && markupOf(u.source).length === 0);
          if (j >= 0) break;
        }
        const file = project.files[fi]!;
        file.units[j] = editTarget(file.units[j]!, `Перевірка ${i}`);
        edited.set(file.path, new Set([file.units[j]!.key]));
        await saveWorkFile(nfs, project.config, file);
      }
      expect(edited.size).toBe(10);

      // Reload from disk, so the work files written above are what gets exported.
      const reloaded = await loadProject(nfs);
      await exportProject(nfs, reloaded);

      let differingRows = 0;
      for (const file of reloaded.files) {
        const original = fs.readFileSync(path.join(DATA_DIR, 'sources/en', file.path));
        const exported = fs.readFileSync(path.join(out, 'export', file.path));
        const keys = edited.get(file.path);
        if (!keys) {
          expect(exported.equals(original), file.path).toBe(true);
          continue;
        }
        const a = twLocTsv.read(original).rows;
        const b = twLocTsv.read(exported).rows;
        expect(b.map((r) => r.key)).toEqual(a.map((r) => r.key));
        b.forEach((row, i) => {
          if (row.text !== a[i]!.text) {
            differingRows++;
            expect(keys.has(row.key)).toBe(true);
          }
        });
      }
      expect(differingRows).toBe(10);
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  });
});
