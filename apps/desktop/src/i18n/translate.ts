// The app's own interface language (SPEC §8 "Interface language and help", M3b).
//
// A small own helper, no library: catalogs are flat JSON files, one per language (en.json is the
// default and the fallback). An entry is a string, or plural forms keyed by Intl.PluralRules
// categories ({ one, few, many, other }). `{name}` placeholders are filled from parameters; number
// parameters are formatted with Intl.NumberFormat in the interface language. Messages may use
// <b>…</b> and <code>…</code>, which `splitRich` turns into parts for React (no HTML is injected).

export type Entry = string | Partial<Record<Intl.LDMLPluralRule, string>>;
export type Catalog = Record<string, Entry>;
export type Params = Record<string, string | number>;

/** Interface languages, by BCP-47 code. Their names live in the catalogs (settings.language.<code>). */
export const LANGUAGES = { en: 'en', uk: 'uk' } as const;
export type Lang = keyof typeof LANGUAGES;
export const DEFAULT_LANG: Lang = 'en';

export interface Translator {
  lang: Lang;
  t(key: string, params?: Params): string;
  /** A number in the interface language. */
  n(value: number): string;
  /** A date and time in the interface language. */
  date(value: Date): string;
  time(value: Date): string;
  /** A date without the time. */
  day(value: Date): string;
}

export function createTranslator(lang: Lang, catalogs: Partial<Record<Lang, Catalog>>): Translator {
  const own = catalogs[lang] ?? {};
  const fallback = catalogs[DEFAULT_LANG] ?? {};
  const plurals = new Intl.PluralRules(lang);
  const numbers = new Intl.NumberFormat(lang);
  const dates = new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' });
  const days = new Intl.DateTimeFormat(lang, { dateStyle: 'medium' });
  const times = new Intl.DateTimeFormat(lang, { timeStyle: 'medium' });
  const fill = (text: string, params: Params) =>
    text.replace(/\{(\w+)\}/g, (m, name: string) => {
      const v = params[name];
      return v === undefined ? m : typeof v === 'number' ? numbers.format(v) : v;
    });
  const pick = (entry: Entry, count: number | undefined, english: boolean): string | undefined => {
    if (typeof entry === 'string') return entry;
    const rule = count === undefined ? 'other' : english ? new Intl.PluralRules('en').select(count) : plurals.select(count);
    return entry[rule] ?? entry.other;
  };
  return {
    lang,
    t(key, params = {}) {
      const count = typeof params.count === 'number' ? params.count : undefined;
      const mine = own[key];
      const text = mine !== undefined ? pick(mine, count, false) : fallback[key] !== undefined ? pick(fallback[key]!, count, true) : undefined;
      return text === undefined ? key : fill(text, params);
    },
    n: (value) => numbers.format(value),
    date: (value) => dates.format(value),
    time: (value) => times.format(value),
    day: (value) => days.format(value),
  };
}

export interface RichPart {
  tag: '' | 'b' | 'code';
  text: string;
}

/** Splits a message into plain, <b> and <code> parts. Other tags stay plain text. */
export function splitRich(text: string): RichPart[] {
  const parts: RichPart[] = [];
  const re = /<(b|code)>(.*?)<\/\1>/gs;
  let at = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > at) parts.push({ tag: '', text: text.slice(at, m.index) });
    parts.push({ tag: m[1] as 'b' | 'code', text: m[2]! });
    at = m.index + m[0].length;
  }
  if (at < text.length) parts.push({ tag: '', text: text.slice(at) });
  return parts;
}
