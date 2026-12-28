// Quotation marks in pairs (§9). Marks are matched as brackets, so a quotation inside another one is
// known to be inside: the same marks must not nest (`«Він сказав „йди“»`, never `«Він сказав «йди»»`).
// Straight quotes have no direction: the text around them decides. A text whose marks do not pair up
// is left alone. Single quotes are not handled: they look like apostrophes.
import { blankMarkup, protectedSpans } from './replace.ts';

export const QUOTES = '"“”„‟«»‹›';
const OPEN = '„‟«‹';
const CLOSE = '»›';

export interface QuotePair {
  open: number;
  close: number;
  /** 0 for a quotation, 1 for one inside it, and so on. */
  depth: number;
}

// Some game texts write a line break with two backslashes; the first one is no visible text either.
const BLANK = '\\s\\u0001\\\\';
const isBlank = (c: string | undefined) => c === undefined || new RegExp(`[${BLANK}]`, 'u').test(c);
const isEdge = (c: string | undefined) => isBlank(c) || /[([{\-–—/]/u.test(c!);

/** The pairs of quotation marks in a text (markup is skipped), or undefined when they do not match up. */
export function quotePairs(text: string): QuotePair[] | undefined {
  const plain = blankMarkup(text);
  const stack: number[] = [];
  const out: QuotePair[] = [];
  for (let i = 0; i < plain.length; i++) {
    const c = plain[i]!;
    if (!QUOTES.includes(c)) continue;
    const top = stack.at(-1);
    const prev = plain[i - 1];
    // After a space or another opening mark a quotation starts, unless nothing follows.
    const starts = (isEdge(prev) || top === i - 1) && !isBlank(plain[i + 1]);
    // Stray marks: an opening one with nothing after it, or one that could be either where neither a
    // quotation starts nor one is open.
    if (OPEN.includes(c) ? isBlank(plain[i + 1]) : top === undefined && !starts) return undefined;
    const opens = OPEN.includes(c) || (!CLOSE.includes(c) && (top === undefined || (c === '“' ? plain[top] !== '„' : starts)));
    if (opens) stack.push(i);
    else if (top === undefined || top === i - 1) return undefined; // nothing to close, or nothing quoted
    else {
      stack.pop();
      out.push({ open: top, close: i, depth: stack.length });
    }
  }
  return stack.length > 0 ? undefined : out.sort((a, b) => a.open - b.open);
}

/** The marks for a quotation inside another one: the last two of a four-character style, else the usual partner. */
export function innerQuotes(style: string): string | undefined {
  const c = [...style];
  if (c.length === 4) return QUOTES.includes(c[2]!) ? c[2]! + c[3]! : undefined;
  return c[0] === '«' ? '„“' : c[0] === '„' ? '«»' : undefined;
}

/** The marks this style wants at a depth: outer, inner, outer again. */
export const quotesAt = (style: string, depth: number): string | undefined => (depth % 2 === 0 ? [...style].slice(0, 2).join('') : innerQuotes(style));

/** The text with every pair in the marks of the style, or undefined when the marks do not pair up. */
export function styleQuotes(text: string, style: string): string | undefined {
  const pairs = quotePairs(text);
  if (!pairs) return undefined;
  const out = text.split('');
  for (const p of pairs) {
    const want = quotesAt(style, p.depth);
    if (!want) return undefined;
    out[p.open] = want[0]!;
    out[p.close] = want[1]!;
  }
  return out.join('');
}

/** Lines and `||` parts: pieces of text a quotation can start or end with. */
function pieces(text: string): [number, number][] {
  const blank = blankMarkup(text);
  const out: [number, number][] = [];
  let at = 0;
  for (const [s, e] of protectedSpans(text)) {
    const code = text.slice(s, e);
    if (code !== '\\n' && code !== '||') continue;
    out.push([at, s]);
    at = e;
  }
  out.push([at, text.length]);
  // Empty lines are not counted: only pieces with text.
  return out.filter(([s, e]) => [...blank.slice(s, e)].some((c) => !isBlank(c)));
}

/** First and last place of the visible text of a piece, without markup and spaces around it. */
function core(plain: string, [s, e]: [number, number]): [number, number] {
  let a = s;
  let b = e;
  while (a < b && isBlank(plain[a])) a++;
  while (b > a && isBlank(plain[b - 1])) b--;
  return [a, b];
}

/**
 * Puts back quotation marks the translation lost, where their place is certain: a quotation that
 * fills whole lines of the original, in a translation with the same lines. Marks in the middle of a
 * line are not guessed. Undefined when any mark has no certain place.
 */
export function restoreQuotes(source: string, target: string, style: string): string | undefined {
  const pairs = quotePairs(source);
  const have = quotePairs(target);
  if (!pairs || pairs.length === 0 || !have) return undefined;
  const from = pieces(source);
  const to = pieces(target);
  if (from.length !== to.length) return undefined;
  const plain = blankMarkup(source);
  const plainTarget = blankMarkup(target);
  const outer = pairs.filter((p) => p.depth === 0);
  const inserts: { at: number; mark: string }[] = [];
  let restored = 0;
  for (const p of outer) {
    const i = from.findIndex((x) => core(plain, x)[0] === p.open);
    const j = from.findIndex(([s, e]) => p.close >= s && p.close < e && new RegExp(`^[.,;:!?…${BLANK}]*$`, 'u').test(plain.slice(p.close + 1, e)));
    if (i < 0 || j < 0) continue;
    const [a] = core(plainTarget, to[i]!);
    const [lineStart, end] = core(plainTarget, to[j]!);
    // The full stop after the closing mark stays after it.
    const tail = /^[.,;:!?…]*/u.exec(plain.slice(p.close + 1))![0];
    const b = tail !== '' && plainTarget.slice(lineStart, end).endsWith(tail) ? end - tail.length : end;
    if (b <= a) return undefined;
    // Already quoted there: nothing was lost.
    if (have.some((h) => h.depth === 0 && h.open === a && h.close >= b - 1)) continue;
    inserts.push({ at: a, mark: '«' }, { at: b, mark: '»' });
    restored++;
  }
  if (restored === 0 || have.length + restored < pairs.length) return undefined;
  let out = target;
  for (const x of [...inserts].sort((a, b) => b.at - a.at)) out = out.slice(0, x.at) + x.mark + out.slice(x.at);
  return styleQuotes(out, style);
}
