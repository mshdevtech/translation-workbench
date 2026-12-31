// The words of the originals and references that the words being replaced stand for. Finding them
// takes a moment in a large project, so the list is shown first and the marks come after it, a few
// rows at a time.
import { type CounterpartPlaces, counterpartsOf, type Project, type Unit } from '@tw/core';
import { useEffect, useState } from 'react';

export interface WordInRow {
  id: string;
  unit: Unit;
  word: string;
  /** Where the word is in the translation, 0 to 1. */
  at: number;
}

/** Forms of one word begin alike; they are looked up together, which says more than each alone. */
const groupOf = (word: string) => [...word.trim().toLocaleLowerCase()].slice(0, 4).join('');
/** How long to work before the screen gets its turn. */
const TURN_MS = 40;
const NONE: ReadonlyMap<string, CounterpartPlaces> = new Map();

export function useCounterparts(project: Project, words: readonly string[], rows: readonly WordInRow[]): ReadonlyMap<string, CounterpartPlaces> {
  const [found, setFound] = useState(NONE);
  useEffect(() => {
    setFound(NONE);
    if (rows.length === 0) return;
    const finders = new Map<string, ReturnType<typeof counterpartsOf>>();
    const out = new Map<string, CounterpartPlaces>();
    let next = 0;
    const work = () => {
      const until = performance.now() + TURN_MS;
      while (next < rows.length && performance.now() < until) {
        const { id, unit, word, at } = rows[next++]!;
        const group = groupOf(word);
        let find = finders.get(group);
        if (!find) finders.set(group, (find = counterpartsOf(project, [word, ...words.filter((w) => groupOf(w) === group)])));
        out.set(id, find(unit, at));
      }
      setFound(new Map(out));
      if (next < rows.length) timer = setTimeout(work);
    };
    let timer = setTimeout(work, 30);
    return () => clearTimeout(timer);
  }, [project, words, rows]);
  return found;
}
