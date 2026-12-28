// Safe fixes for QA findings (M7 item 7). A fix is offered only for rules whose correction is
// deterministic and cannot change meaning: spaces, the pack's typography (ellipsis, dash,
// apostrophe), a forbidden word written exactly in its listed form, and Latin look-alike letters
// inside a Cyrillic word. Markup is never touched. Every fix is checked before it is offered:
// the markup stays the same, the rule passes afterwards, and no other rule starts failing.
// Quotation marks are fixed only when they pair up, and put back only where a quotation fills whole
// lines. Rules without a safe fix (markup, glossary, length, Russian letters…) offer nothing.
import { markupOf } from './mask.ts';
import type { Unit } from './model.ts';
import { checkUnit, type QaContext, type QaIssue } from './qa.ts';
import { restoreQuotes, styleQuotes } from './quotes.ts';
import { blankMarkup } from './replace.ts';

type Fixer = (u: Unit, ctx: QaContext) => string | undefined;

/** Replaces matches found in the text with markup blanked out, so markup is never changed. */
function outsideMarkup(text: string, re: RegExp, to: (m: string) => string): string {
  const plain = blankMarkup(text);
  let out = '';
  let at = 0;
  for (const m of plain.matchAll(new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`))) {
    out += text.slice(at, m.index) + to(text.slice(m.index, m.index + m[0].length));
    at = m.index + m[0].length;
  }
  return out + text.slice(at);
}

const doubleRuns = (s: string) => (s.trim().match(/ {2,}/g) ?? []).length;
const normalize = (s: string) => s.trim().replace(/\s+/gu, ' ').toLocaleLowerCase();
/** A replacement that names one option, not "a / b" or "a, b or c". */
const singleOption = (use: string) => use.trim() !== '' && use !== '—' && !/[/,;|]|\s(або|or|чи)\s/iu.test(use);

function keepCase(found: string, use: string): string {
  if (found === found.toLocaleUpperCase() && found !== found.toLocaleLowerCase() && [...found].length > 1) return use.toLocaleUpperCase();
  const first = found[0]!;
  return first !== first.toLocaleLowerCase() ? use[0]!.toLocaleUpperCase() + use.slice(1) : use;
}

/** Latin letters that look like Cyrillic ones. */
const TWINS: Record<string, string> = {
  a: 'а', c: 'с', e: 'е', i: 'і', o: 'о', p: 'р', x: 'х', y: 'у', A: 'А', B: 'В', C: 'С', E: 'Е', H: 'Н', I: 'І', K: 'К', M: 'М', O: 'О', P: 'Р', T: 'Т', X: 'Х',
};

const FIXERS: Record<string, Fixer> = {
  'space-leading': (u) => u.target.replace(/^\s+/u, ''),
  'space-trailing': (u) => u.target.replace(/\s+$/u, ''),
  'space-double': (u) => (doubleRuns(u.source) === 0 ? outsideMarkup(u.target, /(?<=\S) {2,}(?=\S)/u, () => ' ') : undefined),
  ellipsis(u, ctx) {
    const want = ctx.settings.ellipsis;
    if (want === '…') return outsideMarkup(u.target, /\.\.\./u, () => '…');
    if (want === '...') return outsideMarkup(u.target, /…/u, () => '...');
    return undefined;
  },
  dash(u, ctx) {
    const want = ctx.settings.dash;
    if (!want) return undefined;
    return outsideMarkup(u.target, /(?<=^|\s)[-–—―](?=\s|$)/u, (m) => (m === want ? m : want));
  },
  apostrophe(u, ctx) {
    const want = ctx.settings.apostrophe;
    if (!want) return undefined;
    return outsideMarkup(u.target, /(?<=\p{L})['’ʼ‘`´′](?=\p{L})/u, (m) => (m === want ? m : want));
  },
  quotes: (u, ctx) => (ctx.settings.quotes ? styleQuotes(u.target, ctx.settings.quotes) : undefined),
  'quotes-missing': (u, ctx) => (ctx.settings.quotes ? restoreQuotes(u.source, u.target, ctx.settings.quotes) : undefined),
  forbidden(u, ctx) {
    let text = u.target;
    for (const h of [...ctx.forbiddenMatcher.find(u.target)].sort((a, b) => b.start - a.start)) {
      const f = ctx.forbidden[h.term]!;
      const found = u.target.slice(h.start, h.end);
      if (normalize(found) !== normalize(f.word) || !singleOption(f.use)) continue;
      text = text.slice(0, h.start) + keepCase(found, f.use) + text.slice(h.end);
    }
    return text;
  },
  'uk.mixed-script'(u) {
    return outsideMarkup(u.target, /[\p{L}\p{M}'’ʼ]+/u, (word) => {
      if (!/\p{Script=Cyrillic}/u.test(word) || !/\p{Script=Latin}/u.test(word)) return word;
      const latin = [...word].filter((c) => /\p{Script=Latin}/u.test(c));
      if (!latin.every((c) => TWINS[c])) return word;
      return [...word].map((c) => TWINS[c] ?? c).join('');
    });
  },
};

/** Rule ids that have a safe fix. */
export const FIXABLE_RULES: ReadonlySet<string> = new Set(Object.keys(FIXERS));

/** The target with the safe fix of one rule applied, or undefined when there is none. */
export function fixRule(unit: Unit, rule: string, ctx: QaContext): string | undefined {
  const fixer = FIXERS[rule];
  const active = ctx.rules.find((r) => r.rule.id === rule);
  if (!fixer || !active || active.rule.check(unit, ctx).length === 0) return undefined;
  const next = fixer(unit, ctx);
  if (next === undefined || next === unit.target) return undefined;
  const after = { ...unit, target: next };
  if (markupOf(next).join('\u0000') !== markupOf(unit.target).join('\u0000')) return undefined;
  if (active.rule.check(after, ctx).length > 0) return undefined;
  const before = new Set(checkUnit(unit, ctx).map((i) => i.rule));
  if (checkUnit(after, ctx).some((i) => !before.has(i.rule))) return undefined;
  return next;
}

/** Every safe fix of a row (or of one rule), applied one after another. */
export function fixRow(unit: Unit, issues: readonly QaIssue[], ctx: QaContext, only?: string): { target: string; rules: string[] } | undefined {
  let current = unit;
  const rules: string[] = [];
  for (const rule of new Set(issues.map((i) => i.rule))) {
    if (only !== undefined && rule !== only) continue;
    const next = fixRule(current, rule, ctx);
    if (next === undefined) continue;
    current = { ...current, target: next };
    rules.push(rule);
  }
  return rules.length === 0 ? undefined : { target: current.target, rules };
}

export interface PlannedFix {
  file: string;
  unit: Unit;
  before: string;
  after: string;
  rules: string[];
}

/** The fixes a bulk action would make, for its preview and count; nothing is changed. */
export function planFixes(rows: readonly { file: string; unit: Unit; issues: readonly QaIssue[] }[], ctx: QaContext, only?: string): PlannedFix[] {
  const out: PlannedFix[] = [];
  for (const { file, unit, issues } of rows) {
    const r = fixRow(unit, issues, ctx, only);
    if (r) out.push({ file, unit, before: unit.target, after: r.target, rules: r.rules });
  }
  return out;
}
