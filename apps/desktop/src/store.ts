// App state (Zustand). Core owns the data rules; this file only sequences loading, autosave
// and export. Units are replaced in place in `file.units`, so the grid's row objects stay in sync.
import {
  exportProject,
  type ExportSummary,
  loadProject,
  type Project,
  ProjectConfigError,
  type ProjectFs,
  saveWorkFile,
} from '@tw/core';
import { create } from 'zustand';
import { backend } from './backend.ts';

export type SaveState = 'saved' | 'pending' | 'saving' | 'error';

interface State {
  phase: 'start' | 'loading' | 'ready' | 'error';
  root?: string | undefined;
  fs?: ProjectFs | undefined;
  project?: Project | undefined;
  loadMs?: number | undefined;
  errors: string[];
  selected?: string | undefined;
  dirty: Set<string>;
  save: SaveState;
  saveError?: string | undefined;
  /** Bumped on every edit, so progress counts re-render. */
  version: number;
  exporting: boolean;
  exported?: (ExportSummary & { at: Date }) | undefined;
  exportError?: string | undefined;

  open(path: string): Promise<void>;
  pickAndOpen(): Promise<void>;
  select(path: string): void;
  changed(path: string): void;
  flush(): Promise<void>;
  runExport(): Promise<void>;
}

const AUTOSAVE_MS = 600;
const RECENT_KEY = 'tw.recentProject';
let timer: ReturnType<typeof setTimeout> | undefined;
let saving: Promise<void> = Promise.resolve();

export function recentProject(): string | null {
  try {
    return localStorage.getItem(RECENT_KEY);
  } catch {
    return null;
  }
}

function messages(e: unknown): string[] {
  if (e instanceof ProjectConfigError) return e.problems.map((p) => `project.yaml: ${p}`);
  return [e instanceof Error ? e.message : String(e)];
}

export const useStore = create<State>((set, get) => ({
  phase: 'start',
  errors: [],
  dirty: new Set(),
  save: 'saved',
  version: 0,
  exporting: false,

  async open(path) {
    set({ phase: 'loading', errors: [], project: undefined, selected: undefined, exported: undefined });
    try {
      const { root, fs } = await backend.open(path);
      const t0 = performance.now();
      const project = await loadProject(fs);
      const loadMs = Math.round(performance.now() - t0);
      try {
        localStorage.setItem(RECENT_KEY, path);
      } catch {
        /* storage unavailable: nothing to remember */
      }
      set({ phase: 'ready', root, fs, project, loadMs, selected: project.files[0]?.path, dirty: new Set(), save: 'saved' });
    } catch (e) {
      set({ phase: 'error', errors: messages(e) });
    }
  },

  async pickAndOpen() {
    const path = await backend.pick();
    if (path) await get().open(path);
  },

  select(path) {
    void get().flush();
    set({ selected: path });
  },

  changed(path) {
    const dirty = new Set(get().dirty).add(path);
    set({ dirty, save: 'pending', version: get().version + 1 });
    clearTimeout(timer);
    timer = setTimeout(() => void get().flush(), AUTOSAVE_MS);
  },

  /** Writes the work file of every file edited since the last save. */
  async flush() {
    clearTimeout(timer);
    const run = async () => {
      const { project, fs, dirty } = get();
      if (!project || !fs || dirty.size === 0) return;
      const paths = [...dirty];
      set({ dirty: new Set(), save: 'saving' });
      try {
        for (const p of paths) {
          const file = project.files.find((f) => f.path === p);
          if (file) await saveWorkFile(fs, project.config, file);
        }
        set({ save: get().dirty.size > 0 ? 'pending' : 'saved', saveError: undefined });
      } catch (e) {
        set({ dirty: new Set([...get().dirty, ...paths]), save: 'error', saveError: messages(e)[0] });
      }
    };
    saving = saving.then(run, run);
    await saving;
  },

  async runExport() {
    const { project, fs } = get();
    if (!project || !fs) return;
    set({ exporting: true, exportError: undefined });
    try {
      await get().flush();
      const summary = await exportProject(fs, project);
      set({ exported: { ...summary, at: new Date() } });
    } catch (e) {
      set({ exportError: messages(e)[0] });
    } finally {
      set({ exporting: false });
    }
  },
}));
