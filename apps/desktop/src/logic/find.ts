// Finding a word in the texts of a page (§8 "Find on this page"). Pure: tested without a page.

/** Lower case, and one kind of apostrophe, with every character in its place. */
export function fold(text: string): string {
  const low = text.toLowerCase();
  // A few letters (İ) become two in lower case, which would move everything after them.
  const same = low.length === text.length ? low : [...text].map((c) => (c.toLowerCase().length === c.length ? c.toLowerCase() : c)).join('');
  return same.replace(/[’ʼ`]/g, "'");
}

/** Where the word starts in a text; both already folded. Finds do not overlap. */
export function placesOf(text: string, word: string): number[] {
  const out: number[] = [];
  if (word === '') return out;
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + word.length)) out.push(at);
  return out;
}

/** The next place in a circle; the first one when none is chosen yet. */
export const stepTo = (at: number, step: 1 | -1, count: number): number => (count === 0 ? -1 : at < 0 ? 0 : (at + step + count) % count);
