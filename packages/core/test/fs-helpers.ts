// Test helpers: an in-memory ProjectFs, and a node:fs one rooted at a folder.
import fs from 'node:fs';
import path from 'node:path';
import type { ProjectFs } from '../src/index.ts';

export class MemFs implements ProjectFs {
  readonly files = new Map<string, Uint8Array>();
  writes: string[] = [];

  constructor(files: Record<string, string> = {}) {
    for (const [p, text] of Object.entries(files)) this.files.set(p, new TextEncoder().encode(text));
  }

  async list(dir: string): Promise<string[]> {
    const prefix = dir === '' ? '' : `${dir}/`;
    return [...this.files.keys()].filter((p) => p.startsWith(prefix)).map((p) => p.slice(prefix.length)).sort();
  }

  async read(p: string): Promise<Uint8Array> {
    const b = this.files.get(p);
    if (!b) throw new Error(`no such file: ${p}`);
    return b;
  }

  async write(p: string, bytes: Uint8Array): Promise<void> {
    this.files.set(p, bytes);
    this.writes.push(p);
  }

  text(p: string): string {
    return new TextDecoder().decode(this.files.get(p));
  }
}

/**
 * Reads from `root`, overlaid by `writeRoot`; writes go to `writeRoot` (default `root`).
 * Paths under a `hide` prefix are invisible in `root` (e.g. the user's own work/ folder).
 */
export class NodeFs implements ProjectFs {
  readonly root: string;
  readonly writeRoot: string;
  readonly hide: string[];

  constructor(root: string, writeRoot: string = root, hide: string[] = []) {
    this.root = root;
    this.writeRoot = writeRoot;
    this.hide = hide;
  }

  private visible(p: string): boolean {
    return !this.hide.some((h) => p === h || p.startsWith(`${h}/`));
  }

  private static listIn(base: string): string[] {
    if (!fs.existsSync(base)) return [];
    return (fs.readdirSync(base, { recursive: true, withFileTypes: true }) as fs.Dirent[])
      .filter((e) => e.isFile())
      .map((e) => path.relative(base, path.join(e.parentPath, e.name)).split(path.sep).join('/'));
  }

  async list(dir: string): Promise<string[]> {
    const own = this.visible(dir) ? NodeFs.listIn(path.join(this.root, dir)) : [];
    const overlay = this.writeRoot === this.root ? [] : NodeFs.listIn(path.join(this.writeRoot, dir));
    return [...new Set([...own, ...overlay])].sort();
  }

  async read(p: string): Promise<Uint8Array> {
    const inWrite = path.join(this.writeRoot, p);
    if (this.writeRoot !== this.root && fs.existsSync(inWrite)) return fs.readFileSync(inWrite);
    if (!this.visible(p)) throw new Error(`no such file: ${p}`);
    return fs.readFileSync(path.join(this.root, p));
  }

  async write(p: string, bytes: Uint8Array): Promise<void> {
    const full = path.join(this.writeRoot, p);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, bytes);
  }
}
