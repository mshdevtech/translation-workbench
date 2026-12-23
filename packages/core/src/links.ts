// Rows that belong together (§9 `script-text`): a script looks for one of its own texts inside text on
// the screen. "Crusade for" is searched for in the title of a mission, so the translated titles
// must hold the translation of "Crusade for", or the script does not know the mission.
import type { Unit } from './model.ts';
import type { ProjectFile } from './project.ts';
import { isScript } from './scripts.ts';

/** A game row and the script's texts it has to hold. Units change in place, so these stay current. */
export interface LinkedRow {
  unit: Unit;
  texts: Unit[];
}
export type LinkedRows = ReadonlyMap<string, LinkedRow>;

export const linkKey = (u: Pick<Unit, 'file' | 'key'>) => `${u.file}\u0000${u.key}`;
const firstWord = (s: string) => /^[^\s\p{P}]*/u.exec(s)![0];

/** The last part of a script's key when it is a code name: `att_reg_italia_roma` of a table of names. */
const idOf = (key: string) => /[.[]([a-z0-9]+(?:_[a-z0-9]+)+)\]?$/i.exec(key)?.[1];

/**
 * The original decides which rows are linked. A table of names has the game's own ids as keys, so
 * the row with that id is meant and not every person called Leon; if the game has several names for
 * the id (`regions_onscreen_…`, `regions_battle_name_…`), the one on the screen. Any other text is
 * linked to the game texts that start with it; a single word only to the same text, because many
 * sentences start with "Rome".
 */
export function linkedRows(files: readonly ProjectFile[]): LinkedRows {
  const phrases = new Map<string, { unit: Unit; id: string | undefined; rows: Unit[]; own: Unit[] }[]>();
  for (const f of files) {
    for (const unit of f.units) {
      if (!f.sought.has(unit.key) || !/\p{L}/u.test(unit.source)) continue;
      const w = firstWord(unit.source);
      phrases.set(w, [...(phrases.get(w) ?? []), { unit, id: idOf(unit.key), rows: [], own: [] }]);
    }
  }
  if (phrases.size === 0) return new Map();
  for (const f of files) {
    if (isScript(f)) continue;
    for (const u of f.units) {
      for (const p of phrases.get(firstWord(u.source)) ?? []) {
        if (!u.source.startsWith(p.unit.source) || /^\p{L}/u.test(u.source.slice(p.unit.source.length))) continue;
        if (p.id !== undefined && u.key.endsWith(p.id)) p.own.push(u);
        // A name with an id that the game has no row for says nothing about other rows with that name.
        else if (/\s/.test(p.unit.source.trim()) || (p.id === undefined && u.source === p.unit.source)) p.rows.push(u);
      }
    }
  }
  const out = new Map<string, LinkedRow>();
  for (const p of [...phrases.values()].flat()) {
    const shown = p.own.filter((u) => /screen/i.test(u.key));
    for (const u of [shown, p.own, p.rows].find((x) => x.length > 0) ?? []) out.set(linkKey(u), { unit: u, texts: [...(out.get(linkKey(u))?.texts ?? []), p.unit] });
  }
  return out;
}
