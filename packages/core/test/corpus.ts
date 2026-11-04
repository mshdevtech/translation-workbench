// Test helper: locates the real data folders. Tests only; core src never touches the file system.
import fs from 'node:fs';
import path from 'node:path';

export const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
export const DATA_DIR = process.env.TW_DATA_DIR
  ? path.resolve(process.env.TW_DATA_DIR)
  : path.join(REPO_ROOT, 'data');

/** In CI, set TW_REQUIRE_DATA=1 so that a missing corpus fails instead of being skipped. */
export const REQUIRE_DATA = process.env.TW_REQUIRE_DATA === '1';

export function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

/** Paths relative to `root`, with forward slashes, sorted. */
export function listRelative(root: string): string[] {
  return walk(root)
    .map((f) => path.relative(root, f).split(path.sep).join('/'))
    .sort();
}

export interface Corpus {
  name: string;
  dir: string;
  present: boolean;
  /** For the CI gate: corpora that must exist when REQUIRE_DATA is set. */
  required: boolean;
}

function corpus(name: string, rel: string, required: boolean): Corpus {
  const dir = path.join(DATA_DIR, rel);
  return { name, dir, present: fs.existsSync(dir), required };
}

export const SOURCES_EN = corpus('sources/en', 'sources/en', false);
export const BASES_UK = corpus('bases/uk', 'bases/uk', true);
export const REFS_RU = corpus('refs/ru', 'refs/ru', false);
export const REFS_RU_ORIGIN = corpus('refs/ru_origin', 'refs/ru_origin', false);
export const FIXTURES: Corpus = (() => {
  const dir = path.join(REPO_ROOT, 'fixtures');
  return { name: 'fixtures', dir, present: fs.existsSync(dir), required: false };
})();

export const RU_COMBINED = path.join(REFS_RU.dir, 'text/localisation.loc.tsv');

export function locFiles(c: Corpus): string[] {
  return c.present ? walk(c.dir).filter((f) => f.endsWith('.loc.tsv')).sort() : [];
}

export function toLf(b: Buffer): Buffer {
  return Buffer.from(b.toString('latin1').replaceAll('\r\n', '\n'), 'latin1');
}

export function toCrlf(b: Buffer): Buffer {
  return Buffer.from(toLf(b).toString('latin1').replaceAll('\n', '\r\n'), 'latin1');
}
