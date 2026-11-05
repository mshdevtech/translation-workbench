// ProjectFs over node:fs, rooted at a project folder. Writes are atomic (temp file + rename).
import fs from 'node:fs';
import path from 'node:path';
import type { ProjectFs } from '@tw/core';

export class NodeProjectFs implements ProjectFs {
  readonly root: string;

  constructor(root: string) {
    this.root = path.resolve(root);
  }

  private abs(p: string): string {
    const full = path.resolve(this.root, p);
    if (full !== this.root && !full.startsWith(this.root + path.sep)) throw new Error(`path outside the project: ${p}`);
    return full;
  }

  async list(dir: string): Promise<string[]> {
    const base = this.abs(dir);
    if (!fs.existsSync(base)) return [];
    return (fs.readdirSync(base, { recursive: true, withFileTypes: true }) as fs.Dirent[])
      .filter((e) => e.isFile())
      .map((e) => path.relative(base, path.join(e.parentPath, e.name)).split(path.sep).join('/'))
      .sort();
  }

  async read(p: string): Promise<Uint8Array> {
    return fs.promises.readFile(this.abs(p));
  }

  async write(p: string, bytes: Uint8Array): Promise<void> {
    const full = this.abs(p);
    await fs.promises.mkdir(path.dirname(full), { recursive: true });
    const tmp = `${full}.tmp-${process.pid}`;
    await fs.promises.writeFile(tmp, bytes);
    await fs.promises.rename(tmp, full);
  }

  async remove(p: string): Promise<void> {
    await fs.promises.rm(this.abs(p), { force: true });
  }
}
