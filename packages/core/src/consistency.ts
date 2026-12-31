// Consistency of the whole translation (§9 "Consistency"): the same original translated differently,
// other numbers than the original has, sentences that differ only in a number but are translated
// differently, and a term translated in another way inside a sentence than it usually is.
//
// Everything here is advice for a person to look at: no dictionary, no language rules, no network.
// Words are compared by their beginnings, as in terms.ts. The references tell a mistake from a
// difference made on purpose: when a reference differs between the rows too, the original probably
// means two things there; when a reference of a sentence does not use the term either, the sentence
// is translated freely.
//
// "It should be so" is stored on the row as the flag `consistent-ok:<kind>:<hash>`. The hash covers
// the original, the translation and what was found, so a change of any of them asks again.
import { skipReason } from './autoprepare.ts';
import type { Glossary } from './glossary.ts';
import { sourceHash } from './hash.ts';
import type { Unit } from './model.ts';
import type { Project } from './project.ts';
import { blankMarkup } from './replace.ts';
import { sourceIndex } from './similar.ts';

export type RowFindingKind = 'numbers' | 'pattern' | 'term';
/** word: one word differs; text: more; look: only case and punctuation; reference: a reference differs too. */
export type SameKind = 'word' | 'text' | 'look' | 'reference';

export interface Variant {
  target: string;
  units: Unit[];
}

/** One original with several translations, the most frequent first. */
export interface SameFinding {
  source: string;
  kind: SameKind;
  variants: Variant[];
}

export interface RowFinding {
  kind: RowFindingKind;
  unit: Unit;
  /** numbers: those only in the original and only in the translation. */
  missing?: string[];
  extra?: string[];
  /** pattern: the usual translation of such a sentence; term: the usual translation of the term. */
  usual?: string;
  term?: string;
  /** term: in how many different sentences it is translated as usual, and in how many it occurs. */
  followed?: number;
  total?: number;
}

interface TermUse {
  term: string;
  /** Rows whose whole original is the term. */
  own: Unit[];
  /** Rows with the term inside a longer original. */
  uses: Unit[];
  /** Both. */
  rows: Unit[];
}

/** What can be compared. It depends only on the originals, so one index serves while a project is open. */
export interface ConsistencyIndex {
  same: (readonly Unit[])[];
  numbers: Unit[];
  patterns: Unit[][];
  terms: TermUse[];
  /** Every row above, once. */
  rows: Unit[];
}

export interface Consistency {
  same: SameFinding[];
  numbers: RowFinding[];
  pattern: RowFinding[];
  term: RowFinding[];
  /** Rows with a difference the user said is right. */
  accepted: Unit[];
}

// ---------------------------------------------------------------- text helpers

const WORD = /[\p{L}\p{M}]+(?:['’ʼ-][\p{L}\p{M}]+)*/gu;
const wordsOf = (text: string): string[] => (blankMarkup(text).match(WORD) ?? []).map((w) => w.toLocaleLowerCase().replace(/[’ʼ]/g, "'"));
const tidy = (text: string) => text.replace(/\s+/gu, ' ').trim();
const lettersOnly = (text: string) => text.toLocaleLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');

const GROUPED = /(?<![\d.,])\d{1,3}(?:[\s.,]\d{3})+(?!\d)/gu;
const NUMBER = /\d+(?:[.,]\d+)?/g;
/** Digits grouped by thousands written together: "1,000", "1 000" and "1.000" are one number. */
const ungroup = (text: string) => text.replace(GROUPED, (x) => x.replace(/\D/g, ''));
export const numbersIn = (text: string): string[] => (ungroup(blankMarkup(text)).match(NUMBER) ?? []).map((x) => x.replace(',', '.'));

function without(a: readonly string[], b: readonly string[]): string[] {
  const rest = [...b];
  return a.filter((x) => {
    const i = rest.indexOf(x);
    if (i >= 0) rest.splice(i, 1);
    return i < 0;
  });
}

const sourcePattern = (text: string) => tidy(ungroup(text).replace(NUMBER, '#'));
/** A translation without its numbers and word endings: "5 cardinals" and "2 cardinal" are alike. */
const targetPattern = (text: string) =>
  (ungroup(blankMarkup(text)).match(/\d+(?:[.,]\d+)?|\p{L}[\p{L}\p{M}'’ʼ-]*/gu) ?? [])
    .map((w) => (/^\d|^[IVXLCDM]+$/.test(w) ? '#' : [...w.toLocaleLowerCase()].slice(0, [...w].length > 4 ? 4 : 2).join('')))
    .join(' ');

/** The beginning of a word that its other forms share. */
const beginning = (w: string) => [...w].slice(0, Math.min(5, Math.max(3, [...w].length - 2))).join('');
const stemsOf = (text: string) => wordsOf(text).filter((w) => [...w].length >= 3).map(beginning);
const hasStems = (words: readonly string[], stems: readonly string[]) => stems.length > 0 && stems.every((s) => words.some((w) => w.startsWith(s)));

// ---------------------------------------------------------------- "it should be so"

const OK = 'consistent-ok:';
type OkKind = 'same' | RowFindingKind;

const okFlag = (unit: Pick<Unit, 'source' | 'target'>, kind: OkKind, detail = '') => `${OK}${kind}:${sourceHash(JSON.stringify([unit.source, unit.target, detail]))}`;
const detailOf = (f: Pick<RowFinding, 'kind' | 'term' | 'usual'>) => (f.kind === 'term' ? `${f.term}=${f.usual}` : '');
const isOk = (unit: Unit, kind: OkKind, detail?: string) => unit.flags.length > 0 && unit.flags.includes(okFlag(unit, kind, detail));

/** The row with this difference accepted. Of a kind that is found once per row, an older flag is replaced. */
export function acceptDifference(unit: Unit, finding: 'same' | Pick<RowFinding, 'kind' | 'term' | 'usual'>): Unit {
  const kind = finding === 'same' ? 'same' : finding.kind;
  const flag = okFlag(unit, kind, finding === 'same' ? '' : detailOf(finding));
  if (unit.flags.includes(flag)) return unit;
  return { ...unit, flags: [...unit.flags.filter((f) => kind === 'term' || !f.startsWith(`${OK}${kind}:`)), flag] };
}

export const hasAcceptedDifference = (unit: Pick<Unit, 'flags'>) => unit.flags.some((f) => f.startsWith(OK));

/** Makes the row's accepted differences count again. */
export function unacceptDifferences(unit: Unit): Unit {
  return hasAcceptedDifference(unit) ? { ...unit, flags: unit.flags.filter((f) => !f.startsWith(OK)) } : unit;
}

// ---------------------------------------------------------------- the index

/** Longest term looked for, in words. */
const TERM_WORDS = 3;
const TERM = /^\p{Lu}[\p{L}\p{M}'’ʼ -]*$/u;
const isUpper = (w: string) => /^\p{Lu}/u.test(w);

/** Terms of the text: whole names in capitals. Part of a longer name is not the term itself. */
function termsIn(text: string, terms: ReadonlyMap<string, unknown>): Set<string> {
  const scan = blankMarkup(text);
  const tokens = [...scan.matchAll(WORD)].map((m) => ({ text: m[0].replace(/['’ʼ]s$/u, ''), start: m.index, end: m.index + m[0].length }));
  const gap = (i: number) => (i <= 0 || i >= tokens.length ? '' : scan.slice(tokens[i - 1]!.end, tokens[i]!.start));
  /** The first word of a sentence is in capitals whatever it is. */
  const opens = (i: number) => i === 0 || !/^[\s,;)(-]+$/u.test(gap(i));
  const joined = (i: number) => /^\s$/u.test(gap(i));
  const out = new Set<string>();
  for (let i = 0; i < tokens.length; i++) {
    if (!isUpper(tokens[i]!.text)) continue;
    if (joined(i) && isUpper(tokens[i - 1]!.text) && !opens(i - 1)) continue;
    for (let n = Math.min(TERM_WORDS, tokens.length - i); n >= 1; n--) {
      if (n === 1 && opens(i)) break;
      let phrase = tokens[i]!.text;
      let whole = true;
      for (let j = i + 1; j < i + n && whole; j++) {
        whole = joined(j);
        phrase += ` ${tokens[j]!.text}`;
      }
      if (!whole || !terms.has(phrase)) continue;
      const after = i + n;
      if (!(joined(after) && isUpper(tokens[after]!.text))) out.add(phrase);
      break;
    }
  }
  return out;
}

export function consistencyIndex(project: Pick<Project, 'files'>): ConsistencyIndex {
  const bySource = sourceIndex(project);
  const index: ConsistencyIndex = { same: [], numbers: [], patterns: [], terms: [], rows: [] };
  const patterns = new Map<string, { units: Unit[]; sources: number }>();
  const own = new Map<string, Unit[]>();
  for (const [source, units] of bySource) {
    if (units.length > 1) index.same.push(units);
    if (numbersIn(source).length > 0) {
      index.numbers.push(...units);
      const key = sourcePattern(source);
      const p = patterns.get(key);
      if (p) (p.units.push(...units), p.sources++);
      else patterns.set(key, { units: [...units], sources: 1 });
    }
    const name = tidy(source);
    if (name.length >= 4 && name.length <= 50 && TERM.test(name) && name.split(' ').length <= TERM_WORDS) {
      const rows = own.get(name);
      if (rows) rows.push(...units);
      else own.set(name, [...units]);
    }
  }
  index.patterns = [...patterns.values()].filter((p) => p.sources > 1).map((p) => p.units);
  const uses = new Map<string, Unit[]>();
  for (const [source, units] of bySource) {
    if (own.has(tidy(source)) || !source.includes(' ')) continue;
    for (const term of termsIn(source, own)) {
      const rows = uses.get(term);
      if (rows) rows.push(...units);
      else uses.set(term, [...units]);
    }
  }
  for (const [term, rows] of uses) index.terms.push({ term, own: own.get(term)!, uses: rows, rows: [...own.get(term)!, ...rows] });
  index.rows = [...new Set([index.same, index.patterns, index.terms.map((t) => t.uses), [index.numbers]].flat(2))];
  return index;
}

// ---------------------------------------------------------------- the findings

/**
 * The result for a set of rows, worked out again only when a translation or a flag in it changed:
 * the view asks after every edit, and nearly every row is as it was.
 */
function remembering<K extends object, R>(rowsOf: (key: K) => readonly Unit[], compute: (key: K) => R): (key: K) => R {
  const seen = new WeakMap<K, { state: unknown[]; result: R }>();
  return (key) => {
    const rows = rowsOf(key);
    const last = seen.get(key);
    if (last && rows.every((u, i) => last.state[2 * i] === u.target && last.state[2 * i + 1] === u.flags)) return last.result;
    const result = compute(key);
    seen.set(key, { state: rows.flatMap((u) => [u.target, u.flags]), result });
    return result;
  };
}

const checked = (u: Unit) => u.target !== '' && skipReason(u) === undefined;
/** A copy of the original has its own QA rule; it says nothing about how the text is translated. */
const translated = (u: Unit) => checked(u) && tidy(u.target) !== tidy(u.source);

/** Rows by a key of their translation, the largest set first. */
function variantsOf(units: readonly Unit[], key: (target: string) => string): Variant[] {
  const by = new Map<string, Variant>();
  for (const u of units) {
    const k = key(u.target);
    const v = by.get(k);
    if (v) v.units.push(u);
    else by.set(k, { target: u.target, units: [u] });
  }
  return [...by.values()].sort((a, b) => b.units.length - a.units.length);
}

/** Some reference has another text for each translation, so the difference is in the original's meaning. */
function referenceDiffers(variants: readonly Variant[], key: (text: string) => string): boolean {
  const ids = new Set(variants.flatMap((v) => v.units.flatMap((u) => Object.keys(u.refs))));
  return [...ids].some((id) => {
    const seen = new Set<string>();
    return variants.every((v) => {
      const texts = new Set(v.units.map((u) => u.refs[id] ?? '').filter((x) => x !== '').map(key));
      if (texts.size === 0 || [...texts].some((x) => seen.has(x))) return false;
      for (const x of texts) seen.add(x);
      return true;
    });
  });
}

function oneWordApart(a: string, b: string): boolean {
  const x = wordsOf(a);
  const y = wordsOf(b);
  return x.length > 1 && x.length === y.length && x.filter((w, i) => w !== y[i]).length === 1;
}

/** The translations of rows with one original, or undefined when they agree. */
export function compareSame(units: readonly Unit[]): SameFinding | undefined {
  const variants = variantsOf(units.filter((u) => checked(u) && !isOk(u, 'same')), tidy);
  if (variants.length < 2) return undefined;
  const [first, ...rest] = variants;
  const kind: SameKind = rest.every((v) => lettersOnly(v.target) === lettersOnly(first!.target))
    ? 'look'
    : referenceDiffers(variants, tidy)
      ? 'reference'
      : rest.every((v) => oneWordApart(first!.target, v.target))
        ? 'word'
        : 'text';
  return { source: units[0]!.source, kind, variants };
}

/** Numbers on both sides that the other side does not have. A number written in words is not one. */
export function compareNumbers(unit: Unit): RowFinding | undefined {
  const source = numbersIn(unit.source);
  const target = numbersIn(unit.target);
  const missing = without(source, target);
  const extra = without(target, source);
  return missing.length > 0 && extra.length > 0 ? { kind: 'numbers', unit, missing, extra } : undefined;
}

const SHARE_USUAL = 0.6;
const SHARE_ALSO = 0.25;
/** A term is judged when at least this many sentences follow its usual translation. */
const MIN_FOLLOWED = 3;
/** Without a reference to compare with, only short texts: long ones are often translated freely. */
const SHORT = 12;

function checkTerm({ term, own, uses }: TermUse): RowFinding[] {
  const rows = own.filter(translated);
  const variants = variantsOf(rows, tidy);
  const top = variants[0];
  // Abbreviations ("W. Roman Empire") and descriptions are not how the term is written in a sentence.
  if (!top || top.units.length / rows.length < SHARE_USUAL || top.target.includes('.') || wordsOf(top.target).length > 4) return [];
  const also = variants.filter((v) => v.units.length / rows.length >= SHARE_ALSO).map((v) => stemsOf(v.target));
  const live = uses.filter(translated);
  const off: Unit[] = [];
  const good = new Set<string>();
  const all = new Set<string>();
  for (const u of live) {
    const words = wordsOf(u.target);
    all.add(u.source);
    if (also.some((s) => hasStems(words, s))) good.add(u.source);
    else off.push(u);
  }
  if (off.length === 0 || good.size < MIN_FOLLOWED || good.size / all.size < SHARE_USUAL) return [];
  const refStems = new Map<string, string[]>();
  for (const id of new Set(top.units.flatMap((u) => Object.keys(u.refs)))) {
    const ref = variantsOf(top.units.map((u) => ({ ...u, target: u.refs[id] ?? '' })).filter((u) => u.target !== ''), tidy)[0];
    if (ref) refStems.set(id, stemsOf(ref.target));
  }
  const usual = tidy(top.target);
  return off
    .filter((u) => {
      const refs = [...refStems].filter(([id]) => (u.refs[id] ?? '') !== '');
      return refs.length > 0 ? refs.some(([id, stems]) => hasStems(wordsOf(u.refs[id]!), stems)) : wordsOf(u.source).length <= SHORT;
    })
    .map((unit): RowFinding => ({ kind: 'term', unit, term, usual, followed: good.size, total: all.size }));
}

function checkPattern(units: readonly Unit[]): RowFinding[] {
  const variants = variantsOf(units.filter(translated), targetPattern);
  if (variants.length < 2 || new Set(variants.flatMap((v) => v.units.map((u) => u.source))).size < 2 || referenceDiffers(variants, targetPattern)) return [];
  const usual = variants[0]!.target;
  return variants.slice(1).flatMap((v) => v.units.map((unit): RowFinding => ({ kind: 'pattern', unit, usual })));
}

const open = (f: RowFinding) => !isOk(f.unit, f.kind, detailOf(f));
const sameOf = remembering((units: readonly Unit[]) => units, compareSame);
const numbersOf = remembering(
  (unit: Unit) => [unit],
  (unit) => (checked(unit) ? [compareNumbers(unit)].filter((f) => f !== undefined).filter(open) : []),
);
const patternOf = remembering(
  (units: Unit[]) => units,
  (units) => checkPattern(units).filter(open),
);
const termOf = remembering(
  (t: TermUse) => t.rows,
  (t) => checkTerm(t).filter(open),
);

const ORDER: Record<SameKind, number> = { word: 0, text: 1, look: 2, reference: 3 };
const byLength = (a: RowFinding, b: RowFinding) => a.unit.source.length - b.unit.source.length;
export function checkConsistency(index: ConsistencyIndex, glossary?: Pick<Glossary, 'entries'>): Consistency {
  // The glossary rule already checks its own terms; those of a reference are other words.
  const known = new Set((glossary?.entries ?? []).filter((e) => !e.lang).map((e) => e.source.toLocaleLowerCase()));
  return {
    same: index.same.flatMap((units) => sameOf(units) ?? []).sort((a, b) => ORDER[a.kind] - ORDER[b.kind]),
    // Short texts first: there a wrong number is a mistake more often than another way to say it.
    numbers: index.numbers.flatMap(numbersOf).sort(byLength),
    pattern: index.patterns.flatMap(patternOf),
    term: index.terms.filter((t) => !known.has(t.term.toLocaleLowerCase())).flatMap(termOf).sort(byLength),
    accepted: index.rows.filter(hasAcceptedDifference),
  };
}
