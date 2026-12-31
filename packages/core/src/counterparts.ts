// Which word of the original, or of a reference, a word of the translation stands for. There is no
// dictionary: a word that is in the same rows again and again, and rarely elsewhere, is the one
// ("кардинал" and "cardinal"). A word seen in a few rows has no such record, so words that sound
// alike count too (names: "Салоніки", "Салоники", "Thessalonica"). A guess for the eye only; when
// nothing is likely, nothing is marked.
import { wordsIn } from './discover.ts';
import type { TextRange } from './excerpt.ts';
import type { Project } from './project.ts';
import type { Unit } from './model.ts';

export interface CounterpartPlaces {
  source: TextRange[];
  /** By reference id; only references where a word was found. */
  refs: Record<string, TextRange[]>;
}

const lower = (text: string) => text.toLocaleLowerCase().replace(/[’ʼ]/g, "'");

/** The part of a word its other forms share: "cardinals" and "cardinal", "кардиналам" and "кардинал". */
export function wordStem(word: string): string {
  let w = lower(word).replace(/'s$/, '');
  if (/^[\p{Script=Latin}'-]+$/u.test(w)) {
    if (w.length > 3) w = w.replace(/(?<=[sxz]|ch|sh)es$|(?<!s)s$/, '');
    return w.slice(0, 7);
  }
  const n = [...w].length;
  return n <= 3 ? w : [...w].slice(0, Math.min(6, Math.max(3, n - 2))).join('');
}

const LATIN: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', ґ: 'g', д: 'd', е: 'e', є: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', і: 'i', ї: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p',
  р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sh', ь: '', ъ: '', ы: 'i', э: 'e', ю: 'u', я: 'a',
};
/** How a word sounds, roughly, in letters shared by the languages. */
const sound = (word: string) =>
  [...lower(word).normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC')]
    .map((c) => LATIN[c] ?? c)
    .join('')
    .replace(/[^a-z]/g, '')
    .replace(/th/g, 't').replace(/ph/g, 'f').replace(/kh/g, 'h').replace(/ck|q|c(?!h)/g, 'k').replace(/y|j/g, 'i').replace(/w/g, 'v').replace(/(.)\1/g, '$1');

/** Less than this is chance. */
const ALIKE = 0.65;

/** 1 for words that sound the same, less with other endings, 0 when they are not alike. */
export function soundsLike(a: string, b: string): number {
  const x = sound(a);
  const y = sound(b);
  // Short words are alike by chance ("вождь" and "would"), and so far apart in length they cannot be.
  const most = Math.max(x.length, y.length);
  if (Math.min(x.length, y.length) < Math.max(4, most * ALIKE)) return 0;
  let row = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const next = [i];
    for (let j = 1; j <= y.length; j++) next.push(Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (x[i - 1] === y[j - 1] ? 0 : 1)));
    row = next;
  }
  const alike = 1 - row[y.length]! / most;
  return alike >= ALIKE ? alike : 0;
}

type Text = (u: Unit) => string;
type Frequency = Map<string, number>;
/** Under this name, which no word has: how many rows were counted. */
const ROWS = '';

/** In how many rows each word is. The originals and references do not change while a project is open. */
const frequencies = new WeakMap<object, Map<string, Frequency>>();
function frequencyOf(project: Pick<Project, 'files'>, id: string, text: Text): Frequency {
  let all = frequencies.get(project.files);
  if (!all) frequencies.set(project.files, (all = new Map()));
  let out = all.get(id);
  if (!out) {
    all.set(id, (out = new Map()));
    // One word is met many thousand times: its stem is worked out once.
    const stems = new Map<string, string>();
    for (const f of project.files) {
      for (const u of f.units) {
        if (u.target === '') continue;
        out.set(ROWS, (out.get(ROWS) ?? 0) + 1);
        const seen = new Set<string>();
        for (const w of wordsIn(text(u))) {
          let s = stems.get(w.text);
          if (s === undefined) stems.set(w.text, (s = wordStem(w.text)));
          seen.add(s);
        }
        for (const s of seen) out.set(s, (out.get(s) ?? 0) + 1);
      }
    }
  }
  return out;
}

/** Less than this is not worth showing. */
const LIKELY = 0.45;

/**
 * Prepares for translation words that mean one thing (the forms of a word). The function it returns
 * finds their counterparts in a row; `at` is how far into the translation the word is, 0 to 1.
 */
export function counterpartsOf(project: Pick<Project, 'files'>, words: readonly string[]): (unit: Unit, at?: number) => CounterpartPlaces {
  const wanted = new Set(words.map((w) => lower(w.trim())).filter((w) => w !== ''));
  const single = [...wanted].filter((w) => !/\s/.test(w));
  const several = [...wanted].filter((w) => /\s/.test(w));
  const rows: Unit[] = [];
  if (wanted.size > 0) {
    for (const f of project.files) {
      for (const u of f.units) {
        if (u.target === '') continue;
        const text = lower(u.target);
        if (several.some((w) => text.includes(w)) || (single.some((w) => text.includes(w)) && wordsIn(u.target).some((w) => wanted.has(lower(w.text))))) rows.push(u);
      }
    }
  }
  const together = new Map<string, Frequency>();
  const sounds = new Map<string, number>();
  const alike = (word: string) => {
    let s = sounds.get(word);
    if (s === undefined) sounds.set(word, (s = Math.max(0, ...[...wanted].flatMap((w) => w.split(/\s+/)).map((w) => soundsLike(w, word)))));
    return s;
  };

  const find = (id: string, text: Text, unit: Unit, at: number | undefined): TextRange[] => {
    const everywhere = frequencyOf(project, id, text);
    let here = together.get(id);
    if (!here) {
      together.set(id, (here = new Map()));
      for (const u of rows) for (const s of new Set(wordsIn(text(u)).map((w) => wordStem(w.text)))) here.set(s, (here.get(s) ?? 0) + 1);
    }
    const value = text(unit);
    const list = wordsIn(value).filter((w) => /\p{L}/u.test(w.text));
    let best: { stem: string; score: number } | undefined;
    for (const w of list) {
      const stem = wordStem(w.text);
      const both = here.get(stem) ?? 0;
      const all = everywhere.get(stem) ?? both;
      const dice = (2 * both) / (all + rows.length);
      // One form of a word ("імперія") is only in some of the rows with "empire", but nearly all of
      // its rows have that word, far more than rows usually do.
      const share = Math.max(0, both / Math.max(1, rows.length) - all / Math.max(1, everywhere.get(ROWS) ?? 1));
      // Seen together once or twice may be chance: such a record counts for less.
      const record = ((dice + Math.max(dice, share)) / 2) * (both / (both + 1.5));
      const sound = alike(w.text);
      const near = at === undefined ? 0 : 1 - Math.abs(at - w.start / Math.max(1, value.length));
      const likely = record + sound * 0.8;
      const score = list.length === 1 ? 1 : likely;
      if (score < LIKELY) continue;
      const total = score + near * 0.1;
      if (!best || total > best.score) best = { stem, score: total };
    }
    return best ? list.filter((w) => wordStem(w.text) === best.stem).map(({ start, end }) => ({ start, end })) : [];
  };

  return (unit, at) => {
    const refs: Record<string, TextRange[]> = {};
    for (const id of Object.keys(unit.refs)) {
      const found = find(`ref:${id}`, (u) => u.refs[id] ?? '', unit, at);
      if (found.length > 0) refs[id] = found;
    }
    return { source: find('source', (u) => u.source, unit, at), refs };
  };
}
