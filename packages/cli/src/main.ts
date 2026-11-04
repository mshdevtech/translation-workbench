#!/usr/bin/env node
// tw: command-line checks over game text folders. Thin shell around @tw/core.
//
//   tw check <dir>...                       round-trip every file an adapter handles
//   tw join <left> <right> [--ref <file>]   files on both sides / one side only, and how a
//                                           combined reference file maps to <left>'s tables
import fs from 'node:fs';
import path from 'node:path';
import {
  type Adapter,
  buildKeyIndex,
  findStrayCr,
  joinFiles,
  splitCombined,
  twLocTsv,
} from '@tw/core';

const ADAPTERS: Adapter[] = [twLocTsv as Adapter];

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

const rel = (root: string, f: string) => path.relative(root, f).split(path.sep).join('/');
const adapterFor = (p: string) => ADAPTERS.find((a) => a.detect(p));

function check(dirs: string[]): number {
  let files = 0;
  let rows = 0;
  const eols = new Map<string, number>();
  const failures: string[] = [];
  const warnings: string[] = [];
  for (const dir of dirs) {
    for (const f of walk(dir).sort()) {
      const adapter = adapterFor(f);
      if (!adapter) continue;
      files++;
      const name = rel(dir, f);
      try {
        const bytes = fs.readFileSync(f);
        const { envelope, rows: r } = adapter.read(bytes);
        rows += r.length;
        const eol = (envelope as { eol?: string }).eol ?? '?';
        eols.set(eol, (eols.get(eol) ?? 0) + 1);
        if (!Buffer.from(adapter.write(envelope, r)).equals(bytes)) {
          failures.push(`${name}: round trip changed the bytes`);
        }
        for (const s of findStrayCr(r)) {
          warnings.push(`${name}: stray CR in ${s.column} of ${JSON.stringify(s.key)}`);
        }
      } catch (e) {
        failures.push(`${name}: ${(e as Error).message}`);
      }
    }
  }
  const eolText = [...eols].map(([k, v]) => `${v} ${k.toUpperCase()}`).join(', ');
  console.log(`checked ${files} files, ${rows} rows (${eolText || 'none'})`);
  for (const w of warnings) console.log(`WARN ${w}`);
  for (const f of failures) console.log(`FAIL ${f}`);
  console.log(failures.length === 0 ? 'round trip: OK' : `round trip: ${failures.length} failed`);
  return failures.length === 0 ? 0 : 1;
}

function list(title: string, items: string[]): void {
  const handled = items.filter((i) => adapterFor(i));
  const other = items.filter((i) => !adapterFor(i));
  console.log(`\n${title}: ${items.length}`);
  for (const i of handled) console.log(`  ${i}`);
  if (other.length > 0) {
    console.log(`  text files with no adapter yet: ${other.length}`);
    for (const i of other) console.log(`    ${i}`);
  }
}

function join(left: string, right: string, ref: string | undefined): number {
  const l = walk(left).map((f) => rel(left, f));
  const r = walk(right).map((f) => rel(right, f));
  const report = joinFiles(l, r);
  console.log(`left  ${left}\nright ${right}`);
  console.log(`\non both sides: ${report.both.length}`);
  list(`only in left (${path.basename(left)})`, report.onlyLeft);
  list(`only in right (${path.basename(right)})`, report.onlyRight);
  console.log(
    `\nignored non-text files: left ${report.ignoredLeft.length}, right ${report.ignoredRight.length}`,
  );

  if (ref) {
    const tables = walk(left)
      .filter((f) => twLocTsv.detect(f))
      .map((f) => ({
        file: rel(left, f),
        keys: twLocTsv.read(fs.readFileSync(f)).rows.map((x) => x.key),
      }));
    const rows = twLocTsv.read(fs.readFileSync(ref)).rows;
    const split = splitCombined(rows, buildKeyIndex(tables));
    const mapped = rows.length - split.unmapped.length;
    console.log(`\ncombined reference ${ref}`);
    console.log(`  rows ${rows.length}, mapped to ${split.byFile.size} of ${tables.length} left tables`);
    console.log(`  mapped ${mapped}, ambiguous ${split.ambiguous.length}, unmapped ${split.unmapped.length}`);
  }
  return 0;
}

function main(argv: string[]): number {
  const [cmd, ...args] = argv;
  if (cmd === 'check' && args.length > 0) return check(args);
  if (cmd === 'join' && args.length >= 2) {
    const refAt = args.indexOf('--ref');
    const ref = refAt >= 0 ? args[refAt + 1] : undefined;
    const [left, right] = args.filter((_, i) => i !== refAt && i !== refAt + 1);
    return join(left!, right!, ref);
  }
  console.error('usage: tw check <dir>...\n       tw join <left> <right> [--ref <combined.loc.tsv>]');
  return 2;
}

process.exitCode = main(process.argv.slice(2));
