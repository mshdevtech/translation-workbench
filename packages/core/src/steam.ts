// Installed games and mods, from the files Steam and the game's launcher keep on the computer
// (M9 step 3). Nothing is asked from the network. The shell reads the files; this module makes
// sense of them.
import { isLocPath } from './loc.ts';
import { luaAdapter } from './adapters/lua.ts';
import { messageOf } from './messages.ts';
import { packFileName } from './mod.ts';
import { type ByteSource, packPathKey, readPackIndex } from './pack.ts';

export type Vdf = { [key: string]: string | Vdf };

/** Valve's text format: `"key" "value"` and `"key" { … }`. A broken file gives what could be read. */
export function parseVdf(text: string): Vdf {
  const root: Vdf = {};
  const stack: Vdf[] = [root];
  let key: string | undefined;
  for (const m of text.matchAll(/\/\/[^\n]*|"((?:[^"\\]|\\.)*)"|([{}])/g)) {
    const top = stack[stack.length - 1]!;
    if (m[1] !== undefined) {
      const s = m[1].replace(/\\(.)/g, '$1');
      if (key === undefined) key = s;
      else {
        top[key] = s;
        key = undefined;
      }
    } else if (m[2] === '{' && key !== undefined) {
      const next: Vdf = {};
      top[key] = next;
      stack.push(next);
      key = undefined;
    } else if (m[2] === '}') {
      key = undefined;
      if (stack.length > 1) stack.pop();
    }
  }
  return root;
}

const child = (v: Vdf | undefined, key: string): Vdf | undefined => (typeof v?.[key] === 'object' ? v[key] : undefined);
const textOf = (v: Vdf | undefined, key: string): string | undefined => (typeof v?.[key] === 'string' ? v[key] : undefined);

export interface SteamGame {
  appId: string;
  name: string;
  /** Its folder in steamapps/common. */
  folder: string;
}

/** The game of an appmanifest_*.acf file. */
export function steamGame(manifest: string): SteamGame | undefined {
  const app = child(parseVdf(manifest), 'AppState');
  const [appId, name, folder] = ['appid', 'name', 'installdir'].map((k) => textOf(app, k));
  return appId && name && folder ? { appId, name, folder } : undefined;
}

export interface InstalledPack {
  /** Its place in project.yaml. */
  place: string;
  size: number;
  /** When the file was last written, in seconds since 1970. */
  modified: number;
}

export interface InstalledMod {
  place: string;
  file: string;
  /** From the game's launcher; the file name when it does not know the mod. */
  title: string;
  size: number;
  /** When the author last updated the installed version (seconds since 1970). */
  updated: number;
  /** When a newer version came out that Steam has not downloaded yet. */
  waiting: number | undefined;
}

const seconds = (s: string | undefined): number | undefined => {
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

/** The end of a path that names a pack whatever drive or library it is in. */
const tail = (path: string) => packPathKey(path).split('/').slice(-2).join('/');

/** `workshop` is appworkshop_<id>.acf, `launcher` the launcher's *-moddata.dat files. Newest first. */
export function installedMods(raw: { workshop: string; launcher: readonly string[]; packs: readonly InstalledPack[] }): InstalledMod[] {
  const acf = child(parseVdf(raw.workshop), 'AppWorkshop');
  const titles = new Map<string, string>();
  for (const text of raw.launcher) {
    try {
      const list: unknown = JSON.parse(text.replace(/^\ufeff/, ''));
      if (!Array.isArray(list)) continue;
      for (const e of list as Record<string, unknown>[]) {
        if (typeof e?.name === 'string' && typeof e.packfile === 'string' && e.name.trim() !== '') titles.set(tail(e.packfile), e.name.trim());
      }
    } catch {
      /* titles are a nicety: without them the file name is shown */
    }
  }
  return raw.packs
    .map((p) => {
      const file = packFileName(p.place);
      const id = /^workshop:(\d+)\//.exec(p.place)?.[1];
      const item = (section: string) => (id === undefined ? undefined : child(child(acf, section), id));
      const updated = seconds(textOf(item('WorkshopItemsInstalled'), 'timeupdated'));
      const latest = seconds(textOf(item('WorkshopItemDetails'), 'latest_timeupdated'));
      const key = id === undefined ? `data/${file.toLowerCase()}` : `${id}/${file.toLowerCase()}`;
      return {
        place: p.place,
        file,
        title: titles.get(key) ?? file.replace(/\.pack$/i, ''),
        size: p.size,
        updated: updated ?? p.modified,
        waiting: updated !== undefined && latest !== undefined && latest > updated ? latest : undefined,
      };
    })
    .sort((a, b) => b.updated - a.updated || (a.title < b.title ? -1 : 1));
}

export interface PackScan {
  /** Paths of the files that can hold text: loc tables with rows, and Lua scripts. */
  text: string[];
  /** Their size in bytes. */
  textSize: number;
  /** A pack of the game itself, not a mod. */
  official: boolean;
  /** Why the pack cannot be read, as a message code. */
  problem?: string;
}

export type ScannedMod = InstalledMod & PackScan;

/** An empty loc table is its 14-byte header. */
const EMPTY_LOC = 14;

/** What a pack holds, from its index alone. */
export async function scanPack(src: ByteSource): Promise<PackScan> {
  try {
    const pack = await readPackIndex(src);
    const files = pack.files.filter((f) => (isLocPath(f.path) ? f.size > EMPTY_LOC : luaAdapter.detect(f.path)));
    return { text: files.map((f) => f.path), textSize: files.reduce((n, f) => n + f.size, 0), official: pack.type !== 'mod' && pack.type !== 'movie' };
  } catch (e) {
    return { text: [], textSize: 0, official: false, problem: messageOf(e).code };
  }
}

const words = (title: string) => title.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 3).join(' ');

/**
 * Mods that probably belong to the original too. With a translation or reference chosen: the mods
 * that hold the files it translates, the largest share first. Otherwise: mods whose title starts
 * with the same three words as a chosen original.
 */
export function suggestOriginals(all: readonly ScannedMod[], chosen: { source: readonly ScannedMod[]; other: readonly ScannedMod[] }): ScannedMod[] {
  const taken = new Set([...chosen.source, ...chosen.other].map((m) => m.place));
  const free = all.filter((m) => !taken.has(m.place) && !m.official && m.text.length > 0);
  const paths = (m: ScannedMod) => m.text.map(packPathKey);
  const total = new Set(chosen.other.flatMap(paths));
  const left = new Set(total);
  for (const m of chosen.source) for (const p of paths(m)) left.delete(p);
  const out: ScannedMod[] = [];
  while (left.size > 0) {
    let best: { mod: ScannedMod; covers: string[] } | undefined;
    for (const m of free) {
      if (out.includes(m)) continue;
      const covers = paths(m).filter((p) => left.has(p));
      if (covers.length > (best?.covers.length ?? 0)) best = { mod: m, covers };
    }
    // A mod that shares only a file or two is not what the translation was made for.
    if (!best || best.covers.length < total.size * 0.05) break;
    out.push(best.mod);
    for (const p of best.covers) left.delete(p);
  }
  if (out.length > 0) return out;
  const names = new Set(chosen.source.map((m) => words(m.title)).filter((w) => w.split(' ').length === 3));
  return free.filter((m) => names.has(words(m.title)));
}
