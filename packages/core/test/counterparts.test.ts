import { describe, expect, it } from 'vitest';
import { counterpartsOf, soundsLike, wordStem } from '../src/counterparts.ts';
import type { Unit } from '../src/model.ts';

let n = 0;
const unit = (source: string, ru: string, target: string): Unit => ({
  key: `k${n++}`, file: 'a', source, refs: { ru }, bases: {}, mt: {}, target, status: 'edited', origin: '', sourceHash: '', prevSource: '', flags: [], note: '', extra: {},
});
const project = (units: Unit[]) => ({ files: [{ path: 'a', units }] }) as never;
const found = (units: Unit[], words: string[], u: Unit, at?: number) => {
  const r = counterpartsOf(project(units), words)(u, at);
  return { source: r.source.map((x) => u.source.slice(x.start, x.end)), ru: (r.refs.ru ?? []).map((x) => u.refs.ru!.slice(x.start, x.end)) };
};

const filler = [
  unit('The gate is open', 'Ворота открыты', 'Брама відчинена'),
  unit('The army is here', 'Армия здесь', 'Військо тут'),
  unit('Build a wall', 'Постройте стену', 'Збудуйте мур'),
];

describe('the word of the original a translated word stands for', () => {
  it('is the one that is in the same rows and rarely elsewhere, in any form', () => {
    const rows = [
      unit('The chieftain is here', 'Вождь здесь', 'Ватажок тут'),
      unit('Two chieftains fight', 'Два вождя дерутся', 'Два ватажки бʼються'),
      unit('Kill the chieftain', 'Убейте вождя', 'Убийте ватажка'),
      unit('A new chieftain', 'Новый вождь', 'Новий ватажок'),
    ];
    const all = [...rows, ...filler];
    const words = ['ватажок', 'ватажки', 'ватажка'];
    expect(found(all, words, rows[0]!)).toEqual({ source: ['chieftain'], ru: ['Вождь'] });
    expect(found(all, words, rows[1]!)).toEqual({ source: ['chieftains'], ru: ['вождя'] });
  });
  it('is found by its sound when it is in one row only', () => {
    const row = unit('Attack Thessalonica from the sea', 'Атакуйте Фессалоники с моря', 'Атакуйте Фессалоніки з моря');
    expect(found([row, ...filler], ['фессалоніки'], row)).toEqual({ source: ['Thessalonica'], ru: ['Фессалоники'] });
  });
  it('is the only word there is', () => {
    const row = unit('Tower', 'Башня', 'Вежа');
    expect(found([row, ...filler], ['вежа'], row)).toEqual({ source: ['Tower'], ru: ['Башня'] });
  });
  it('is not guessed when nothing speaks for a word', () => {
    const row = unit('Some strange thing here', 'Что-то странное тут', 'Дивна річ');
    expect(found([row, ...filler], ['річ'], row)).toEqual({ source: [], ru: [] });
    expect(found([row, ...filler], [], row)).toEqual({ source: [], ru: [] });
  });
  it('leaves codes out', () => {
    const row = unit('[[tower]]Tower[[/tower]]', '', 'Вежа');
    expect(counterpartsOf(project([row]), ['вежа'])(row).source).toEqual([{ start: 9, end: 14 }]);
  });
});

describe('words compared', () => {
  it('forms share a stem', () => {
    expect(wordStem('Cardinals')).toBe(wordStem('cardinal'));
    expect(wordStem('King’s')).toBe(wordStem('kings'));
    expect(wordStem('кардиналам')).toBe(wordStem('кардинал'));
  });
  it('sound alike across alphabets, but not by chance', () => {
    expect(soundsLike('ктесифон', 'Ctesiphon')).toBeGreaterThan(0.7);
    expect(soundsLike('вождь', 'would')).toBe(0);
    expect(soundsLike('вежа', 'tower')).toBe(0);
  });
});
