// What a glossary term is filled in with: the words the user selected, or the whole text of a row
// when it is short enough to be a term itself. Pure: tested without a UI.
import type { LanguageConfig, Unit } from '@tw/core';
import { toEditor } from './editor.ts';

const LONGEST = 40;

export function termFrom(text: string, selected = ''): string {
  const chosen = selected.replace(/\s+/gu, ' ').trim();
  if (chosen !== '') return chosen;
  const whole = text.trim();
  // A line break or a code of the game means a sentence or a template, not a term.
  return whole.length <= LONGEST && !/\n|\\n|\[\[|[{}%<>]/u.test(whole) ? whole : '';
}

/** Languages a term can be in: '' for the original, then those of the references. */
export function termLangs(languages: Pick<LanguageConfig, 'source' | 'reference'>): string[] {
  const known = new Set([languages.source.toLowerCase()]);
  const out = [''];
  for (const { lang } of languages.reference) {
    if (known.has(lang.toLowerCase())) continue;
    known.add(lang.toLowerCase());
    out.push(lang);
  }
  return out;
}

/** A term in this language from a row: the selected words, or its short text in the original or a reference. */
export function termIn(unit: Pick<Unit, 'source' | 'refs'>, lang: string, selected = '', refs: readonly { id: string; lang: string }[] = []): string {
  if (lang === '') return termFrom(toEditor(unit.source), selected);
  const ref = refs.find((r) => r.lang === lang && (unit.refs[r.id] ?? '').trim() !== '');
  return termFrom(ref ? toEditor(unit.refs[ref.id]!) : '', selected);
}
