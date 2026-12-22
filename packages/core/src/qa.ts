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
import { skipReason } from './autoprepare.ts';
import { Glossary, type GlossaryEntry } from './glossary.ts';
import { sourceHash } from './hash.ts';
import { markupOf } from './mask.ts';
import type { MessageParams } from './messages.ts';
import type { Unit } from './model.ts';
import { PACKS } from './packs/index.ts';
import type { Project } from './project.ts';
import { blankMarkup } from './replace.ts';
import { EMPTY_STYLE, type ForbiddenWord, type StyleConfig, type StyleSettings } from './style.ts';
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
}

export interface QaContext {
  /** Effective settings: generic defaults, then the pack's, then style.yaml's. */
  settings: StyleSettings;
  glossary: Glossary;
  forbidden: readonly ForbiddenWord[];
  forbiddenMatcher: TermMatcher;
  pack: LanguagePack | undefined;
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
/** Markup without line breaks, which have their own, milder rule. */
const codesOf = (text: string) => markupOf(text).filter((x) => !isBreak(x));

const list = (xs: string[]) => (xs.length === 0 ? '—' : xs.join(' '));

// ---------------------------------------------------------------- generic rules (§9 table)

const QUOTES = '"“”„‟«»‹›';
const DASHES = '-–—―';
const APOSTROPHES = "'’ʼ‘";
/** A dash standing between spaces, or at a line edge, in text with its markup blanked out. */
export const DASH_BETWEEN_SPACES = /(?<=^|[\s\u0001])[-–—―](?=[\s\u0001]|$)/gu;
/** A long dash that is not a range of numbers (1212–1250). */
const LONG_DASH = /(?<!\d)[–—―]|[–—―](?!\d)/u;

export const GENERIC_RULES: QaRule[] = [
  {
    id: 'markup-count',
    severity: 'error',
    check(u) {
      const { missing, extra } = multisetDiff(codesOf(u.source), codesOf(u.target));
      return missing.length + extra.length === 0 ? [] : [{ missing: list(missing), extra: list(extra) }];
    },
  },
  {
    id: 'markup-order',
    severity: 'error',
    check(u) {
      const s = codesOf(u.source);
      const t = codesOf(u.target);
      const { missing, extra } = multisetDiff(s, t);
      if (missing.length + extra.length > 0 || s.join('\u0000') === t.join('\u0000')) return [];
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
    id: 'empty-target',
    severity: 'error',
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
    severity: 'error',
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
    check: (u, ctx) => (u.target === '' ? [] : ctx.glossary.missing(u.source, u.target).map((e) => ({ term: e.source, target: e.target }))),
  },
  {
    id: 'quotes',
    severity: 'warning',
    check(u, ctx) {
      const want = ctx.settings.quotes;
      if (!want) return [];
      const found = [...plain(u.target)].filter((c) => QUOTES.includes(c) && !want.includes(c));
      return found.length > 0 ? [{ found: distinct(found), expected: want }] : [];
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

/** The pack for a target language and style: `pack:` wins, "none" means no pack. */
export function packFor(targetLang: string, style: StyleConfig): LanguagePack | undefined {
  if (style.pack === 'none') return undefined;
  return PACKS[style.pack ?? targetLang] ?? (style.pack === undefined ? PACKS[targetLang.split('-')[0]!] : undefined);
}

const defined = <T extends object>(o: T): Partial<T> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;

export function qaContext(options: { targetLang: string; style?: StyleConfig; glossary?: readonly GlossaryEntry[] }): QaContext {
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
    glossary: new Glossary(options.glossary ?? []),
    forbidden,
    forbiddenMatcher: compileTerms(forbidden.map((f) => ({ text: f.word, stem: !f.exact }))),
    pack,
    rules,
  };
}

/** The QA context of a loaded project (its style.yaml, glossary.tsv and target language). */
export function projectQaContext(project: Pick<Project, 'config' | 'style' | 'glossary'>): QaContext {
  return qaContext({ targetLang: project.config.languages.target, style: project.style, glossary: project.glossary });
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

export const hasAcceptedIssues = (unit: Pick<Unit, 'flags'>) => unit.flags.some((f) => f.startsWith(QA_OK));

/** Findings of this row that the user accepted. */
export function acceptedIssues(unit: Unit, ctx: QaContext): QaIssue[] {
  return hasAcceptedIssues(unit) ? allIssues(unit, ctx).filter((i) => unit.flags.includes(acceptFlag(unit, i))) : [];
}

/** Accepts these findings; flags of findings that no longer exist are dropped on the way. */
export function acceptIssues(unit: Unit, issues: readonly QaIssue[], ctx: QaContext): Unit {
  const add = issues.filter(canAcceptIssue).map((i) => acceptFlag(unit, i)).filter((f) => !unit.flags.includes(f));
  if (add.length === 0) return unit;
  const live = new Set(allIssues(unit, ctx).map((i) => acceptFlag(unit, i)));
  return { ...unit, flags: [...new Set([...unit.flags.filter((f) => !f.startsWith(QA_OK) || live.has(f)), ...add])] };
}

/** Makes accepted findings count again: these, or all of the row's. */
export function unacceptIssues(unit: Unit, issues?: readonly QaIssue[]): Unit {
  const drop = issues && new Set(issues.map((i) => acceptFlag(unit, i)));
  const flags = unit.flags.filter((f) => !(drop ? drop.has(f) : f.startsWith(QA_OK)));
  return flags.length === unit.flags.length ? unit : { ...unit, flags };
}

/** The problems of one row that count. Untranslated rows are not checked (§9); accepted findings are left out. */
export function checkUnit(unit: Unit, ctx: QaContext): QaIssue[] {
  const issues = allIssues(unit, ctx);
  return hasAcceptedIssues(unit) ? issues.filter((i) => !unit.flags.includes(acceptFlag(unit, i))) : issues;
}

function allIssues(unit: Unit, ctx: QaContext): QaIssue[] {
  if (unit.status === 'untranslated') return [];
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
  /** Issues per rule id. */
  byRule: Record<string, number>;
}

export interface QaResult {
  /** Issues by qaKey(file, key); rows without issues are absent. */
  issues: Map<string, QaIssue[]>;
  summary: QaSummary;
}

export function summarize(issues: Iterable<QaIssue[]>): QaSummary {
  const s: QaSummary = { errors: 0, warnings: 0, errorRows: 0, warningRows: 0, byRule: {} };
  for (const list of issues) {
    let e = false;
    let w = false;
    for (const i of list) {
      if (i.severity === 'error') (s.errors++, (e = true));
      else (s.warnings++, (w = true));
      s.byRule[i.rule] = (s.byRule[i.rule] ?? 0) + 1;
    }
    if (e) s.errorRows++;
    if (w) s.warningRows++;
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
