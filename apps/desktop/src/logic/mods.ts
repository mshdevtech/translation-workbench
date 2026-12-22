// Choosing installed mods (M9 step 3) and noticing that one was updated. Pure: tested.
import { type InstalledMod, packFileName, packOrder, type PacksConfig, type ScannedMod } from '@tw/core';

export type Role = 'source' | 'target' | 'reference';
export const ROLES: readonly Role[] = ['source', 'reference', 'target'];

export interface Choice {
  role: Role;
  /** Language code of a reference. */
  lang: string;
}

/** What each chosen pack is for, by its place. */
export type Choices = Record<string, Choice>;

/** Gives a pack a role, or none. Only one pack can be the existing translation. */
export function choose(choices: Choices, place: string, role: Role | undefined): Choices {
  const next: Choices = {};
  for (const [p, c] of Object.entries(choices)) if (p !== place && !(role === 'target' && c.role === 'target')) next[p] = c;
  if (role) next[place] = { role, lang: choices[place]?.lang ?? '' };
  return next;
}

/** The packs in the order the game uses, and the references: packs of one language are one reference. */
export function toPacks(choices: Choices): { packs: PacksConfig; references: { id: string; lang: string }[] } {
  const of = (role: Role) => Object.keys(choices).filter((p) => choices[p]!.role === role);
  const byLang = new Map<string, string[]>();
  for (const p of of('reference')) byLang.set(choices[p]!.lang, [...(byLang.get(choices[p]!.lang) ?? []), p]);
  const packs: PacksConfig = { source: packOrder(of('source')), references: Object.fromEntries([...byLang].map(([lang, places]) => [lang, packOrder(places)])) };
  const [target] = of('target');
  if (target !== undefined) packs.target = target;
  return { packs, references: [...byLang.keys()].map((lang) => ({ id: lang, lang })) };
}

export function fromPacks(packs: PacksConfig | undefined): Choices {
  const out: Choices = {};
  for (const p of packs?.source ?? []) out[p] = { role: 'source', lang: '' };
  if (packs?.target !== undefined) out[packs.target] = { role: 'target', lang: '' };
  return out;
}

/** The mods to show: by default only those with text to translate; chosen ones always. */
export function visibleMods(mods: readonly ScannedMod[], choices: Choices, search: string, all: boolean): ScannedMod[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return mods.filter((m) => {
    if (choices[m.place]) return true;
    if (!all && (m.official || m.text.length === 0)) return false;
    const text = `${m.title} ${m.file}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

export interface PackState {
  place: string;
  title: string;
  /** When the installed version was updated; undefined when the pack is not installed. */
  updated: number | undefined;
  /** Update date of the version the project has; undefined when not known. */
  taken: number | undefined;
  /** The installed version is newer than the project's. */
  newer: boolean;
  /** Steam knows a newer version that is not downloaded yet. */
  waiting: number | undefined;
}

/** The original and reference packs of a project against the installed ones. */
export function packStates(packs: PacksConfig, taken: Record<string, number>, installed: readonly InstalledMod[]): PackState[] {
  const byPlace = new Map(installed.map((m) => [m.place, m]));
  return [...new Set([...packs.source, ...Object.values(packs.references).flat()])].map((place) => {
    const mod = byPlace.get(place);
    const had = taken[place];
    return {
      place,
      title: mod?.title ?? packFileName(place),
      updated: mod?.updated,
      taken: had,
      newer: mod !== undefined && had !== undefined && mod.updated > had,
      waiting: mod?.waiting,
    };
  });
}

/** What to remember after the project took the installed version of its packs. */
export function takenDates(packs: PacksConfig, installed: readonly InstalledMod[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of packStates(packs, {}, installed)) if (s.updated !== undefined) out[s.place] = s.updated;
  return out;
}
