// Helpers shared by the find-and-replace acceptance tests (M2c, M2d). Language-neutral: the
// real-data word is picked from the data, never written in a test.
import fs from 'node:fs';
import path from 'node:path';
import { type Project, type ProjectFs, wordsIn } from '../src/index.ts';
import { DATA_DIR } from './corpus.ts';

export const hasData = fs.existsSync(path.join(DATA_DIR, 'project.yaml')) && fs.existsSync(path.join(DATA_DIR, 'versions/2025-08'));

export async function workSnapshot(pfs: ProjectFs): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const p of await pfs.list('work')) out.set(p, Buffer.from(await pfs.read(`work/${p}`)).toString('hex'));
  return out;
}

/**
 * Words of at least `min` characters in the target text, most frequent first. Rows whose target
 * equals the source (copied text such as PLACEHOLDER) are skipped, so the words are translations.
 */
export function frequentWords(project: Project, min = 6): { word: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const f of project.files) {
    for (const u of f.units) {
      if (u.target === u.source) continue;
      for (const w of wordsIn(u.target)) {
        const k = w.text.toLocaleLowerCase();
        if ([...k].length >= min && /\p{L}/u.test(k)) counts.set(k, (counts.get(k) ?? 0) + 1);
      }
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([word, count]) => ({ word, count }));
}

export const frequentWord = (project: Project, min = 6) => frequentWords(project, min)[0]!;
