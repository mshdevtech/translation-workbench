// Which words are forms of one word (§8 "Word-form discovery"). No dictionary: two words belong
// together when they share a base and differ only in endings of one group, such as the endings of a
// noun. The groups come from the language pack; without them a form is the word with up to two more
// characters. A guess that ticks and sorts a list, never a change by itself.

export interface EndingGroup {
  endings: readonly string[];
  /** The last vowel of the base may differ: і in one form, о or е in another (Ukrainian ніч, ночі). */
  vowel?: boolean;
  /** Endings that stand for each other after another base (Ukrainian а after a hard consonant, я after a soft one). */
  alike?: readonly (readonly string[])[];
}
export type Inflection = readonly EndingGroup[];

const MIN_BASE = 2;
const MORE = 2;
const LAST_VOWEL = /[іоеє](?=[^аеєиіїоуюя]+$)/u;

function sameBase(a: string, b: string, vowel: boolean | undefined): boolean {
  if (a === b) return true;
  if (!vowel || a.length !== b.length || a.replace(LAST_VOWEL, '*') !== b.replace(LAST_VOWEL, '*')) return false;
  const at = a.search(LAST_VOWEL);
  // Between о and е there is no such change.
  return at >= 0 && (a[at] === 'і') !== (b[at] === 'і');
}

interface Split {
  group: EndingGroup;
  base: string;
  ending: string;
}

function splits(word: string, inflection: Inflection): Split[] {
  return inflection.flatMap((group) =>
    group.endings.flatMap((ending) => (word.endsWith(ending) && word.length - ending.length >= MIN_BASE ? [{ group, base: word.slice(0, word.length - ending.length), ending }] : [])),
  );
}

/** A test for the forms of a word; case is ignored. */
export function formsOf(word: string, inflection: Inflection | undefined): (form: string) => boolean {
  const w = word.trim().toLocaleLowerCase();
  if (w === '') return () => false;
  if (!inflection) return (form) => form.toLocaleLowerCase().startsWith(w) && form.length <= w.length + MORE;
  const own = splits(w, inflection);
  return (form) => {
    const f = form.toLocaleLowerCase();
    return f === w || own.some(({ group, base }) => group.endings.some((e) => f.endsWith(e) && sameBase(base, f.slice(0, f.length - e.length), group.vowel)));
  };
}

const VOWEL_END = /[аеєиіїоуюяь]$/u;

/**
 * The replacement in the same form: "recruit → hire" for "recruits" gives "hires". `known` are words
 * of the project: a form that is written there is taken before one that is put together, since its
 * base may differ. Empty when the two words do not inflect alike, for the user to type.
 */
export function inflectLike(word: string, form: string, replacement: string, known: readonly string[], inflection: Inflection): string {
  const [w, f, r] = [word, form, replacement].map((x) => x.trim().toLocaleLowerCase()) as [string, string, string];
  if (r === '') return '';
  if (f === w) return replacement.trim();
  const alike = (group: EndingGroup, ending: string) => group.alike?.find((a) => a.includes(ending)) ?? [ending];
  const pairs = splits(w, inflection).flatMap(({ group, base, ending }) =>
    group.endings.flatMap((to) => {
      if (!f.endsWith(to) || !sameBase(base, f.slice(0, f.length - to.length), group.vowel)) return [];
      return alike(group, ending).flatMap((own) => {
        if (!r.endsWith(own) || r.length - own.length < MIN_BASE) return [];
        // A word without an ending is not one that ends in a vowel.
        if (own === '' && VOWEL_END.test(r)) return [];
        return [{ group, to, base: r.slice(0, r.length - own.length), exact: own === ending }];
      });
    }),
  );
  const written = (group: EndingGroup, base: string, to: string) => known.find((k) => k.endsWith(to) && sameBase(base, k.slice(0, k.length - to.length), group.vowel));
  for (const { group, to, base } of pairs) {
    const found = written(group, base, to);
    if (found) return found;
  }
  for (const { group, to, base } of pairs) {
    for (const other of alike(group, to)) {
      const found = written(group, base, other);
      if (found) return found;
    }
  }
  const first = pairs.find((p) => p.exact);
  if (!first) return '';
  // Another form in the project shows how the base looks before an ending.
  for (const e of first.group.vowel && first.to !== '' ? first.group.endings : []) {
    const k = e === '' ? undefined : written(first.group, first.base, e);
    if (k) return k.slice(0, k.length - e.length) + first.to;
  }
  // The і of a last syllable may turn into о or е (набір, набору): not known here, so not guessed.
  if (first.group.vowel && first.to !== '' && r === first.base && first.base[first.base.search(LAST_VOWEL)] === 'і') return '';
  return first.base + first.to;
}
