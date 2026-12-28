// Choosing installed mods (M9 step 3) and noticing that one was updated. Pure: tested.
import { type InstalledMod, packFileName, packOrder, type PacksConfig, type Reference, type ScannedMod } from '@tw/core';

export type Role = 'source' | 'target' | 'reference';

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

/**
 * The packs in the order the game uses, and the references: packs of one language are one reference.
 * A language the project already has a reference for uses that one, the one from packs first.
 */
export function toPacks(choices: Choices, have: readonly Reference[] = [], linked: PacksConfig['references'] = {}): { packs: PacksConfig; references: Reference[] } {
  const of = (role: Role) => Object.keys(choices).filter((p) => choices[p]!.role === role);
  const byLang = new Map<string, string[]>();
  for (const p of of('reference')) byLang.set(choices[p]!.lang, [...(byLang.get(choices[p]!.lang) ?? []), p]);
  const references = [...byLang.keys()].map((lang) => {
    const same = have.filter((r) => r.lang === lang);
    return { id: (same.find((r) => linked[r.id]) ?? same[0])?.id ?? lang, lang };
  });
  const packs: PacksConfig = { source: packOrder(of('source')), references: Object.fromEntries(references.map((r) => [r.id, packOrder(byLang.get(r.lang)!)])) };
  const [target] = of('target');
  if (target !== undefined) packs.target = target;
  return { packs, references };
}

export function fromPacks(packs: PacksConfig | undefined, references: readonly Reference[] = []): Choices {
  const out: Choices = {};
  for (const p of packs?.source ?? []) out[p] = { role: 'source', lang: '' };
  for (const [id, places] of Object.entries(packs?.references ?? {})) for (const p of places) out[p] = { role: 'reference', lang: references.find((r) => r.id === id)?.lang ?? id };
  if (packs?.target !== undefined) out[packs.target] = { role: 'target', lang: '' };
  return out;
}

/** Every word of the search is in the mod's title or file name. */
export function matches(mod: InstalledMod, search: string): boolean {
  const text = `${mod.title} ${mod.file}`.toLowerCase();
  return search.toLowerCase().split(/\s+/).every((w) => text.includes(w));
}

export interface PackState {
  place: string;
  /** What the project uses it for. A newer reference changes no text to translate. */
  role: 'source' | 'reference';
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
  const source = new Set(packs.source);
  return [...new Set([...source, ...Object.values(packs.references).flat()])].map((place) => {
    const mod = byPlace.get(place);
    const had = taken[place];
    return {
      place,
      role: source.has(place) ? 'source' : 'reference',
      title: mod?.title ?? packFileName(place),
      updated: mod?.updated,
      taken: had,
      newer: mod !== undefined && had !== undefined && mod.updated > had,
      waiting: mod?.waiting,
    };
  });
}

/** What the user has to do about the mods: take a new original, may take new references, wait for Steam, or nothing. */
export type ModAdvice = 'source' | 'reference' | 'waiting' | 'check' | 'none';
export function modAdvice(states: readonly PackState[]): ModAdvice {
  if (states.some((s) => s.newer && s.role === 'source')) return 'source';
  if (states.some((s) => s.waiting !== undefined && s.role === 'source')) return 'waiting';
  if (states.some((s) => s.newer)) return 'reference';
  if (states.some((s) => s.updated !== undefined && s.taken === undefined)) return 'check';
  return 'none';
}

/** What to remember after the project took the installed version of its packs. */
export function takenDates(packs: PacksConfig, installed: readonly InstalledMod[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of packStates(packs, {}, installed)) if (s.updated !== undefined) out[s.place] = s.updated;
  return out;
}
