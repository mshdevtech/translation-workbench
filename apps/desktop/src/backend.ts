// Where the UI gets files from. In the desktop app: Tauri commands (src-tauri/src/lib.rs).
// In a plain browser during development: the dev server's /__tw endpoints (dev-fs-plugin.ts).
// Both give core the same ProjectFs, so the UI and core code paths are identical.
import { invoke, isTauri } from '@tauri-apps/api/core';
import { type ByteSource, CoreError, type DeeplRequest, type DeeplTransport, deeplHttpTransport, type GeminiClient, geminiClient, type GeminiRequest, type InstalledPack, type ProjectFs, type ReadFs } from '@tw/core';
import { i18n } from './i18n/index.tsx';

export interface Backend {
  kind: 'tauri' | 'dev';
  /** Asks the user for a project folder. Null when cancelled. */
  pick(): Promise<string | null>;
  /** Opens a project folder; returns its display path and file access. */
  open(path: string): Promise<{ root: string; fs: ProjectFs }>;
  /** Asks for a folder holding a new source version (§10 update). Null when cancelled. */
  pickNewSource(): Promise<string | null>;
  /** Opens that folder read-only. */
  openNewSource(path: string): Promise<{ root: string; fs: ReadFs }>;
  /** New project: makes a new or empty folder the project root. Refused when it holds files. */
  createProject(path: string): Promise<{ root: string; fs: ProjectFs }>;
  /** Asks the user for any folder (the New project form). Null when cancelled or not available. */
  pickAnyFolder(title: string): Promise<string | null>;
  /** Steam's manifests of the installed games that use packs, and the packs of one game with the files that describe them (M9 step 3). */
  steamGames(): Promise<string[]>;
  steamPacks(appId: string, folder: string): Promise<InstalledPacks>;
  /** Asks for one or more packs (M9). Empty when cancelled or not available. */
  pickPacks(title: string, multiple: boolean): Promise<string[]>;
  /** Opens an installed pack for reading, by its place in project.yaml. */
  openPack(place: string): Promise<ByteSource>;
  /** Copies a built pack of the project into a game's data folder (`data:<game folder>/<name>.pack`). A file there that is not `known` is kept as a copy. */
  installMod(from: string, place: string, known: InstalledCopy | undefined): Promise<InstallResult>;
  /** DeepL (§7), through the Rust side or the dev server; the key never reaches the page. */
  deepl: DeeplTransport;
  /** The DeepL key: where it comes from (only its last characters are shown), saving it to the system keychain, removing it. */
  deeplKey: ServiceKey;
  /** Gemini (§8 "Ask AI"), by the same way as DeepL. */
  gemini: GeminiClient;
  geminiKey: ServiceKey;
}

export interface ServiceKey {
  status(): Promise<KeyStatus>;
  save(key: string): Promise<void>;
  clear(): Promise<void>;
}

/** The pack this project last put into the game, to tell it from someone else's file. */
export interface InstalledCopy {
  place: string;
  size: number;
  modified: number;
}

export interface InstallResult {
  path: string;
  size: number;
  modified: number;
  /** Where the file that was there before is kept. */
  backup: string | null;
}

/** The shell's answers in English as messages of the app. */
const installFailure = (e: unknown) => {
  const detail = String(e);
  const code = detail.includes('part of the game') ? 'ui.installOfficial' : detail.includes('in use') ? 'ui.installInUse' : 'ui.installFailed';
  return new CoreError(code, { detail }, `cannot install: ${detail}`);
};

export interface InstalledPacks {
  workshop: string;
  launcher: string[];
  packs: InstalledPack[];
}

export interface KeyStatus {
  /** env: an environment variable; keychain: saved in Settings; project: .env in the project; none. */
  source: 'env' | 'keychain' | 'project' | 'none';
  hint: string | null;
}

/** A transport failure (no key, no network) as a translatable message. */
const deeplFailure = (e: unknown) => new CoreError('deepl.unreachable', { detail: String(e) }, `DeepL unreachable: ${String(e)}`);

const tauriDeepl: DeeplRequest = async (method, path, body) => {
  try {
    return await invoke<{ status: number; body: string }>('deepl_request', { method, path, body: body ?? null });
  } catch (e) {
    throw deeplFailure(e);
  }
};

const geminiFailure = (e: unknown) => (String(e).includes('no Gemini key') ? new CoreError('gemini.noKey', {}, String(e)) : new CoreError('gemini.unreachable', { detail: String(e) }, `Gemini unreachable: ${String(e)}`));

const tauriGemini: GeminiRequest = async (method, path, body) => {
  try {
    return await invoke<{ status: number; body: string }>('gemini_request', { method, path, body: body ?? null });
  } catch (e) {
    throw geminiFailure(e);
  }
};

const devGemini: GeminiRequest = async (method, path, body) => {
  const res = await fetch('/__tw/gemini', { method: 'POST', body: JSON.stringify({ method, path, body }) });
  if (!res.ok) throw geminiFailure(await res.text());
  return (await res.json()) as { status: number; body: string };
};

const keySaveFailure = (detail: string) => new CoreError('ui.keySave', { detail }, detail);

const tauriKey = (service: 'deepl' | 'gemini'): ServiceKey => ({
  status: () => invoke<KeyStatus>(`${service}_key_status`),
  async save(key) {
    try {
      await invoke(`${service}_key_save`, { key });
    } catch (e) {
      throw keySaveFailure(String(e));
    }
  },
  async clear() {
    await invoke(`${service}_key_clear`);
  },
});

const devKey = (service: 'deepl' | 'gemini'): ServiceKey => ({
  status: async () => (await (await ok(await fetch(`/__tw/${service}-key`))).json()) as KeyStatus,
  async save(key) {
    const res = await fetch(`/__tw/${service}-key`, { method: 'POST', body: key });
    if (!res.ok) throw keySaveFailure(await res.text());
  },
  async clear() {
    await ok(await fetch(`/__tw/${service}-key`, { method: 'DELETE' }));
  },
});

const devDeepl: DeeplRequest = async (method, path, body) => {
  const res = await fetch('/__tw/deepl', { method: 'POST', body: JSON.stringify({ method, path, body }) });
  if (!res.ok) throw deeplFailure(await res.text());
  return (await res.json()) as { status: number; body: string };
};

const tauriFs: ProjectFs = {
  list: (dir) => invoke<string[]>('list_files', { dir }),
  read: async (path) => new Uint8Array(await invoke<ArrayBuffer>('read_file', { path })),
  write: async (path, bytes) => {
    await invoke('write_file', bytes, { headers: { 'x-path': encodeURIComponent(path) } });
  },
  remove: async (path) => {
    await invoke('remove_file', { path });
  },
};

const tauriExternal: ReadFs = {
  list: (dir) => invoke<string[]>('list_external', { dir }),
  read: async (path) => new Uint8Array(await invoke<ArrayBuffer>('read_external', { path })),
};

const packMissing = (place: string, e: unknown) => new CoreError('ui.packMissing', { place, detail: String(e) }, `cannot open ${place}: ${String(e)}`);

async function pickFolder(title: string): Promise<string | null> {
  const { open } = await import('@tauri-apps/plugin-dialog');
  const picked = await open({ directory: true, title });
  return typeof picked === 'string' ? picked : null;
}

const tauriBackend: Backend = {
  kind: 'tauri',
  pick: () => pickFolder(i18n().t('dialog.openProject')),
  async open(path) {
    let root: string;
    try {
      root = await invoke<string>('open_project', { path });
    } catch (e) {
      // The Rust shell answers in English; map the common case to its message code (M3b).
      if (String(e).includes('no project.yaml')) throw new CoreError('project.noYaml', {}, String(e));
      throw e;
    }
    return { root, fs: tauriFs };
  },
  pickNewSource: () => pickFolder(i18n().t('dialog.pickNewSource')),
  async openNewSource(path) {
    const root = await invoke<string>('open_external', { path });
    return { root, fs: tauriExternal };
  },
  async createProject(path) {
    try {
      return { root: await invoke<string>('create_project', { path }), fs: tauriFs };
    } catch (e) {
      if (String(e).includes('not empty')) throw new CoreError('newProject.notEmpty', { path }, String(e));
      throw new CoreError('ui.backendError', { detail: String(e) }, String(e));
    }
  },
  pickAnyFolder: (title) => pickFolder(title),
  steamGames: () => invoke<string[]>('steam_games'),
  steamPacks: (appId, folder) => invoke<InstalledPacks>('steam_packs', { appId, folder }),
  async pickPacks(title, multiple) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const picked = await open({ multiple, title, filters: [{ name: 'Total War', extensions: ['pack'] }] });
    return picked === null ? [] : Array.isArray(picked) ? picked : [picked];
  },
  async openPack(place) {
    let size: number;
    try {
      size = await invoke<number>('pack_size', { place });
    } catch (e) {
      throw packMissing(place, e);
    }
    return { size, read: async (offset, length) => new Uint8Array(await invoke<ArrayBuffer>('pack_read', { place, offset, length })) };
  },
  async installMod(from, place, known) {
    try {
      return await invoke<InstallResult>('install_mod', { from, place, known: known?.place === place ? [known.size, known.modified] : null });
    } catch (e) {
      throw installFailure(e);
    }
  },
  deepl: deeplHttpTransport(tauriDeepl),
  deeplKey: tauriKey('deepl'),
  gemini: geminiClient(tauriGemini),
  geminiKey: tauriKey('gemini'),
};

async function ok(res: Response): Promise<Response> {
  if (!res.ok) throw new CoreError('ui.backendError', { detail: await res.text() }, 'dev backend error');
  return res;
}

const q = (k: string, v: string) => `${k}=${encodeURIComponent(v)}`;

const devFs: ProjectFs = {
  list: async (dir) => (await ok(await fetch(`/__tw/list?${q('dir', dir)}`))).json(),
  read: async (path) => new Uint8Array(await (await ok(await fetch(`/__tw/read?${q('path', path)}`))).arrayBuffer()),
  write: async (path, bytes) => {
    await ok(await fetch(`/__tw/write?${q('path', path)}`, { method: 'POST', body: bytes as Uint8Array<ArrayBuffer> }));
  },
  remove: async (path) => {
    await ok(await fetch(`/__tw/remove?${q('path', path)}`, { method: 'POST' }));
  },
};

const devExternal: ReadFs = {
  list: async (dir) => (await ok(await fetch(`/__tw/ext-list?${q('dir', dir)}`))).json(),
  read: async (path) => new Uint8Array(await (await ok(await fetch(`/__tw/ext-read?${q('path', path)}`))).arrayBuffer()),
};

const devBackend: Backend = {
  kind: 'dev',
  async pick() {
    return 'dev';
  },
  async open() {
    const res = await fetch('/__tw/info');
    if (!res.ok) throw new CoreError('ui.devNotServed', {}, 'the dev project is not served');
    const { root } = (await res.json()) as { root: string };
    return { root, fs: devFs };
  },
  async pickNewSource() {
    const { root } = (await (await ok(await fetch('/__tw/ext-info'))).json()) as { root: string | null };
    if (!root) throw new CoreError('ui.devNoNewSource', {}, 'no new source is configured for dev mode');
    return root;
  },
  async openNewSource(path) {
    const res = await fetch(`/__tw/ext-open?${q('path', path)}`, { method: 'POST' });
    if (!res.ok) throw new CoreError('ui.backendError', { detail: await res.text() }, 'dev backend error');
    return { root: path, fs: devExternal };
  },
  async createProject(path) {
    const res = await fetch(`/__tw/create?${q('path', path)}`, { method: 'POST' });
    if (!res.ok) {
      const detail = await res.text();
      if (detail.includes('not empty')) throw new CoreError('newProject.notEmpty', { path }, detail);
      throw new CoreError('ui.backendError', { detail }, 'dev backend error');
    }
    const { root } = (await res.json()) as { root: string };
    return { root, fs: devFs };
  },
  // The browser preview cannot show a folder dialog: paths are typed into the form.
  pickAnyFolder: async () => null,
  steamGames: async () => (await (await ok(await fetch('/__tw/steam-games'))).json()) as string[],
  steamPacks: async (appId, folder) => (await (await ok(await fetch(`/__tw/steam-packs?${q('app', appId)}&${q('folder', folder)}`))).json()) as InstalledPacks,
  pickPacks: async () => [],
  async openPack(place) {
    const res = await fetch(`/__tw/pack-size?${q('place', place)}`);
    if (!res.ok) throw packMissing(place, await res.text());
    const size = (await res.json()) as number;
    return {
      size,
      read: async (offset, length) =>
        new Uint8Array(await (await ok(await fetch(`/__tw/pack-read?${q('place', place)}&offset=${offset}&length=${length}`))).arrayBuffer()),
    };
  },
  async installMod(from, place, known) {
    const res = await fetch('/__tw/install', { method: 'POST', body: JSON.stringify({ from, place, known: known?.place === place ? [known.size, known.modified] : null }) });
    if (!res.ok) throw installFailure(await res.text());
    return (await res.json()) as InstallResult;
  },
  deepl: deeplHttpTransport(devDeepl),
  deeplKey: devKey('deepl'),
  gemini: geminiClient(devGemini),
  geminiKey: devKey('gemini'),
};

export const backend: Backend = isTauri() ? tauriBackend : devBackend;

/** Sets the window title (M8 item 15): the document title in a browser, the native one in the app. */
export function setWindowTitle(title: string): void {
  if (document.title !== title) document.title = title;
  if (isTauri()) {
    void import('@tauri-apps/api/window').then(({ getCurrentWindow }) => getCurrentWindow().setTitle(title)).catch(() => undefined);
  }
}
