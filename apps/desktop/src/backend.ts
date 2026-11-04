// Where the UI gets files from. In the desktop app: Tauri commands (src-tauri/src/lib.rs).
// In a plain browser during development: the dev server's /__tw endpoints (dev-fs-plugin.ts).
// Both give core the same ProjectFs, so the UI and core code paths are identical.
import { invoke, isTauri } from '@tauri-apps/api/core';
import type { ProjectFs } from '@tw/core';

export interface Backend {
  kind: 'tauri' | 'dev';
  /** Asks the user for a project folder. Null when cancelled. */
  pick(): Promise<string | null>;
  /** Opens a project folder; returns its display path and file access. */
  open(path: string): Promise<{ root: string; fs: ProjectFs }>;
}

const tauriFs: ProjectFs = {
  list: (dir) => invoke<string[]>('list_files', { dir }),
  read: async (path) => new Uint8Array(await invoke<ArrayBuffer>('read_file', { path })),
  write: async (path, bytes) => {
    await invoke('write_file', bytes, { headers: { 'x-path': encodeURIComponent(path) } });
  },
};

const tauriBackend: Backend = {
  kind: 'tauri',
  async pick() {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const picked = await open({ directory: true, title: 'Open a project folder (with project.yaml)' });
    return typeof picked === 'string' ? picked : null;
  },
  async open(path) {
    const root = await invoke<string>('open_project', { path });
    return { root, fs: tauriFs };
  },
};

async function ok(res: Response): Promise<Response> {
  if (!res.ok) throw new Error(await res.text());
  return res;
}

const q = (k: string, v: string) => `${k}=${encodeURIComponent(v)}`;

const devFs: ProjectFs = {
  list: async (dir) => (await ok(await fetch(`/__tw/list?${q('dir', dir)}`))).json(),
  read: async (path) => new Uint8Array(await (await ok(await fetch(`/__tw/read?${q('path', path)}`))).arrayBuffer()),
  write: async (path, bytes) => {
    await ok(await fetch(`/__tw/write?${q('path', path)}`, { method: 'POST', body: bytes as Uint8Array<ArrayBuffer> }));
  },
};

const devBackend: Backend = {
  kind: 'dev',
  async pick() {
    return 'dev';
  },
  async open() {
    const res = await fetch('/__tw/info');
    if (!res.ok) throw new Error('The dev project is not served. Start the UI with "npm run dev:web", or run it in the desktop app.');
    const { root } = (await res.json()) as { root: string };
    return { root, fs: devFs };
  },
};

export const backend: Backend = isTauri() ? tauriBackend : devBackend;
