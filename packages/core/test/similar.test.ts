import { describe, expect, it } from 'vitest';
import { needsTranslation } from '../src/autoprepare.ts';
import type { Unit } from '../src/model.ts';
import { acceptRow, editTarget, setKeepAsIs } from '../src/project.ts';
import { qaContext } from '../src/qa.ts';
import { similarRows, sourceIndex } from '../src/similar.ts';

const ctx = qaContext({ targetLang: 'uk' });
const unit = (key: string, source: string, target = '', extra: Partial<Unit> = {}): Unit => ({
  key, file: 'a', source, refs: {}, bases: {}, mt: {}, target, status: target === '' ? 'untranslated' : 'inherited', origin: '', sourceHash: '', prevSource: '', flags: [], note: '', extra: {}, ...extra,
});
const run = (units: Unit[], next: Unit) => {
  const leader = units[0]!;
  const before = leader.target;
  Object.assign(leader, next);
  return similarRows(sourceIndex({ files: [{ units }] as never }), [{ unit: leader, before }], ctx).map((r) => [r.unit.key, r.next.target, r.next.status, r.chosen]);
};

describe('rows with the same original', () => {
  it('offers an edit to the others; another translation is listed, not chosen', () => {
    const units = [unit('1', 'Gate', 'Брама'), unit('2', 'Gate'), unit('3', 'Gate', 'Брама'), unit('4', 'Gate', 'Вхід'), unit('5', 'Gates')];
    expect(run(units, editTarget(units[0]!, 'Ворота'))).toEqual([['2', 'Ворота', 'edited', true], ['3', 'Ворота', 'edited', true], ['4', 'Ворота', 'edited', false]]);
  });

  it('offers "reviewed" to rows with the same translation', () => {
    const units = [unit('1', 'Gate', 'Ворота'), unit('2', 'Gate', 'Ворота'), unit('3', 'Gate', 'Ворота', { status: 'reviewed' })];
    expect(run(units, acceptRow(units[0]!))).toEqual([['2', 'Ворота', 'reviewed', true]]);
  });

  it('a draft taken stays a machine draft in the others', () => {
    const units = [unit('1', 'Gate'), unit('2', 'Gate')];
    expect(run(units, { ...units[0]!, target: 'Ворота', status: 'mt', origin: 'deepl' })).toEqual([['2', 'Ворота', 'mt', true]]);
  });

  it('offers keep-as-is to rows without a translation, or with the one just taken out', () => {
    const units = [unit('1', 'n'), unit('2', 'n'), unit('3', 'n', 'н')];
    expect(run(units, setKeepAsIs(units[0]!, true))).toEqual([['2', '', 'untranslated', true]]);
    expect(units.map(needsTranslation)).toEqual([false, true, false]);
    const wrong = [unit('1', 'n', 'н'), unit('2', 'n', 'н'), unit('3', 'n', 'ен')];
    expect(run(wrong, setKeepAsIs(wrong[0]!, true))).toEqual([['2', '', 'untranslated', true]]);
  });

  it('two changed rows that disagree are no model', () => {
    const [a, b, c] = [unit('1', 'Gate', 'Брама'), unit('2', 'Gate', 'Ворота'), unit('3', 'Gate')];
    expect(similarRows(sourceIndex({ files: [{ units: [a!, b!, c!] }] as never }), [{ unit: a!, before: '' }, { unit: b!, before: '' }], ctx)).toEqual([]);
  });
});
