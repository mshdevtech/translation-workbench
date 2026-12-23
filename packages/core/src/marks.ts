// Where a QA finding sits in the text (M9): the ranges the UI marks in the original and in the
// translation. For markup the two texts are lined up in order, so of three `[[/col]]` the one that
// is really missing is marked, and a code that only moved is marked on both sides.
// Findings without a place (length, same as the original, glossary) give no marks.
import { DASH_BETWEEN_SPACES, type QaIssue, type Severity } from './qa.ts';
import type { Unit } from './model.ts';
import { QUOTES } from './quotes.ts';
import { blankMarkup, protectedSpans } from './replace.ts';
import { brokenTags, isSeparator, isTag, isValue, type Span, unsigned } from './tags.ts';

export interface Mark {
  start: number;
  end: number;
  severity: Severity;
  /** Which finding this is: its place in the list given to `issueMarks`. */
  issue: number;
}

export interface UnitMarks {
  source: Mark[];
  target: Mark[];
}

const BREAK = '\\n';
const isBreak = (code: string) => code === BREAK;

/** Items of `a` and `b` left over after lining them up in order (longest common subsequence). */
function leftover(a: readonly string[], b: readonly string[]): { a: number[]; b: number[] } {
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) lcs[i]![j] = a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
  }
  const out = { a: [] as number[], b: [] as number[] };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      i++;
      j++;
    } else if (j === b.length || (i < a.length && lcs[i + 1]![j]! >= lcs[i]![j + 1]!)) out.a.push(i++);
    else out.b.push(j++);
  }
  return out;
}

/** Codes of the two texts that have no partner on the other side, among those `pick` takes. */
function markupMarks(source: string, target: string, pick: (code: string) => boolean, same: (code: string) => string = (x) => x): { source: Span[]; target: Span[] } {
  const spans = (text: string) => protectedSpans(text).filter(([s, e]) => pick(text.slice(s, e)));
  const s = spans(source);
  const t = spans(target);
  const left = leftover(
    s.map(([a, b]) => same(source.slice(a, b))),
    t.map(([a, b]) => same(target.slice(a, b))),
  );
  return { source: left.a.map((i) => s[i]!), target: left.b.map((i) => t[i]!) };
}

/**
 * Line breaks, lined up among all codes. Only their number counts, so a break that moved is not
 * marked: the side with more breaks keeps as many marks as it has too many.
 */
function breakMarks(source: string, target: string): { source: Span[]; target: Span[] } {
  const all = markupMarks(source, target, () => true);
  const only = (text: string, xs: Span[]) => xs.filter(([a, b]) => isBreak(text.slice(a, b)));
  const out = { source: only(source, all.source), target: only(target, all.target) };
  const extra = out.source.length - out.target.length;
  return { source: extra > 0 ? out.source.slice(-extra) : [], target: extra < 0 ? out.target.slice(extra) : [] };
}

const matches = (text: string, re: RegExp): Span[] => [...text.matchAll(re)].map((m) => [m.index, m.index + m[0].length]);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const L = '[\\p{L}\\p{M}\\p{N}_]';

/** The characters listed in a finding ("“ ”"), anywhere in the text. */
const charsOf = (list: unknown) => new Set(String(list ?? '').split(' ').filter(Boolean));

/** The places of these findings (of this row, as `checkUnit` returned them). */
export function issueMarks(unit: Pick<Unit, 'source' | 'target'>, issues: readonly QaIssue[]): UnitMarks {
  const out: UnitMarks = { source: [], target: [] };
  if (issues.length === 0 || unit.target === '') return out;
  const { source, target } = unit;
  const plain = blankMarkup(target);
  const has = (id: string) => issues.some((i) => i.rule === id);
  for (const [issue, { rule, severity, params }] of issues.entries()) {
    const add = (side: 'source' | 'target', spans: readonly Span[]) => out[side].push(...spans.map(([start, end]) => ({ start, end, severity, issue })));
    const both = (m: { source: Span[]; target: Span[] }) => {
      add('source', m.source);
      add('target', m.target);
    };
    const inTarget = (re: RegExp, keep: (s: string) => boolean = () => true) => add('target', matches(plain, re).filter(([s, e]) => keep(plain.slice(s, e))));
    switch (rule) {
      case 'tag-broken':
        // In the original: the tags the translation lost.
        add('source', markupMarks(source, target, isTag).source);
        add('target', brokenTags(source, target));
        break;
      case 'placeholder-count':
        both(markupMarks(source, target, (x) => isValue(x) || isSeparator(x), unsigned));
        break;
      case 'placeholder-order':
        both(markupMarks(source, target, isValue, unsigned));
        break;
      case 'markup-count':
        // As in the rule: what another finding of the row already covers is left out.
        both(markupMarks(source, target, (x) => (isTag(x) && !has('tag-broken')) || (isValue(x) && !has('placeholder-count'))));
        break;
      case 'markup-order':
        both(markupMarks(source, target, isTag));
        break;
      case 'line-breaks':
        both(breakMarks(source, target));
        break;
      case 'script-text':
        if (source.startsWith(String(params.text))) add('source', [[0, String(params.text).length]]);
        break;
      case 'forbidden':
      case 'uk.mixed-script':
        if (params.word) inTarget(new RegExp(`(?<!${L})${escape(String(params.word))}(?!${L})`, 'giu'));
        break;
      case 'uk.russian-letters': {
        const found = charsOf(params.letters);
        inTarget(/\p{L}/gu, (c) => found.has(c));
        break;
      }
      case 'quotes-missing':
        add('source', matches(blankMarkup(source), new RegExp(`[${QUOTES}]`, 'gu')));
        break;
      case 'quotes': {
        const found = charsOf(params.found);
        inTarget(/[^\s\u0001]/gu, (c) => found.has(c));
        break;
      }
      case 'apostrophe': {
        const found = charsOf(params.found);
        inTarget(/(?<=\p{L})[^\p{L}\s\u0001](?=\p{L})/gu, (c) => found.has(c));
        break;
      }
      case 'dash': {
        const found = charsOf(params.found);
        inTarget(DASH_BETWEEN_SPACES, (c) => found.has(c));
        break;
      }
      case 'ellipsis':
        inTarget(params.expected === '…' ? /\.\.\./g : /…/g);
        break;
      case 'space-leading':
        inTarget(/^\s+/gu);
        break;
      case 'space-trailing':
        inTarget(/\s+$/gu);
        break;
      case 'space-double':
        inTarget(/(?<=\S) {2,}(?=\S)/g);
        break;
    }
  }
  const order = (a: Mark, b: Mark) => a.start - b.start || a.end - b.end;
  out.source.sort(order);
  out.target.sort(order);
  return out;
}
