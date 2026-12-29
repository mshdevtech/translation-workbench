// Records of the .cache folder, one JSON object per line.
import type { ProjectFs, ReadFs } from './fs.ts';

export async function readText(fs: ReadFs, path: string): Promise<string> {
  try {
    return new TextDecoder().decode(await fs.read(path));
  } catch {
    return '';
  }
}

export async function appendLines(fs: ProjectFs, path: string, records: readonly object[]): Promise<void> {
  if (records.length === 0) return;
  const old = await readText(fs, path);
  await fs.write(path, new TextEncoder().encode(old + records.map((r) => `${JSON.stringify(r)}\n`).join('')));
}

export const jsonl = <T>(text: string): T[] =>
  text
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => JSON.parse(l) as T);
