import { describe, expect, it } from 'vitest';
import type { Unit } from '../src/model.ts';
import { checkUnit, qaContext } from '../src/qa.ts';
import { FIXABLE_RULES, fixRow, fixRule, planFixes } from '../src/qafix.ts';

const ctx = qaContext({ targetLang: 'uk' });
const unit = (source: string, target: string, key = 'k'): Unit => ({
  key,
  file: 'text/db/a.loc.tsv',
  source,
  refs: {},
  bases: {},
  mt: {},
  target,
  status: 'edited',
  origin: '',
  sourceHash: '',
  prevSource: '',
  flags: [],
  note: '',
  extra: {},
});

describe('safe QA fixes (M7 item 7)', () => {
  it('removes a leading or trailing space the source does not have', () => {
    expect(fixRule(unit('Hello', ' Привіт'), 'space-leading', ctx)).toBe('Привіт');
    expect(fixRule(unit('Hello', 'Привіт  '), 'space-trailing', ctx)).toBe('Привіт');
  });

  it('collapses double spaces only when the source has none', () => {
    expect(fixRule(unit('A b c', 'А  б   в'), 'space-double', ctx)).toBe('А б в');
    expect(fixRule(unit('A  b', 'А  б   в'), 'space-double', ctx)).toBeUndefined();
  });

  it('applies the pack style for ellipsis, dash and apostrophe, never inside markup', () => {
    expect(fixRule(unit('Wait...', 'Чекай...'), 'ellipsis', ctx)).toBe('Чекай…');
    expect(fixRule(unit('A – b', 'А - б'), 'dash', ctx)).toBe('А — б');
    expect(fixRule(unit('A – b', 'Слово-слово'), 'dash', ctx)).toBeUndefined();
    expect(fixRule(unit("Don't", 'м’ясо'), 'apostrophe', ctx)).toBe("м'ясо");
    // A markup tag that contains "..." keeps it.
    expect(fixRule(unit('[[img:a...b]] Wait...', '[[img:a...b]] Чекай...'), 'ellipsis', ctx)).toBe('[[img:a...b]] Чекай…');
  });

  it('replaces a forbidden word only in its listed form, keeping the capital letter', () => {
    expect(fixRule(unit('Depending on', 'В залежності від погоди'), 'forbidden', ctx)).toBe('Залежно від погоди');
    expect(fixRule(unit('x', 'на протязі року'), 'forbidden', ctx)).toBe('протягом року');
    // An inflected form is found by stem, but replacing it would break the grammar: no fix.
    expect(checkUnit(unit('x', 'слідуючого дня'), ctx).some((i) => i.rule === 'forbidden')).toBe(true);
    expect(fixRule(unit('x', 'слідуючого дня'), 'forbidden', ctx)).toBeUndefined();
  });

  it('replaces Latin look-alike letters in a Cyrillic word, and only when every one has a twin', () => {
    expect(fixRule(unit('Formed', 'Cформований'), 'uk.mixed-script', ctx)).toBe('Сформований');
    expect(fixRule(unit('x', 'Волоc'), 'uk.mixed-script', ctx)).toBe('Волос');
    expect(fixRule(unit('x', 'Александr'), 'uk.mixed-script', ctx)).toBeUndefined();
  });

  it('offers nothing for rules without a safe fix', () => {
    expect(FIXABLE_RULES.has('markup-count')).toBe(false);
    expect(FIXABLE_RULES.has('glossary')).toBe(false);
    expect(fixRule(unit('Hello', 'Привіт'), 'glossary', ctx)).toBeUndefined();
    expect(fixRule(unit('Hello', 'Hello'), 'same-as-source', ctx)).toBeUndefined();
  });

  it('fixes every fixable problem of a row in one go, and the row then passes those rules', () => {
    const u = unit('Wait – now...', ' Чекай - зараз...  ');
    const r = fixRow(u, checkUnit(u, ctx), ctx)!;
    expect(r.target).toBe('Чекай — зараз…');
    expect(r.rules.sort()).toEqual(['dash', 'ellipsis', 'space-leading', 'space-trailing']);
    expect(checkUnit({ ...u, target: r.target }, ctx)).toEqual([]);
  });

  it('plans a bulk fix with a preview of each change and an exact count', () => {
    const rows = [unit('A', ' А', 'a'), unit('B', 'Б', 'b'), unit('C', 'В...', 'c'), unit('D', ' Г...', 'd')];
    const plan = planFixes(
      rows.map((u) => ({ file: u.file, unit: u, issues: checkUnit(u, ctx) })),
      ctx,
      'space-leading',
    );
    expect(plan.map((p) => [p.unit.key, p.before, p.after])).toEqual([
      ['a', ' А', 'А'],
      ['d', ' Г...', 'Г...'],
    ]);
    const all = planFixes(
      rows.map((u) => ({ file: u.file, unit: u, issues: checkUnit(u, ctx) })),
      ctx,
    );
    expect(all.map((p) => p.after)).toEqual(['А', 'В…', 'Г…']);
  });
});
