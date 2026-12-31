// QA rule engine, SPEC §9 (M4). Language-neutral: rules for one target language come from a
// language pack (packs/), chosen by the target language or by `pack:` in style.yaml.
//
// QA runs only on rows whose status is not `untranslated`. An error blocks export; a warning does
// not. Results are computed from the project (on load and after edits) and never stored: they
// are not flags in the work file. What is stored is the user's decision to accept a finding: a
// `qa-ok` flag, after which that finding no longer counts and no longer blocks export.
//
// Each rule returns one parameter set per problem; the issue's message code is `qa.<rule id>`,
// translated by the UI. style.yaml can change a rule's severity or switch it off (`rules:`).
import { rowState, skipReason } from './autoprepare.ts';
import { Glossary, type GlossaryEntry, type GlossaryLanguages } from './glossary.ts';
import { sourceHash } from './hash.ts';
import { linkedRows, type LinkedRows, linkKey } from './links.ts';
import { markupOf } from './mask.ts';
import type { MessageParams } from './messages.ts';
import type { Unit } from './model.ts';
import type { Inflection } from './inflect.ts';
import { PACKS } from './packs/index.ts';
import type { Project } from './project.ts';
import { innerQuotes, QUOTES, quotePairs, quotesAt } from './quotes.ts';
import { blankMarkup } from './replace.ts';
import { EMPTY_STYLE, type ForbiddenWord, type StyleConfig, type StyleSettings } from './style.ts';
import { brokenTags, isSeparator, isTag, isValue, unsigned } from './tags.ts';
import { compileTerms, type TermMatcher } from './terms.ts';

export type Severity = 'error' | 'warning';

export interface QaIssue {
  rule: string;
  severity: Severity;
  params: MessageParams;
}

export interface QaRule {
  id: string;
  severity: Severity;
  /** A real mistake in the language, not typography: listed before the other warnings. */
  language?: boolean;
  /** One parameter set per problem found; empty when the row passes. */
  check(unit: Unit, ctx: QaContext): MessageParams[];
}

/** Rules, style defaults and forbidden words for one target language. */
export interface LanguagePack {
  id: string;
  /** A rule with the id of a generic rule replaces it; other ids are added. */
  rules: QaRule[];
  style: StyleSettings;
  forbidden: ForbiddenWord[];
  /** Endings of the language, for finding the forms of a word (inflect.ts). */
  inflection?: Inflection;
}

export interface QaContext {
  /** Effective settings: generic defaults, then the pack's, then style.yaml's. */
  settings: StyleSettings;
  glossary: Glossary;
  forbidden: readonly ForbiddenWord[];
  forbiddenMatcher: TermMatcher;
  pack: LanguagePack | undefined;
  /** Game rows a script searches for one of its own texts in; needs the whole project. */
  links?: LinkedRows | undefined;
  /** Active rules with their effective severity. */
  rules: { rule: QaRule; severity: Severity }[];
}

/** Defaults when neither a pack nor style.yaml says otherwise. Typography checks are off. */
export const GENERIC_SETTINGS: StyleSettings = { lengthRatio: 2, lengthMinSource: 10 };

// ---------------------------------------------------------------- text helpers

/** Target text with markup blanked out (same length), for typography checks. */
const plain = (text: string) => blankMarkup(text);
const visibleLength = (text: string) => [...plain(text).replace(/\u0001/g, '').trim()].length;
const distinct = (chars: Iterable<string>) => [...new Set(chars)].join(' ');
const normalizeTerm = (s: string) => s.trim().replace(/\s+/gu, ' ').toLocaleLowerCase();

function multisetDiff(a: string[], b: string[]): { missing: string[]; extra: string[] } {
  const count = new Map<string, number>();
  for (const x of a) count.set(x, (count.get(x) ?? 0) + 1);
  const extra: string[] = [];
  for (const x of b) {
    const n = count.get(x) ?? 0;
    if (n > 0) count.set(x, n - 1);
    else extra.push(x);
  }
  const missing = [...count].flatMap(([x, n]) => Array<string>(n).fill(x));
  return { missing, extra };
}

const isBreak = (x: string) => x === '\\n';
/** `%n`, `%d` without their sign, and `||` when asked. */
const valuesOf = (text: string, separators: boolean) => markupOf(text).filter((x) => isValue(x) || (separators && isSeparator(x))).map(unsigned);

const list = (xs: string[]) => (xs.length === 0 ? '—' : xs.join(' '));

// ---------------------------------------------------------------- generic rules (§9 table)

const DASHES = '-–—―';
const APOSTROPHES = "'’ʼ‘";
/** A dash standing between spaces, or at a line edge, in text with its markup blanked out. */
export const DASH_BETWEEN_SPACES = /(?<=^|[\s\u0001])[-–—―](?=[\s\u0001]|$)/gu;
/** A long dash that is not a range of numbers (1212–1250). */
const LONG_DASH = /(?<!\d)[–—―]|[–—―](?!\d)/u;

export const GENERIC_RULES: QaRule[] = [
  {
    // A tag left open, closed twice or cut: the game may show the rest of the text wrongly.
    id: 'tag-broken',
    severity: 'error',
    check(u) {
      const broken = brokenTags(u.source, u.target);
      return broken.length === 0 ? [] : [{ tags: list(broken.map(([a, b]) => u.target.slice(a, b))) }];
    },
  },
  {
    // Values the game puts in (%n, %d) and the `||` between a title and its description.
    id: 'placeholder-count',
    severity: 'error',
    check(u) {
      if (u.target === '') return [];
      const { missing, extra } = multisetDiff(valuesOf(u.source, true), valuesOf(u.target, true));
      return missing.length + extra.length === 0 ? [] : [{ missing: list(missing), extra: list(extra) }];
    },
  },
  {
    // The game fills values in by order, so swapped ones show the wrong numbers.
    id: 'placeholder-order',
    severity: 'error',
    check(u) {
      const s = valuesOf(u.source, false);
      const t = valuesOf(u.target, false);
      if ([...s].sort().join() !== [...t].sort().join() || s.join() === t.join()) return [];
      return [{ expected: list(s), found: list(t) }];
    },
  },
  {
    // Whole tags that differ (another colour, a link left out) and a sign (%+n for %n): the text is
    // intact, so it is advice. What the rules above report is not repeated.
    id: 'markup-count',
    severity: 'warning',
    check(u) {
      if (u.target === '') return [];
      const tags = brokenTags(u.source, u.target).length === 0;
      const s = valuesOf(u.source, true);
      const values = multisetDiff(s, valuesOf(u.target, true));
      const signs = values.missing.length + values.extra.length === 0;
      const pick = (text: string) => markupOf(text).filter((x) => (tags && isTag(x)) || (signs && isValue(x)));
      const { missing, extra } = multisetDiff(pick(u.source), pick(u.target));
      return missing.length + extra.length === 0 ? [] : [{ missing: list(missing), extra: list(extra) }];
    },
  },
  {
    id: 'markup-order',
    severity: 'warning',
    check(u) {
      const s = markupOf(u.source).filter(isTag);
      const t = markupOf(u.target).filter(isTag);
      const { missing, extra } = multisetDiff(s, t);
      if (missing.length + extra.length > 0 || s.join('\u0000') === t.join('\u0000') || brokenTags(u.source, u.target).length > 0) return [];
      return [{ expected: list(s), found: list(t) }];
    },
  },
  {
    // A different number of line breaks changes the layout, not the game's codes: a warning.
    id: 'line-breaks',
    severity: 'warning',
    check(u) {
      if (u.target === '') return [];
      const expected = markupOf(u.source).filter(isBreak).length;
      const found = markupOf(u.target).filter(isBreak).length;
      return expected === found ? [] : [{ expected, found }];
    },
  },
  {
    // Export fills an empty row by the project's rule for empty rows, so nothing breaks.
    id: 'empty-target',
    severity: 'warning',
    check: (u) => (u.target === '' ? [{}] : []),
  },
  {
    id: 'same-as-source',
    severity: 'warning',
    check(u) {
      if (u.target === '' || u.target !== u.source) return [];
      const reason = skipReason(u);
      return reason === 'placeholder' || reason === 'no-words' || reason === 'empty' ? [] : [{}];
    },
  },
  {
    id: 'space-leading',
    severity: 'warning',
    check: (u) => (/^\s/u.test(u.target) && !/^\s/u.test(u.source) ? [{}] : []),
  },
  {
    id: 'space-trailing',
    severity: 'warning',
    check: (u) => (/\s$/u.test(u.target) && !/\s$/u.test(u.source) ? [{}] : []),
  },
  {
    id: 'space-double',
    severity: 'warning',
    check(u) {
      const runs = (s: string) => (s.trim().match(/ {2,}/g) ?? []).length;
      return runs(u.target) > runs(u.source) ? [{}] : [];
    },
  },
  {
    id: 'length',
    severity: 'warning',
    check(u, ctx) {
      const max = ctx.settings.lengthRatio;
      const s = visibleLength(u.source);
      if (max === undefined || s === 0 || s < (ctx.settings.lengthMinSource ?? 0)) return [];
      const ratio = visibleLength(u.target) / s;
      return ratio > max ? [{ ratio: Math.round(ratio * 10) / 10, max }] : [];
    },
  },
  {
    id: 'forbidden',
    severity: 'warning',
    language: true,
    check(u, ctx) {
      const seen = new Set<number>();
      const out: MessageParams[] = [];
      for (const h of ctx.forbiddenMatcher.find(u.target)) {
        if (seen.has(h.term)) continue;
        const word = u.target.slice(h.start, h.end);
        const f = ctx.forbidden[h.term]!;
        if (f.allow?.some((a) => normalizeTerm(a) === normalizeTerm(word))) continue;
        seen.add(h.term);
        out.push({ word, use: f.use || '—' });
      }
      return out;
    },
  },
  {
    id: 'glossary',
    severity: 'warning',
    check: (u, ctx) => (u.target === '' ? [] : ctx.glossary.missing(u, u.target).map((e) => ({ term: e.source, target: e.target }))),
  },
  {
    // A script looks for its own text in this one. When the two translations differ it does not
    // recognise the text, and what it should do does not happen. Untranslated text is written as
    // the original.
    id: 'script-text',
    severity: 'warning',
    check(u, ctx) {
      if (u.target === '') return [];
      const missing = new Map<string, string>();
      for (const s of ctx.links?.get(linkKey(u))?.texts ?? []) {
        const expected = s.target || s.source;
        if (!u.target.includes(expected)) missing.set(expected, s.source);
      }
      return [...missing].map(([expected, text]) => ({ text, expected }));
    },
  },
  {
    id: 'quotes',
    severity: 'warning',
    check(u, ctx) {
      const want = ctx.settings.quotes;
      if (!want) return [];
      const text = plain(u.target);
      const pairs = innerQuotes(want) ? quotePairs(u.target) : undefined;
      if (!pairs) {
        const found = [...text].filter((c) => QUOTES.includes(c) && !want.includes(c));
        return found.length > 0 ? [{ found: distinct(found), expected: want }] : [];
      }
      // A quotation inside another one has marks of its own: the same marks must not nest.
      const wrong = (inner: boolean) =>
        pairs.filter((p) => (p.depth % 2 === 1) === inner).flatMap((p) => [p.open, p.close].filter((at, i) => text[at] !== quotesAt(want, p.depth)![i]).map((at) => text[at]!));
      const outer = wrong(false);
      if (outer.length > 0) return [{ found: distinct(outer), expected: want }];
      const nested = wrong(true);
      return nested.length > 0 ? [{ found: distinct(nested), expected: innerQuotes(want)! }] : [];
    },
  },
  {
    // The original quotes something and the translation lost the marks.
    id: 'quotes-missing',
    severity: 'warning',
    check(u, ctx) {
      if (!ctx.settings.quotes || u.target === '') return [];
      const pairs = (text: string) => Math.floor([...plain(text)].filter((c) => QUOTES.includes(c)).length / 2);
      const expected = pairs(u.source);
      const found = pairs(u.target);
      return found < expected ? [{ expected, found, marks: ctx.settings.quotes.slice(0, 2) }] : [];
    },
  },
  {
    id: 'dash',
    severity: 'warning',
    check(u, ctx) {
      const want = ctx.settings.dash;
      // Only when the original has a long dash (M9, owner's decision): many mods write " - "
      // everywhere, and advice on each of those rows hides the findings that matter.
      if (!want || !LONG_DASH.test(plain(u.source))) return [];
      // Hyphens inside words are fine.
      const found = [...plain(u.target).matchAll(DASH_BETWEEN_SPACES)].map((m) => m[0]).filter((c) => c !== want && DASHES.includes(c));
      return found.length > 0 ? [{ found: distinct(found), expected: want }] : [];
    },
  },
  {
    id: 'ellipsis',
    severity: 'warning',
    check(u, ctx) {
      const want = ctx.settings.ellipsis;
      if (!want) return [];
      const wrong = want === '…' ? /\.\.\./ : /…/;
      return wrong.test(plain(u.target)) ? [{ expected: want }] : [];
    },
  },
  {
    id: 'apostrophe',
    severity: 'warning',
    check(u, ctx) {
      const want = ctx.settings.apostrophe;
      if (!want) return [];
      const found = [...plain(u.target).matchAll(/(?<=\p{L})['’ʼ‘](?=\p{L})/gu)].map((m) => m[0]).filter((c) => c !== want && APOSTROPHES.includes(c));
      return found.length > 0 ? [{ found: distinct(found), expected: want }] : [];
    },
  },
];

// ---------------------------------------------------------------- context and runs

/** Every rule id a style.yaml `rules:` entry may name: generic and all packs. */
export function knownRuleIds(): string[] {
  return [...new Set([...GENERIC_RULES, ...Object.values(PACKS).flatMap((p) => p.rules)].map((r) => r.id))];
}

/** True for a finding about the language itself: a forbidden word, wrong letters. */
export const isLanguageRule = (id: string): boolean => [...GENERIC_RULES, ...Object.values(PACKS).flatMap((p) => p.rules)].some((r) => r.id === id && r.language);

/** The pack for a target language and style: `pack:` wins, "none" means no pack. */
export function packFor(targetLang: string, style: StyleConfig): LanguagePack | undefined {
  if (style.pack === 'none') return undefined;
  return PACKS[style.pack ?? targetLang] ?? (style.pack === undefined ? PACKS[targetLang.split('-')[0]!] : undefined);
}

const defined = <T extends object>(o: T): Partial<T> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;

export function qaContext(options: { targetLang: string; style?: StyleConfig; glossary?: readonly GlossaryEntry[]; languages?: GlossaryLanguages }): QaContext {
  const style = options.style ?? EMPTY_STYLE;
  const pack = packFor(options.targetLang, style);
  const { pack: _p, rules: _r, forbidden: _f, ...own } = style;
  const settings: StyleSettings = { ...GENERIC_SETTINGS, ...defined(pack?.style ?? {}), ...defined(own) };
  const forbidden = [...(pack?.forbidden ?? []), ...style.forbidden];
  const byId = new Map(GENERIC_RULES.map((r) => [r.id, r]));
  for (const r of pack?.rules ?? []) byId.set(r.id, r);
  const rules = [...byId.values()]
    .map((rule) => ({ rule, setting: style.rules[rule.id] ?? rule.severity }))
    .filter((r): r is { rule: QaRule; setting: Severity } => r.setting !== 'off')
    .map(({ rule, setting }) => ({ rule, severity: setting }));
  return {
    settings,
    glossary: new Glossary(options.glossary ?? [], options.languages),
    forbidden,
    forbiddenMatcher: compileTerms(forbidden.map((f) => ({ text: f.word, stem: !f.exact }))),
    pack,
    rules,
  };
}

/** The QA context of a loaded project (its style.yaml, glossary.tsv and target language). */
export function projectQaContext(project: Pick<Project, 'config' | 'style' | 'glossary'> & Partial<Pick<Project, 'files'>>): QaContext {
  const ctx = qaContext({ targetLang: project.config.languages.target, style: project.style, glossary: project.glossary, languages: project.config.languages });
  return project.files ? { ...ctx, links: linkedRows(project.files) } : ctx;
}

// ---------------------------------------------------------------- accepted findings

const QA_OK = 'qa-ok:';

/** There is nothing to accept in a missing translation. */
export const canAcceptIssue = (issue: Pick<QaIssue, 'rule'>) => issue.rule !== 'empty-target';

/**
 * The flag that accepts one finding: the rule, and a hash of what it found and of the original.
 * Other edits of the translation keep it; a different finding of the same rule, or a changed
 * original, asks again.
 */
export function acceptFlag(unit: Pick<Unit, 'source'>, issue: Pick<QaIssue, 'rule' | 'params'>): string {
  const params = Object.entries(issue.params).sort(([a], [b]) => (a < b ? -1 : 1));
  return `${QA_OK}${issue.rule}:${sourceHash(JSON.stringify([unit.source, params]))}`;
}

// One markup rule used to cover what `tag-broken`, `placeholder-*` and `markup-*` report now. A row
// accepted then stays accepted: its flag holds a hash of the codes that differed in the whole row.
const MARKUP_RULES = new Set(['tag-broken', 'placeholder-count', 'placeholder-order', 'markup-count', 'markup-order']);
const OLD_CODES = /\[\[[^\]]*\]\]|%\+?[A-Za-z]|%-[A-Za-z](?![A-Za-z])|<[^<>\n]*>|\|\|/g;
function oldMarkupFlag(unit: Pick<Unit, 'source' | 'target'>): string {
  const s: string[] = unit.source.match(OLD_CODES) ?? [];
  const t: string[] = unit.target.match(OLD_CODES) ?? [];
  const { missing, extra } = multisetDiff(s, t);
  return missing.length + extra.length > 0
    ? acceptFlag(unit, { rule: 'markup-count', params: { missing: list(missing), extra: list(extra) } })
    : acceptFlag(unit, { rule: 'markup-order', params: { expected: list(s), found: list(t) } });
}

/** The flags that accept this finding: its own, and for markup the one of the older rule. */
const flagsFor = (unit: Pick<Unit, 'source' | 'target'>, issue: Pick<QaIssue, 'rule' | 'params'>) =>
  MARKUP_RULES.has(issue.rule) ? [acceptFlag(unit, issue), oldMarkupFlag(unit)] : [acceptFlag(unit, issue)];
const isAccepted = (unit: Pick<Unit, 'source' | 'target' | 'flags'>, issue: QaIssue) => flagsFor(unit, issue).some((f) => unit.flags.includes(f));

export const hasAcceptedIssues = (unit: Pick<Unit, 'flags'>) => unit.flags.some((f) => f.startsWith(QA_OK));

/** Findings of this row that the user accepted. */
export function acceptedIssues(unit: Unit, ctx: QaContext): QaIssue[] {
  return hasAcceptedIssues(unit) ? allIssues(unit, ctx).filter((i) => isAccepted(unit, i)) : [];
}

/** Accepts these findings; flags of findings that no longer exist are dropped on the way. */
export function acceptIssues(unit: Unit, issues: readonly QaIssue[], ctx: QaContext): Unit {
  const add = issues.filter(canAcceptIssue).map((i) => acceptFlag(unit, i)).filter((f) => !unit.flags.includes(f));
  if (add.length === 0) return unit;
  const live = new Set(allIssues(unit, ctx).flatMap((i) => flagsFor(unit, i)));
  return { ...unit, flags: [...new Set([...unit.flags.filter((f) => !f.startsWith(QA_OK) || live.has(f)), ...add])] };
}

/** Makes accepted findings count again: these, or all of the row's. */
export function unacceptIssues(unit: Unit, issues?: readonly QaIssue[]): Unit {
  const drop = issues && new Set(issues.flatMap((i) => flagsFor(unit, i)));
  const flags = unit.flags.filter((f) => !(drop ? drop.has(f) : f.startsWith(QA_OK)));
  return flags.length === unit.flags.length ? unit : { ...unit, flags };
}

/** The problems of one row that count. Untranslated rows are not checked (§9); accepted findings are left out. */
export function checkUnit(unit: Unit, ctx: QaContext): QaIssue[] {
  const issues = allIssues(unit, ctx);
  return hasAcceptedIssues(unit) ? issues.filter((i) => !isAccepted(unit, i)) : issues;
}

function allIssues(unit: Unit, ctx: QaContext): QaIssue[] {
  if (unit.status === 'untranslated' || rowState(unit) === 'kept') return [];
  const issues: QaIssue[] = [];
  for (const { rule, severity } of ctx.rules) {
    for (const params of rule.check(unit, ctx)) issues.push({ rule: rule.id, severity, params });
  }
  return issues;
}

export const qaKey = (file: string, key: string) => `${file}\u0000${key}`;

export interface QaSummary {
  errors: number;
  warnings: number;
  /** Rows with at least one error. */
  errorRows: number;
  warningRows: number;
  /** Rows with a mistake in the language (`isLanguageRule`). */
  languageRows: number;
  /** Issues per rule id. */
  byRule: Record<string, number>;
}

export interface QaResult {
  /** Issues by qaKey(file, key); rows without issues are absent. */
  issues: Map<string, QaIssue[]>;
  summary: QaSummary;
}

export function summarize(issues: Iterable<QaIssue[]>): QaSummary {
  const s: QaSummary = { errors: 0, warnings: 0, errorRows: 0, warningRows: 0, languageRows: 0, byRule: {} };
  const language = new Map<string, boolean>();
  for (const list of issues) {
    let e = false;
    let w = false;
    let l = false;
    for (const i of list) {
      if (i.severity === 'error') (s.errors++, (e = true));
      else (s.warnings++, (w = true));
      if (!language.has(i.rule)) language.set(i.rule, isLanguageRule(i.rule));
      l ||= language.get(i.rule)!;
      s.byRule[i.rule] = (s.byRule[i.rule] ?? 0) + 1;
    }
    if (e) s.errorRows++;
    if (w) s.warningRows++;
    if (l) s.languageRows++;
  }
  return s;
}

export function checkProject(project: Pick<Project, 'files'>, ctx: QaContext): QaResult {
  const issues = new Map<string, QaIssue[]>();
  for (const f of project.files) {
    for (const u of f.units) {
      const list = checkUnit(u, ctx);
      if (list.length > 0) issues.set(qaKey(f.path, u.key), list);
    }
  }
  return { issues, summary: summarize(issues.values()) };
}
