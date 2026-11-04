// File-level join report between two language folders (e.g. sources/en and bases/uk):
// which files exist on both sides and which on one side only. Paths are relative. Non-text
// files are listed apart, so they never show up as "missing on the other side".
import { compareKeys } from './workfile.ts';

export type FileFilter = (path: string) => boolean;

export interface JoinReport {
  both: string[];
  onlyLeft: string[];
  onlyRight: string[];
  ignoredLeft: string[];
  ignoredRight: string[];
}

const IGNORED_EXTENSIONS = ['.cuf', '.png'];

/** Default rule: non-text files (.cuf fonts, .png images, RPFM's *.rpfm_reserved.* files). */
export const isIgnoredFile: FileFilter = (path) => {
  const name = (path.split(/[\\/]/).pop() ?? '').toLowerCase();
  return IGNORED_EXTENSIONS.some((ext) => name.endsWith(ext)) || name.includes('.rpfm_reserved.');
};

const normalize = (p: string) => p.replaceAll('\\', '/');

export function joinFiles(
  left: Iterable<string>,
  right: Iterable<string>,
  ignore: FileFilter = isIgnoredFile,
): JoinReport {
  const l = new Set([...left].map(normalize));
  const r = new Set([...right].map(normalize));
  const sorted = (xs: string[]) => xs.sort(compareKeys);
  const kept = (s: Set<string>) => [...s].filter((p) => !ignore(p));
  return {
    both: sorted(kept(l).filter((p) => r.has(p))),
    onlyLeft: sorted(kept(l).filter((p) => !r.has(p))),
    onlyRight: sorted(kept(r).filter((p) => !l.has(p))),
    ignoredLeft: sorted([...l].filter(ignore)),
    ignoredRight: sorted([...r].filter(ignore)),
  };
}
