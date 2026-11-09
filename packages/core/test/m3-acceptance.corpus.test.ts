// M3 acceptance (SPEC §11): "Report counts match an independent script on the reference mod
// (3,729 placeholder or empty rows skipped, about 42% duplicate rows grouped)", plus the §6 step 7
// benchmark: a full fuzzy pass over the reference mod within 15 s.
// "The reference mod" is the 2025-08 version: its en source has the 81,180 rows of §12. All writes
// go to a temp folder; data/ is never changed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applyAutoprepare,
  firstImport,
  fuzzyKey,
  loadProject,
  planAutoprepare,
  type ProjectFs,
  skipReason,
  Tm,
  type TmEntry,
} from '../src/index.ts';
import { DATA_DIR } from './corpus.ts';
import { countIndependently } from './fixtures/independent-m3-count.ts';
import { NodeFs } from './fs-helpers.ts';

const hasData = fs.existsSync(path.join(DATA_DIR, 'project.yaml')) && fs.existsSync(path.join(DATA_DIR, 'versions/2025-08'));

/** The project with sources/en read from versions/2025-08/sources/en: the reference mod as shipped. */
class ReferenceModFs implements ProjectFs {
  readonly inner: NodeFs;
  constructor(inner: NodeFs) {
    this.inner = inner;
  }
  private map(p: string) {
    return p === 'sources/en' || p.startsWith('sources/en/') ? `versions/2025-08/${p}` : p;
  }
  list(dir: string) {
    return this.inner.list(this.map(dir));
  }
  read(p: string) {
    return this.inner.read(this.map(p));
  }
  write(p: string, b: Uint8Array) {
    return this.inner.write(p, b);
  }
  remove(p: string) {
    return this.inner.remove(p);
  }
}

describe.skipIf(!hasData)('M3 acceptance on the reference mod', { timeout: 300_000 }, () => {
  it('skips 3,729 placeholder or empty rows and groups about 42% duplicates, as the independent script counts', async () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-m3-'));
    try {
      const pfs = new ReferenceModFs(new NodeFs(DATA_DIR, out, ['work', 'export', '.cache']));
      const project = await loadProject(pfs);
      expect(project.report.units).toBe(81_180);
      const { report } = planAutoprepare(project);
      const ind = countIndependently(path.join(DATA_DIR, 'versions/2025-08/sources/en'), path.join(out, 'work/uk'));
      const t = report.total;
      console.log('reference mod:', JSON.stringify({ skippedBy: t.skippedBy, groups: report.groups, groupsAllRows: report.groupsAllRows }));

      // The §11 figures.
      expect(t.skippedBy.empty + t.skippedBy.placeholder).toBe(3_729);
      expect(report.groupsAllRows.duplicateShare).toBeGreaterThan(0.415);
      expect(report.groupsAllRows.duplicateShare).toBeLessThan(0.43);

      // Every count equals the independent script.
      expect(t.rows).toBe(ind.rows);
      expect(t.skippedBy).toEqual({ empty: ind.skipped.empty, placeholder: ind.skipped.placeholder, 'no-words': ind.skipped.noWords, 'keep-as-is': ind.skipped.keepAsIs });
      expect(t.skipped).toBe(ind.skipped.total);
      expect(report.groups.rows).toBe(ind.nonSkippedRows);
      expect(report.groups.groups).toBe(ind.groups);
      expect(report.groupsAllRows.groups).toBe(ind.groupsAllRows);
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  });

  it('after first import and autoprepare on the current project, the report matches the independent script', async () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-m3-'));
    try {
      const nfs = new NodeFs(DATA_DIR, out, ['work', 'export', '.cache']);
      const { project } = await firstImport(nfs, await loadProject(nfs), 'uk');
      const translatedBefore = project.files.reduce((n, f) => n + f.units.filter((u) => !skipReason(u) && u.target !== '').length, 0);
      const t0 = performance.now();
      const plan = planAutoprepare(project);
      const ms = Math.round(performance.now() - t0);
      await applyAutoprepare(nfs, project, plan);
      const t = plan.report.total;
      console.log(`current project, autoprepare plan in ${ms} ms:`, JSON.stringify({ ...t, tm: plan.report.tmEntries }));
      expect(ms).toBeLessThan(15_000);

      // Work files are in the temp folder; sources are data/'s own.
      const ind = countIndependently(path.join(DATA_DIR, 'sources/en'), path.join(out, 'work/uk'));
      expect(t.rows).toBe(ind.rows);
      expect(t.skipped).toBe(ind.skipped.total);
      expect(plan.report.groups.groups).toBe(ind.groups);
      expect(t.inherited).toBe(ind.status.inherited);
      expect(t.fuzzyForReview).toBe(ind.status.fuzzyForReview);
      expect(t.untranslated).toBe(ind.status.untranslated);
      expect(t.otherTranslated).toBe(ind.status.other);
      expect(t.billable).toBe(ind.billable);
      // Never overwrites: every row the first import filled is still translated, plus this run's fills.
      expect(t.inherited + t.fuzzyForReview + t.otherTranslated).toBe(translatedBefore + t.fromBase + t.fromTm + t.fuzzy);
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  });

  it('benchmark (§6 step 7): a full fuzzy pass over the reference mod finishes within 15 s', async () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-m3-'));
    try {
      const pfs = new ReferenceModFs(new NodeFs(DATA_DIR, out, ['work', 'export', '.cache']));
      const project = await loadProject(pfs);
      // One TM entry per distinct fuzzy key of the rows that are not skipped (source + base text),
      // then every distinct text is looked up against all the others, as in the M0 benchmark.
      const seen = new Set<string>();
      const entries: TmEntry[] = [];
      for (const f of project.files) {
        for (const u of f.units) {
          if (skipReason(u)) continue;
          const k = fuzzyKey(u.source);
          if (seen.has(k)) continue;
          seen.add(k);
          entries.push({ source: u.source, target: u.bases.uk ?? '', origin: 'base:uk', status: 'inherited', file: f.path, key: `${f.path}:${u.key}` });
        }
      }
      const t0 = performance.now();
      const tm = new Tm(entries);
      let propose = 0;
      let suggest = 0;
      for (const e of entries) {
        const best = tm.fuzzy(e.source, { overlap: 0.5, min: 0.7, limit: 1, exclude: (x) => x.key === e.key })[0];
        if (!best) continue;
        if (best.score >= 0.9) propose++;
        else suggest++;
      }
      const ms = Math.round(performance.now() - t0);
      console.log(`full fuzzy pass: ${entries.length} distinct texts, ${ms} ms; ≥0.90: ${propose}, 0.70–0.90: ${suggest}`);
      expect(entries.length).toBeGreaterThan(40_000);
      expect(ms).toBeLessThan(15_000);
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  });
});
