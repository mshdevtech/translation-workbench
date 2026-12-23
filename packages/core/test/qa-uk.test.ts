// M4: the Ukrainian QA pack (SPEC §9). Planted Ukrainian errors, the owner's forbidden words with
// inflected forms, and the owner's sample style (quotes «», dash —, ellipsis …, apostrophe ').
import { describe, expect, it } from 'vitest';
import { checkUnit, knownRuleIds, PACKS, parseStyleYaml, qaContext, type Unit } from '../src/index.ts';

const unit = (source: string, target: string): Unit => ({
  key: 'k', file: 'f', source, target, status: 'edited', refs: {}, bases: {}, mt: {}, origin: 'manual', sourceHash: '', prevSource: '', flags: [], note: '', extra: {},
});
const known = { rules: knownRuleIds(), packs: Object.keys(PACKS) };
const OWNER_STYLE = `quotes: "«»"\ndash: "—"\nellipsis: "…"\napostrophe: "'"\n`;
const ctx = qaContext({ targetLang: 'uk', style: parseStyleYaml(OWNER_STYLE, known) });
const rules = (source: string, target: string) => checkUnit(unit(source, target), ctx).map((i) => [i.rule, i.severity, i.params]);

describe('Ukrainian pack', () => {
  it('loads for the target language uk, and not with pack: none', () => {
    expect(ctx.pack?.id).toBe('uk');
    expect(qaContext({ targetLang: 'uk', style: parseStyleYaml('pack: none', known) }).pack).toBeUndefined();
    expect(qaContext({ targetLang: 'de' }).pack).toBeUndefined();
  });

  it('passes clean Ukrainian text', () => {
    expect(rules('Five warriors — ready…', "П'ять воїнів — «готові»…")).toEqual([]);
  });

  it('flags Russian-only letters as errors', () => {
    expect(rules('This object', 'Этот объект')).toEqual([['uk.russian-letters', 'warning', { letters: 'Э ъ' }]]);
    expect(rules('Yolka', 'Ёлка')).toEqual([['uk.russian-letters', 'warning', { letters: 'Ё' }]]);
  });

  it('flags Latin letters mixed into a Cyrillic word as errors, not whole Latin words', () => {
    expect(rules('Formed', 'Cформований загін')).toEqual([['uk.mixed-script', 'warning', { word: 'Cформований' }]]);
    expect(rules('conquest', 'завоюванняl')).toEqual([['uk.mixed-script', 'warning', { word: 'завоюванняl' }]]);
    expect(rules('Rome and Ravenna', 'Рим і Ravenna')).toEqual([]);
  });

  it('checks the apostrophe form inside Cyrillic words', () => {
    expect(rules('five', 'п’ять')).toEqual([['apostrophe', 'warning', { found: '’', expected: "'" }]]);
    expect(rules('five', 'п`ять і м´ясо')).toEqual([['apostrophe', 'warning', { found: '` ´', expected: "'" }]]);
    expect(rules('five', "п'ять")).toEqual([]);
  });

  it("flags the owner's forbidden words, in inflected forms, with the wanted replacement", () => {
    const cases: [string, string, string][] = [
      ['наступного дня', 'слідуючого дня', 'наступний'],
      ['брали участь', 'приймали участь у битві', 'брати участь'],
      ['протягом року', 'на протязі року', 'протягом'],
      ['залежно від погоди', 'в залежності від погоди', 'залежно від'],
      ['захід', 'святкові міроприємства', 'захід'],
      ['отримує золото', 'получає золото', 'отримувати'],
    ];
    for (const [, bad, use] of cases) {
      const found = checkUnit(unit('Text', bad), ctx).filter((i) => i.rule === 'forbidden');
      expect(found.map((i) => i.params.use), bad).toEqual([use]);
      expect(found[0]!.severity).toBe('warning');
    }
    for (const [good] of cases) expect(checkUnit(unit('Text', good), ctx).filter((i) => i.rule === 'forbidden'), good).toEqual([]);
  });

  it('does not flag the correct forms the stem also catches ("слідуючи", from "слідувати")', () => {
    const forbidden = (target: string) => checkUnit(unit('Text', target), ctx).filter((i) => i.rule === 'forbidden').map((i) => i.params.word);
    expect(forbidden('Слідуючи прикладу предків')).toEqual([]);
    expect(forbidden('слідуючи прикладу, слідуючого дня')).toEqual(['слідуючого']);
  });

  it('applies the sample style: quotes, dash and ellipsis', () => {
    expect(rules('He said "go"', 'Він сказав "йди"')).toEqual([['quotes', 'warning', { found: '"', expected: '«»' }]]);
    expect(rules('Iron – men', 'Залізні - люди')).toEqual([['dash', 'warning', { found: '-', expected: '—' }]]);
    expect(rules('Iron—men', 'Залізні - люди')).toEqual([['dash', 'warning', { found: '-', expected: '—' }]]);
    // The original has no long dash (a range of years is not one): nothing to say.
    expect(rules('Iron - men', 'Залізні - люди')).toEqual([]);
    expect(rules('Iron men, 1212–1250', 'Це - залізні люди, 1212–1250')).toEqual([]);
    expect(rules('Wait', 'Чекай...')).toEqual([['ellipsis', 'warning', { expected: '…' }]]);
    expect(rules('well-known', 'добре-відомий')).toEqual([]);
  });

  it('adds style.yaml forbidden words to the pack list', () => {
    const own = qaContext({ targetLang: 'uk', style: parseStyleYaml('forbidden: [{ word: являється, use: є }]', known) });
    expect(checkUnit(unit('It is', 'Це являється правилом, слідуючий крок'), own).map((i) => i.params.use)).toEqual(['є', 'наступний']);
  });
});
