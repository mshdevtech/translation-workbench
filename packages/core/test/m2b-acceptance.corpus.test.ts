// M2b acceptance on data/ (SPEC §11 and the owner's expected counts, 2026-11-05):
// 1. first import of bases/uk against versions/2025-08, then update to the current en:
//    116 changed, 5 whitespace-only, 531 key-renamed, 348 to work/_obsolete/, ~1,494 new;
// 2. a simulated new source with planted changed, new, removed, renamed and whitespace rows:
//    exact counts, unchanged rows untouched and out of the queue, work files differ only there.
// All writes go to a temp folder; data/ is never changed (the user's work/ and export/ are hidden).
//
// The counts in part 1 belong to the en source the owner measured them on (82,326 rows). When a
// newer mod version is put into sources/, those two checks are skipped with a note; the rest of
// the file runs on any version (DECISIONS, 2026-12-14).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { firstImport, type ImportReport, loadProject, type Project, readWorkFile, twLocTsv, updateSource } from '../src/index.ts';
import { DATA_DIR } from './corpus.ts';
import { MemFs, NodeFs } from './fs-helpers.ts';

const hasProject = fs.existsSync(path.join(DATA_DIR, 'project.yaml')) && fs.existsSync(path.join(DATA_DIR, 'versions/2025-08'));
/** Rows of the en source the owner's counts were measured on (2026-11-05). */
const SNAPSHOT_ROWS = 82_326;

describe.skipIf(!hasProject)('M2b acceptance on data/', { timeout: 300_000 }, () => {
  let out: string;
  let nfs: NodeFs;
  let report: ImportReport;
  let imported: Project;

  beforeAll(async () => {
    out = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-m2b-'));
    nfs = new NodeFs(DATA_DIR, out, ['work', 'export']);
    const t0 = performance.now();
    const r = await firstImport(nfs, await loadProject(nfs), 'uk');
    console.log(`first import in ${Math.round(performance.now() - t0)} ms`, JSON.stringify(r.report));
    report = r.report;
    imported = r.project;
  });

  afterAll(() => fs.rmSync(out, { recursive: true, force: true }));

  it('imports every base row against 2025-08', () => {
    expect(report.fromVersion).toBe('2025-08');
    expect(report.baseKeysWithoutSource).toBe(0);
    expect(report.imported + report.baseEmpty).toBe(81_180);
  });

  // Expected by the owner: 531 renamed and ~1,494 new. 531 is the number of key pairs that match
  // by parts; 2 of them (mkscript_dilemmas …_islam_hajj, whose new key also gained a stray CR)
  // have an empty text in bases/uk, so there is no target to carry (§10 step 4 "keeps its
  // target"): they count as new untranslated rows. Hence 529 and 1,496 (DECISIONS, M2b).
  it('matches the expected update counts', (ctx) => {
    if (imported.report.units !== SNAPSHOT_ROWS) {
      console.log(`sources/ has ${imported.report.units} rows, not the ${SNAPSHOT_ROWS} the expected counts were measured on: skipped`);
      ctx.skip();
    }
    expect(report.changed).toBe(116);
    expect(report.whitespaceOnly).toBe(5);
    expect(report.renamed).toBe(529);
    expect(report.removed).toBe(348);
    expect(report.obsoleteRows).toBe(348);
    expect(report.added).toBe(1_496);
    expect(report.renamed + report.added).toBe(531 + 1_494);
  });

  it('leaves the project in the state the report describes', (ctx) => {
    if (imported.report.units !== SNAPSHOT_ROWS) ctx.skip();
    const units = imported.files.flatMap((f) => f.units);
    const by = (pred: (u: (typeof units)[number]) => boolean) => units.filter(pred).length;
    expect(by((u) => u.flags.some((f) => f.startsWith('key-renamed:')))).toBe(529);
    expect(by((u) => u.flags.includes('source-whitespace'))).toBe(5);
    expect(by((u) => u.status === 'needs-review')).toBe(116 + 529);
    expect(imported.report.sourceChangedOutside).toBe(0);
    const obsolete = fs.readdirSync(path.join(out, 'work/_obsolete'), { recursive: true }) as string[];
    const rows = obsolete
      .filter((f) => f.endsWith('.work.tsv'))
      .reduce((n, f) => n + readWorkFile(fs.readFileSync(path.join(out, 'work/_obsolete', f))).length, 0);
    expect(rows).toBe(348);
  });

  it('a simulated new source: exact counts, and work files differ only on the planted rows', async () => {
    const file = 'text/db/abilities.loc.tsv';
    const src = fs.readFileSync(path.join(DATA_DIR, 'sources/en', file));
    const { envelope, rows } = twLocTsv.read(src);
    const unit = (key: string) => imported.files.find((f) => f.path === file)!.units.find((u) => u.key === key)!;
    const clean = rows.filter((r) => unit(r.key).status === 'inherited' && r.text.includes(' ') && unit(r.key).prevSource === '');
    const [c1, c2, c3, ws, rm1, rm2, ren] = clean;
    // A rename that keeps the key's parts: move the last part to the front.
    const parts = ren!.key.split('_');
    const renamedKey = [parts[parts.length - 1], ...parts.slice(0, -1)].join('_');
    const planted = rows
      .filter((r) => r.key !== rm1!.key && r.key !== rm2!.key)
      .map((r) => {
        if ([c1, c2, c3].includes(r)) return { ...r, text: `${r.text} (changed)` };
        if (r === ws) return { ...r, text: r.text.replace(' ', '  ') };
        if (r === ren) return { ...r, key: renamedKey };
        return r;
      });
    planted.push({ key: 'abilities_planted_new_one', text: 'New one', extra: { tooltip: 'true' } });
    planted.push({ key: 'abilities_planted_new_two', text: 'New two', extra: { tooltip: 'true' } });

    // The new version: the current sources/en with that one table changed.
    const next = new MemFs();
    for (const p of await nfs.list('sources/en')) next.files.set(p, await nfs.read(`sources/en/${p}`));
    next.files.set(file, twLocTsv.write(envelope, planted));

    const workPath = 'work/uk/text/db/abilities.work.tsv';
    const before = new TextDecoder().decode(await nfs.read(workPath)).split('\n');
    const otherBefore = new TextDecoder().decode(await nfs.read('work/uk/text/db/names.work.tsv'));
    const { report: u, project: after } = await updateSource(nfs, imported, next);

    expect(u).toMatchObject({ changed: 3, whitespaceOnly: 1, renamed: 1, added: 2, removed: 2, obsoleteRows: 2, filesAdded: [], filesRemoved: [] });
    const unchanged = after.files.flatMap((f) => f.units).length - 3 - 1 - 1 - 2;
    expect(u.unchanged + u.changedUntranslated).toBe(unchanged);

    const touched = new Set([c1, c2, c3, ws, rm1, rm2, ren].map((r) => r!.key));
    touched.add(renamedKey).add('abilities_planted_new_one').add('abilities_planted_new_two');
    const keep = (lines: string[]) => lines.filter((l) => !touched.has(l.split('\t')[0]!));
    const afterLines = new TextDecoder().decode(await nfs.read(workPath)).split('\n');
    expect(keep(afterLines)).toEqual(keep(before));
    expect(new TextDecoder().decode(await nfs.read('work/uk/text/db/names.work.tsv'))).toBe(otherBefore);

    // Unchanged rows stay out of the queue: only the planted ones were added to it.
    const queue = (p: Project) => p.files.flatMap((f) => f.units.filter((x) => x.status === 'needs-review').map((x) => `${f.path}:${x.key}`));
    const added = queue(after).filter((k) => !new Set(queue(imported)).has(k));
    expect(added.sort()).toEqual([c1, c2, c3].map((r) => `${file}:${r!.key}`).concat(`${file}:${renamedKey}`).sort());
    expect(Buffer.from(await nfs.read(`sources/en/${file}`)).equals(Buffer.from(next.files.get(file)!))).toBe(true);
  });
});
