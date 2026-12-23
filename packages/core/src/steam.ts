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

const textPaths = (mods: readonly ScannedMod[]) => new Set(mods.flatMap((m) => m.text.map(packPathKey)));

/** How many text files of a mod also exist in the given mods. */
export function sharedFiles(mod: ScannedMod, others: readonly ScannedMod[]): number {
  const theirs = textPaths(others);
  return [...textPaths([mod])].filter((p) => theirs.has(p)).length;
}

/**
 * Mods that hold files the translation translates and that are not chosen yet, the largest share
 * first. Only files count, never names: a mod with a like name can be a separate add-on.
 */
export function suggestOriginals(all: readonly ScannedMod[], chosen: readonly ScannedMod[], translation: ScannedMod): ScannedMod[] {
  const free = all.filter((m) => m.place !== translation.place && !chosen.some((c) => c.place === m.place) && !m.official && m.text.length > 0 && modKind(m) !== 'translation');
  const total = textPaths([translation]);
  const have = textPaths(chosen);
  const left = new Set([...total].filter((p) => !have.has(p)));
  const out: ScannedMod[] = [];
  while (left.size > 0) {
    let best: { mod: ScannedMod; covers: string[] } | undefined;
    for (const m of free) {
      if (out.includes(m)) continue;
      const covers = [...textPaths([m])].filter((p) => left.has(p));
      if (covers.length > (best?.covers.length ?? 0)) best = { mod: m, covers };
    }
    // A mod that shares only a file or two is not what the translation was made for.
    if (!best || best.covers.length < total.size * 0.05) break;
    out.push(best.mod);
    for (const p of best.covers) left.delete(p);
  }
  return out;
}

/** main: a part of the mod itself; addon: a separate mod for it; translation; game: the game's own pack. */
export type ModKind = 'main' | 'addon' | 'translation' | 'game';

export interface ModGroup {
  /** The shared name of its mods, or '' for the mods that belong to no group. */
  name: string;
  mods: { mod: ScannedMod; kind: ModKind }[];
}

const TRANSLATION = /translat|locali[sz]ation|ukraini[sz]ation|переклад|українізац|локалізац|перевод|русификат|локализац|traduc|traduz|übersetz|tłumacz|spolszcz|fordítás|çeviri|汉化|翻译|翻譯/iu;
const LANGUAGE_AT_END = /(?:^|[^a-z])(?:english|russian|ukrainian|polish|german|french|spanish|italian|turkish|czech|hungarian|portuguese|brazilian|chinese|korean|japanese)\.pack$/i;
const ADDON = /sub-?mod|add-?on/i;
/** A part of the mod itself holds at least this share of the text files of its largest part. */
const MAIN_SHARE = 0.25;

function modKind(m: ScannedMod): 'game' | 'translation' | 'addon' | undefined {
  if (m.official) return 'game';
  if (TRANSLATION.test(`${m.title} ${m.file}`) || LANGUAGE_AT_END.test(m.file)) return 'translation';
  return ADDON.test(m.title) ? 'addon' : undefined;
}

const words = (s: string) => s.toLowerCase().match(/\p{L}+|\p{N}+/gu) ?? [];
const holds = (list: readonly string[], part: readonly string[]) => list.some((_, i) => part.every((w, j) => list[i + j] === w));

/**
 * Mods with text, grouped by the mod they belong to. A name is three words that start the titles of
 * two or more mods ("Medieval Kingdoms 1212"); its initials count too ("MK1212"). The largest group
 * comes first, and in it the main parts, then add-ons, then translations.
 */
export function groupMods(all: readonly ScannedMod[]): ModGroup[] {
  const names = new Map<string, { name: string; count: number }>();
  for (const m of all) {
    if (m.official) continue;
    const key = words(m.title).slice(0, 3);
    if (key.length < 3) continue;
    const name = /^(?:[^\p{L}\p{N}]*(?:\p{L}+|\p{N}+)){3}/u.exec(m.title)?.[0].trim() ?? key.join(' ');
    const old = names.get(key.join(' '));
    names.set(key.join(' '), { name: old?.name ?? name, count: (old?.count ?? 0) + 1 });
  }
  const text = all.filter((m) => m.text.length > 0);
  const found = [...names].filter(([, v]) => v.count > 1).map(([key, { name }]) => {
    const full = key.split(' ');
    const initials = [full.filter((w) => /\p{L}/u.test(w)).map((w) => w[0]).join(''), ...full.filter((w) => /\p{N}/u.test(w))];
    const mods = text.filter((m) => {
      if (m.official) return false;
      const w = [...words(m.title), '|', ...words(m.file)];
      return holds(w, full) || (initials.length > 1 && initials[0]!.length > 1 && holds(w, initials));
    });
    return { name, mods, size: mods.reduce((n, m) => n + m.text.length, 0) };
  });
  const taken = new Set<ScannedMod>();
  const groups: ModGroup[] = [];
  for (const g of found.sort((a, b) => b.size - a.size)) {
    const mods = g.mods.filter((m) => !taken.has(m));
    if (mods.length < 2) continue;
    for (const m of mods) taken.add(m);
    const biggest = Math.max(0, ...mods.filter((m) => modKind(m) === undefined).map((m) => m.text.length));
    const kinds = mods.map((mod) => ({ mod, kind: modKind(mod) ?? (mod.text.length >= biggest * MAIN_SHARE ? ('main' as const) : ('addon' as const)) }));
    groups.push({ name: g.name, mods: sorted(kinds) });
  }
  const rest = text.filter((m) => !taken.has(m)).map((mod) => ({ mod, kind: modKind(mod) ?? ('main' as const) }));
  if (rest.length > 0) groups.push({ name: '', mods: rest.sort((a, b) => (a.mod.title.toLowerCase() < b.mod.title.toLowerCase() ? -1 : 1)) });
  return groups;
}

const KIND_ORDER: ModKind[] = ['main', 'addon', 'translation', 'game'];
const sorted = (mods: ModGroup['mods']) => mods.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || b.mod.text.length - a.mod.text.length);
