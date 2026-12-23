// Installed games and mods for the picker (M9 step 3). Kept for the session; "Refresh" reads again.
import { type CoreMessage, installedMods, type InstalledMod, messageOf, packFileName, type PacksConfig, type ScannedMod, scanPack, type SteamGame, steamGame } from '@tw/core';
import { create } from 'zustand';
import { backend } from './backend.ts';

interface ModsState {
  games?: SteamGame[] | undefined;
  /** Scanned mods by Steam app id. */
  mods: Record<string, ScannedMod[]>;
  loading: boolean;
  error?: CoreMessage | undefined;
  loadGames(): Promise<void>;
  loadMods(game: SteamGame, again?: boolean): Promise<void>;
}

const AT_ONCE = 6;

const listGames = async (): Promise<SteamGame[]> =>
  (await backend.steamGames()).map(steamGame).filter((g) => g !== undefined).sort((a, b) => (a.name < b.name ? -1 : 1));

const listMods = async (game: SteamGame): Promise<InstalledMod[]> => installedMods(await backend.steamPacks(game.appId, game.folder));

/** Opens and scans packs that are not in the list of installed ones (chosen by hand). */
export async function scanPlace(mod: InstalledMod): Promise<ScannedMod> {
  try {
    return { ...mod, ...(await scanPack(await backend.openPack(mod.place))) };
  } catch (e) {
    return { ...mod, text: [], textSize: 0, official: false, problem: messageOf(e).code };
  }
}

/**
 * Where to put the built mod: the data folder of the game the original comes from, as
 * `data:<game folder>/<name>.pack`. A translation continued from the Workshop gets its own name, so
 * that the game does not mix it up with the published one.
 */
export async function installPlace(packs: PacksConfig): Promise<{ place: string; replaces: boolean } | undefined> {
  const file = packs.target === undefined ? undefined : packFileName(packs.target);
  for (const game of await listGames()) {
    const mods = await listMods(game);
    if (!mods.some((m) => packs.source.includes(m.place))) continue;
    const name = file === undefined ? `${game.folder.replace(/[^\p{L}\p{N}]+/gu, '_')}_translation.pack` : packs.target!.startsWith('workshop:') ? file.replace(/\.pack$/i, '_test.pack') : file;
    const place = `data:${game.folder}/${name}`;
    return { place, replaces: mods.some((m) => m.place.toLowerCase() === place.toLowerCase()) };
  }
  return undefined;
}

/** Every installed pack with its dates, without looking inside. Empty when Steam cannot be read. */
export async function allInstalled(): Promise<InstalledMod[]> {
  try {
    return (await Promise.all((await listGames()).map(listMods))).flat();
  } catch {
    return [];
  }
}

export const useMods = create<ModsState>((set, get) => ({
  mods: {},
  loading: false,
  async loadGames() {
    if (get().games || get().loading) return;
    set({ loading: true, error: undefined });
    try {
      set({ games: await listGames() });
    } catch (e) {
      set({ error: messageOf(e), games: [] });
    } finally {
      set({ loading: false });
    }
  },
  async loadMods(game, again = false) {
    if (get().loading || (get().mods[game.appId] && !again)) return;
    set({ loading: true, error: undefined });
    try {
      const list = await listMods(game);
      const known = new Map((get().mods[game.appId] ?? []).map((m) => [`${m.place} ${m.size} ${m.updated}`, m]));
      const out: ScannedMod[] = [];
      for (let i = 0; i < list.length; i += AT_ONCE) {
        out.push(...(await Promise.all(list.slice(i, i + AT_ONCE).map(async (m) => {
          const old = known.get(`${m.place} ${m.size} ${m.updated}`);
          return old ? { ...old, ...m } : scanPlace(m);
        }))));
      }
      set({ mods: { ...get().mods, [game.appId]: out } });
    } catch (e) {
      set({ error: messageOf(e) });
    } finally {
      set({ loading: false });
    }
  },
}));
