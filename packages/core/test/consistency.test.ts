import { describe, expect, it } from 'vitest';
import { acceptDifference, checkConsistency, compareNumbers, compareSame, consistencyIndex, hasAcceptedDifference, numbersIn, unacceptDifferences } from '../src/consistency.ts';
import type { Unit } from '../src/model.ts';
import { editTarget } from '../src/project.ts';
import { isStoredFlag, readWorkFile, writeWorkFile } from '../src/workfile.ts';

let n = 0;
const unit = (source: string, target = '', extra: Partial<Unit> = {}): Unit => ({
  key: `k${n++}`, file: 'a', source, refs: {}, bases: {}, mt: {}, target, status: target === '' ? 'untranslated' : 'inherited', origin: '', sourceHash: '', prevSource: '', flags: [], note: '', extra: {}, ...extra,
});
const check = (units: Unit[], glossary?: string[]) =>
  checkConsistency(consistencyIndex({ files: [{ units }] as never }), glossary && { entries: glossary.map((source) => ({ source, target: '', note: '', line: 1 })) });

describe('the same original, translated differently', () => {
  it('lists the translations, the most frequent first', () => {
    const f = compareSame([unit('Siege Tower', 'Обложна вежа'), unit('Siege Tower', 'Облогова вежа'), unit('Siege Tower', 'Облогова  вежа '), unit('Siege Tower')])!;
    expect(f.variants.map((v) => [v.target, v.units.length])).toEqual([['Облогова вежа', 2], ['Обложна вежа', 1]]);
    expect(f.kind).toBe('word');
  });
  it('is silent when they agree, and about rows kept as they are', () => {
    expect(compareSame([unit('Gate', 'Брама'), unit('Gate', 'Брама'), unit('Gate')])).toBeUndefined();
    expect(compareSame([unit('Gate', 'Брама'), unit('Gate', 'Gate', { flags: ['keep-as-is'] })])).toBeUndefined();
  });
  it('tells case and punctuation, and differences a reference has too, from the rest', () => {
    expect(compareSame([unit('Go on', 'Уперед'), unit('Go on', 'уперед!')])!.kind).toBe('look');
    const row = (target: string, ru: string) => unit('Archers', target, { refs: { ru } });
    expect(compareSame([row('Сербські лучники', 'Сербские лучники'), row('Руські лучники', 'Русские лучники')])!.kind).toBe('reference');
    expect(compareSame([row('Сербські лучники', 'Лучники'), row('Руські лучники', 'Лучники')])!.kind).toBe('word');
    expect(compareSame([unit('Town', 'Місто'), unit('Town', 'Мале городище')])!.kind).toBe('text');
  });
  it('"it should be so" holds until the translation changes', () => {
    const a = unit('Town', 'Місто');
    const b = acceptDifference(unit('Town', 'Городище'), 'same');
    expect(compareSame([a, b])).toBeUndefined();
    expect(acceptDifference(b, 'same')).toBe(b);
    expect(compareSame([a, editTarget(b, 'Містечко')])).toBeDefined();
    expect(compareSame([a, unacceptDifferences(b)])).toBeDefined();
    expect(check([a, b]).accepted).toEqual([b]);
    expect(hasAcceptedDifference(unacceptDifferences(b))).toBe(false);
  });
});

describe('the stored decision', () => {
  it('survives saving and reading the work file, and goes with the translation', () => {
    const u = acceptDifference(unit('Town', 'Місто'), 'same');
    const { key, target, status, origin, sourceHash, note, prevSource, flags } = u;
    const row = { key, target, status, origin, sourceHash, note, prevSource, flags: flags.filter(isStoredFlag) };
    expect(hasAcceptedDifference(readWorkFile(writeWorkFile([row]))[0]!)).toBe(true);
    expect(hasAcceptedDifference(editTarget(u, ''))).toBe(false);
  });
});

describe('asked again after a change', () => {
  it('sees edits, "it should be so" and undo', () => {
    const [a, b] = [unit('Town', 'Місто'), unit('Town', 'Городище')];
    const index = consistencyIndex({ files: [{ units: [a, b] }] as never });
    const count = () => checkConsistency(index).same.length;
    const before = { ...b, flags: [...b.flags] };
    expect(count()).toBe(1);
    Object.assign(b, acceptDifference(b, 'same'));
    expect(count()).toBe(0);
    Object.assign(b, before);
    expect(count()).toBe(1);
    Object.assign(b, editTarget(b, 'Місто'));
    expect(count()).toBe(0);
  });
});

describe('numbers', () => {
  const diff = (s: string, t: string) => {
    const f = compareNumbers(unit(s, t));
    return f && [f.missing, f.extra];
  };
  it('reads grouped and decimal numbers, and leaves codes out', () => {
    expect(numbersIn('1,000 and 1 000 000, 2.5 or 2,5')).toEqual(['1000', '1000000', '2.5', '2.5']);
    expect(numbersIn('[[rgba:8:201:27:150]]Y[[/rgba]] %n')).toEqual([]);
  });
  it('finds another number', () => {
    expect(diff('Raze 5 regions', 'Зруйнуйте 3 регіони')).toEqual([['5'], ['3']]);
    expect(diff('Pay 15,000 gold', 'Сплатіть 15 000 золотих')).toBeUndefined();
    // Left out, or written in words: a way to say it, not a mistake.
    expect(diff('Win 10-to-1', 'Перемога 10 проти одного')).toBeUndefined();
  });
  it('can be accepted', () => {
    const u = unit('30 feet', '9 метрів');
    expect(check([u]).numbers).toHaveLength(1);
    expect(check([acceptDifference(u, { kind: 'numbers' })]).numbers).toEqual([]);
  });
});

describe('sentences that differ only in a number', () => {
  it('finds the one translated in another way, not other word endings', () => {
    const rows = [unit('Tower: 8m high', 'Вежа: 8 м заввишки'), unit('Tower: 15m high', 'Вежа: 15 м заввишки'), unit('Tower: 23m high', 'Башта: 23 м заввишки')];
    expect(check(rows).pattern.map((f) => [f.unit.target, f.usual])).toEqual([['Башта: 23 м заввишки', 'Вежа: 8 м заввишки']]);
    expect(check([unit('Votes of 5 cardinals', 'Голоси 5 кардиналів'), unit('Votes of 2 cardinals', 'Голоси 2 кардинали')]).pattern).toEqual([]);
  });
});

describe('a term inside sentences', () => {
  const ru = (text: string) => ({ refs: { ru: text } });
  const usual = [unit('Siege', 'Облога', ru('Осада')), unit('The long Siege here', 'Довга облога тут'), unit('A bitter Siege now', 'Запекла облога'), unit('End the Siege at once', 'Негайно зніміть облогу')];
  const odd = unit('The Siege of Baghdad', 'Осада Багдада', ru('Осада Багдада'));
  it('finds the sentence with another word for it', () => {
    expect(check([...usual, odd]).term).toEqual([{ kind: 'term', unit: odd, term: 'Siege', usual: 'Облога', followed: 3, total: 4 }]);
  });
  it('leaves copies of the original to their own rule', () => {
    const text = 'They began the Siege of Baghdad';
    expect(check([...usual, unit(text, text, ru('Осада Багдада'))]).term).toEqual([]);
  });
  it('trusts a reference that does not use the term either', () => {
    expect(check([...usual, unit('The Siege of Baghdad', 'Падіння Багдада', ru('Падение Багдада'))]).term).toEqual([]);
  });
  it('leaves out longer names, first words, glossary terms and terms without a usual translation', () => {
    expect(check([...usual, unit('The Siege Tower', 'Вежа'), unit('Siege of them', 'Вони')]).term).toEqual([]);
    expect(check([...usual, odd], ['siege']).term).toEqual([]);
    expect(check([usual[0]!, usual[1]!, odd]).term).toEqual([]);
  });
  it('can be accepted for this term', () => {
    const f = check([...usual, odd]).term[0]!;
    expect(check([...usual, acceptDifference(odd, f)]).term).toEqual([]);
  });
});
