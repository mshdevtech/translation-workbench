// What a glossary term is filled in with: the words the user selected, or the whole text of a row
// when it is short enough to be a term itself. Pure: tested without a UI.
const LONGEST = 40;

export function termFrom(text: string, selected = ''): string {
  const chosen = selected.replace(/\s+/gu, ' ').trim();
  if (chosen !== '') return chosen;
  const whole = text.trim();
  // A line break or a code of the game means a sentence or a template, not a term.
  return whole.length <= LONGEST && !/\n|\\n|\[\[|[{}%<>]/u.test(whole) ? whole : '';
}
