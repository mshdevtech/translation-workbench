import { describe, expect, it } from 'vitest';
import { aiDifferences, checkConsistency, consistencyIndex, consistencyTask, projectQaContext, readProposal, settleDifference, type Unit } from '../src/index.ts';

let n = 0;
const unit = (source: string, target: string, extra: Partial<Unit> = {}): Unit => ({
  key: `k${n++}`, file: 'a', source, refs: {}, bases: {}, mt: {}, target, status: 'inherited', origin: '', sourceHash: '', prevSource: '', flags: [], note: '', extra: {}, ...extra,
});
const refs = [{ id: 'ru_a', lang: 'ru' }];
const setup = (units: Unit[], glossary: { source: string; target: string }[] = []) => {
  const entries = glossary.map((g, i) => ({ ...g, note: '', line: i + 1 }));
  const ctx = projectQaContext({ config: { languages: { source: 'en', target: 'xx', reference: refs } }, style: { rules: {}, forbidden: [] }, glossary: entries } as never);
  const found = () => checkConsistency(consistencyIndex({ files: [{ units }] as never }), { entries });
  return { ctx, found, list: aiDifferences(found(), refs, ctx) };
};
const apply = (changes: { unit: Unit; next: Unit }[]) => changes.forEach((c) => Object.assign(c.unit, c.next));

describe('questions about differences', () => {
  it('has the original, one reference, the numbered translations and glossary terms', () => {
    const { list } = setup([unit('Siege Tower', 'Big tower', { refs: { ru_a: 'R' } }), unit('Siege Tower', 'Big tower', { refs: { ru_a: 'R' } }), unit('Siege Tower', 'Tall tower', { refs: { ru_a: 'R' } })], [{ source: 'Tower', target: 'tower' }]);
    expect(list).toHaveLength(1);
    expect(list[0]!.text).toMatch(/^original: Siege Tower\nru: R\n1 \(2×, k\d+\): Big tower\n2 \(1×, k\d+\): Tall tower\nterms: Tower = tower$/);
  });

  it('asks once about rows with the same texts and finding', () => {
    const { list } = setup([unit('Pay 5 gold', 'Give 6 coins'), unit('Pay 5 gold', 'Give 6 coins'), unit('Pay 7 gold', 'Give 7 coins')]);
    const rows = list.filter((d) => !d.same);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.variants[0]!.units).toHaveLength(2);
    expect(rows[0]!.text).toContain('note: the original has 5, the translation has 6');
  });

  it('the instructions name the languages and what the user says about the project', () => {
    const t = consistencyTask({ game: 'g', source: 'en', target: 'xx', about: 'Set in 1212.', answerIn: 'uk' });
    expect(t.system).toContain('from "en" to "xx"');
    expect(t.system).toContain('Set in 1212.');
  });
});

describe('answers', () => {
  const two = () => setup([unit('A <b>gate</b>', 'Some <b>gate</b>'), unit('A <b>gate</b>', 'Some <b>gate</b>'), unit('A <b>gate</b>', 'One <b>dore</b>')]);

  it('takes a translation for all rows', () => {
    const { list, ctx, found } = two();
    const p = readProposal(list[0]!, { n: 1, e: [], s: true, w: 'more exact' }, ctx)!;
    expect(p).toEqual({ use: 0, why: 'more exact', sure: true });
    const changes = settleDifference(list[0]!, p.use, ctx);
    expect(changes.map((c) => c.next.target)).toEqual(['Some <b>gate</b>']);
    apply(changes);
    expect(found().same).toHaveLength(0);
  });

  it('corrects fragments of the chosen one', () => {
    const { list, ctx, found } = two();
    const p = readProposal(list[0]!, { n: 2, e: [{ a: 'dore', b: 'door' }], s: true, w: '' }, ctx)!;
    expect(p.corrected).toBe('One <b>door</b>');
    const changes = settleDifference(list[0]!, p.corrected!, ctx);
    expect(changes).toHaveLength(3);
    apply(changes);
    expect(found().same).toHaveLength(0);
  });

  it('refuses what does not fit: another number, a fragment that is not there or not the only one, damaged codes', () => {
    const { list, ctx } = two();
    const read = (a: object) => readProposal(list[0]!, { s: true, w: '', e: [], ...a }, ctx);
    expect(read({ n: 3 })).toBeUndefined();
    expect(read({ n: '1' })).toBeUndefined();
    expect(read({ n: 1, e: [{ a: 'wall', b: 'x' }] })).toBeUndefined();
    expect(read({ n: 1, e: [{ a: 'e', b: 'x' }] })).toBeUndefined();
    expect(read({ n: 1, e: [{ a: 'Some', b: 'Any' }] })).toMatchObject({ corrected: 'Any <b>gate</b>' });
    expect(read({ n: 1, e: [{ a: 'b>', b: 'x' }] })).toBeUndefined();
    expect(read({ n: 1, e: [{ a: '</b>', b: '' }] })).toBeUndefined();
    expect(read({ n: 1, e: 'all' })).toMatchObject({ use: 0 });
  });

  it('"right as it is" is remembered for texts and for rows', () => {
    const same = two();
    apply(settleDifference(same.list[0]!, -1, same.ctx));
    expect(same.found().same).toHaveLength(0);
    const rows = setup([unit('Pay 5 gold', 'Give 6 coins'), unit('Pay 5 gold', 'Give 6 coins')]);
    const p = readProposal(rows.list[0]!, { n: 1, e: [], s: true, w: '' }, rows.ctx)!;
    expect(p.use).toBe(-1);
    apply(settleDifference(rows.list[0]!, p.use, rows.ctx));
    expect(rows.found().numbers).toHaveLength(0);
  });

  it('is never sure about changing a row the user has confirmed', () => {
    const { list, ctx } = setup([unit('Gate', 'One'), unit('Gate', 'One'), unit('Gate', 'Two', { status: 'reviewed' })]);
    expect(readProposal(list[0]!, { n: 1, e: [], s: true, w: '' }, ctx)!.sure).toBe(false);
    expect(readProposal(list[0]!, { n: 2, e: [], s: true, w: '' }, ctx)!.sure).toBe(true);
  });
});
