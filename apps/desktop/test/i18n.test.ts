import { MENUS, VIEWS } from '../src/ui.ts';
import { FILE_FILTERS, FILE_KINDS } from '../src/logic/files.ts';
import { STEPS } from '../src/logic/checklist.ts';
import { describe, expect, it } from 'vitest';
import { BACKUP_REASONS, knownRuleIds, STATUSES } from '@tw/core';
import { FILTERS } from '../src/components/filters.ts';
import { QA_GROUPS } from '../src/logic/qaTypes.ts';
import fs from 'node:fs';
import path from 'node:path';
import { AG_KEYS } from '../src/components/agLocale.ts';
import en from '../src/i18n/en.json';
import uk from '../src/i18n/uk.json';
import { createTranslator, LANGUAGES, splitRich } from '../src/i18n/translate.ts';

const catalogs = {
  en: { 'files.count': { one: '{count} file', other: '{count} files' }, 'hello': 'Hello, {name}', 'only.en': 'English only' },
  uk: { 'files.count': { one: '{count} файл', few: '{count} файли', many: '{count} файлів', other: '{count} файлу' }, 'hello': 'Привіт, {name}' },
};

const STEP_STATES = ['todo', 'done', 'attention', 'skip'] as const;

describe('translator', () => {
  it('interpolates parameters', () => {
    expect(createTranslator('en', catalogs).t('hello', { name: 'Ann' })).toBe('Hello, Ann');
  });

  it('picks English plural forms', () => {
    const { t } = createTranslator('en', catalogs);
    expect([1, 2, 5].map((count) => t('files.count', { count }))).toEqual(['1 file', '2 files', '5 files']);
  });

  it('picks Ukrainian plural forms: one, few, many', () => {
    const { t } = createTranslator('uk', catalogs);
    expect([1, 2, 5, 11, 21, 22, 25].map((count) => t('files.count', { count }))).toEqual([
      '1 файл', '2 файли', '5 файлів', '11 файлів', '21 файл', '22 файли', '25 файлів',
    ]);
    expect(t('files.count', { count: 1.5 })).toBe('1,5 файлу');
  });

  it('formats numbers in the interface language', () => {
    expect(createTranslator('en', catalogs).n(12345.5)).toBe('12,345.5');
    expect(createTranslator('uk', catalogs).n(12345.5)).toMatch(/^12\s345,5$/u);
    expect(createTranslator('uk', catalogs).t('files.count', { count: 1000 })).toMatch(/^1\s000 файлів$/u);
  });

  it('falls back to English for a missing key, and to the key itself as a last resort', () => {
    const { t } = createTranslator('uk', catalogs);
    expect(t('only.en')).toBe('English only');
    expect(t('no.such.key')).toBe('no.such.key');
  });

  it('splits <b> and <code> markup for rich rendering, nothing else', () => {
    expect(splitRich('A <b>bold</b> and <code>x</code> <i>not</i>')).toEqual([
      { tag: '', text: 'A ' }, { tag: 'b', text: 'bold' }, { tag: '', text: ' and ' }, { tag: 'code', text: 'x' }, { tag: '', text: ' <i>not</i>' },
    ]);
  });
});

describe('catalogs', () => {
  const plural = (v: unknown) => typeof v === 'object' && v !== null;

  it('Ukrainian has every English key, with the same parameters', () => {
    const params = (v: unknown) => [...JSON.stringify(v).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().filter((x, i, a) => a.indexOf(x) === i);
    const missing = Object.keys(en).filter((k) => !(k in uk));
    expect(missing).toEqual([]);
    const extra = Object.keys(uk).filter((k) => !(k in en));
    expect(extra).toEqual([]);
    for (const [k, v] of Object.entries(en)) expect(params((uk as Record<string, unknown>)[k]), k).toEqual(params(v));
  });

  it('plural entries have the forms their language needs', () => {
    for (const [k, v] of Object.entries(en)) if (plural(v)) expect(Object.keys(v as object).sort(), k).toEqual(['one', 'other']);
    for (const [k, v] of Object.entries(uk)) if (plural(v)) expect(Object.keys(v as object).sort(), k).toEqual(['few', 'many', 'one', 'other']);
  });

  it('lists each interface language with its name in its own catalog', () => {
    for (const lang of Object.keys(LANGUAGES)) expect(en).toHaveProperty(`settings.language.${lang}`);
  });

  // Keys built at run time (t(`status.${s}`)) are not seen by the literal-key check; list them here.
  it('has the keys the UI builds from codes', () => {
    const keys = [
      ...[...STATUSES, 'kept', 'skipped'].flatMap((s) => [`status.${s}`, `help.status.${s}`]),
      ...Object.keys(FILTERS).filter((f) => !(STATUSES as readonly string[]).includes(f)).flatMap((f) => [`filter.${f}`, `help.filter.${f}`]),
      ...QA_GROUPS.flatMap((f) => [`filter.${f}`, `help.qaView.${f}`]),
      ...['error', 'warning'].flatMap((x) => [`qa.severity.${x}`, `help.qa.severity.${x}`]),
      ...knownRuleIds().map((r) => `core.qa.${r}`),
      ...['file', 'rows', 'fromBase', 'fromTm', 'fuzzy', 'suggest', 'untranslated', 'skipped', 'billable'].flatMap((c) => [`prepare.col.${c}`, `help.prepare.col.${c}`]),
      ...['key', 'source', 'status', 'qa', 'change', 'file'].map((c) => `grid.toggle.${c}`),
      ...['saved', 'pending', 'saving', 'error'].map((s) => `save.${s}`),
      ...['unchanged', 'changed', 'whitespace', 'renamed', 'added', 'removed'].map((r) => `run.${r}`),
      ...['forms', 'pairs', 'glossary'].flatMap((m) => [`replace.mode.${m}`, `help.replace.mode.${m}`]),
      ...['form', 'hits', 'replacement', 'example'].flatMap((c) => [`replace.col.${c}`, `help.replace.col.${c}`]),
      ...['fileLine', 'file', 'line'].map((a) => `core.at.${a}`),
      ...AG_KEYS.map((k) => `ag.${k}`),
      ...['cap-run', 'cap-day', 'cap-project', 'account', 'quota', 'error'].flatMap((r) => [`deepl.stopped.${r}`, `deepl.limitedBy.${r}`, `deepl.reason.${r}`]),
      ...['sample', 'run'].map((k) => `deepl.kind.${k}`),
      ...['fill-source', 'keep-empty', 'fill-reference'].map((p) => `newProject.policy.${p}`),
      ...['source', 'reference', 'base', 'version'].map((p) => `newProject.step.${p}`),
      ...['deepl', 'gemini'].flatMap((k) => [
        `settings.${k}`, ...['keychain', 'env', 'project'].map((s) => `settings.${k}.source.${s}`), ...['none', 'input', 'placeholder', 'save', 'check', 'remove', 'ok', 'fail'].map((x) => `settings.${k}.${x}`),
        ...['input', 'save', 'check', 'remove'].map((x) => `help.settings.${k}.${x}`),
      ]),
      ...['better', 'variants', 'shorter', 'explain'].flatMap((q) => [`consult.quick.${q}`, `consult.quick.${q}.text`]),
      ...['change', 'keep', 'look'].flatMap((k) => [`ai.kind.${k}`, `help.ai.kind.${k}`]),
      ...['user', 'cap', 'quota-day', 'error', 'unread'].map((s) => `ai.stopped.${s}`),
      ...VIEWS.flatMap((v) => [`nav.${v}`, `help.nav.${v}`]),
      ...['nextFlagged', 'prevFlagged'].flatMap((c) => [`menu.check.${c}`, `help.menu.check.${c}`]),
      ...MENUS.flatMap((m) => [`menu.${m}`, `help.menu.${m}`]),
      ...FILE_KINDS.flatMap((k) => [`files.kind.${k}`, `help.files.kind.${k}`]),
      ...FILE_FILTERS.flatMap((f) => [`files.show.${f}`, `help.files.show.${f}`]),
      ...STEPS.flatMap((id) => [`step.${id}.title`, `step.${id}.button`, `help.step.${id}`, ...STEP_STATES.map((st) => `step.${id}.${st}`)]),
      ...STEP_STATES.map((st) => `step.state.${st}`),
      ...knownRuleIds().flatMap((r) => [`qa.rule.${r}`, `help.qa.rule.${r}`]),
      ...['open', 'file', 'edit', 'reuse', 'deepl', 'check', 'review', 'export'].flatMap((s) => [`guide.step.${s}.title`, `guide.step.${s}.text`]),
      ...['doubleClick', 'enter', 'ctrlEnter', 'ctrlF', 'ctrlShiftF', 'ctrlZ', 'hover'].map((k) => `guide.key.${k}`),
      ...['at', 'kind', 'pairs', 'rows', 'sent', 'cached', 'estimated', 'billed', 'stopped'].flatMap((c) => [`deepl.col.${c}`, `help.deepl.col.${c}`]),
      ...['edit', 'status', 'paste', 'fix', 'draft', 'reset', 'accept', 'keep', 'suggestion', 'mt', 'qaOk', 'similar', 'ai'].map((k) => `undo.kind.${k}`),
      ...['project', 'list', 'file'].map((s) => `fixAll.title.${s}`),
      ...['fix', 'similar', 'ai'].map((k) => `${k}.done`),
      ...['source', 'target', 'note'].flatMap((c) => [`glossaryView.col.${c}`, `help.glossaryView.col.${c}`]),
      ...BACKUP_REASONS.map((r) => `backups.reason.${r}`),
      ...['done', 'skip'].map((m) => `step.marked.${m}`),
      ...['emDash', 'enDash', 'guillemets', 'lowQuotes', 'apostrophe', 'ellipsis', 'bar', 'nbsp'].flatMap((c) => [`editor.char.${c}`, `help.editor.char.${c}`]),
      ...['caches', 'deepl', 'state', 'work'].flatMap((p) => [`reset.part.${p}`, `help.reset.part.${p}`]),
    ];
    expect(keys.filter((k) => !(k in en))).toEqual([]);
  });

  it('translates every message code that core and the UI produce', () => {
    const codes = new Set<string>(['error.unexpected']);
    for (const dir of [path.resolve(import.meta.dirname, '../../../packages/core/src'), path.resolve(import.meta.dirname, '../src')]) {
      for (const f of fs.readdirSync(dir, { recursive: true }) as string[]) {
        if (!/\.tsx?$/.test(f)) continue;
        const code = fs.readFileSync(path.join(dir, f), 'utf8');
        for (const m of code.matchAll(/(?:CoreError|FormatError|msg|bad|fail)\(\s*'([\w.]+)'|code: '([\w.]+)'/g)) codes.add((m[1] ?? m[2])!);
      }
    }
    expect(codes.size).toBeGreaterThan(50);
    expect([...codes].filter((c) => !(`core.${c}` in en))).toEqual([]);
  });
});
