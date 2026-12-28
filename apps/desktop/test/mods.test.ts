import { describe, expect, it } from 'vitest';
import type { ScannedMod } from '@tw/core';
import { choose, fromPacks, matches, modAdvice, packStates, takenDates, toPacks } from '../src/logic/mods.ts';
import { parseState, serializeState } from '../src/logic/projectState.ts';

const mod = (place: string, title: string, more: Partial<ScannedMod> = {}): ScannedMod => ({
  place, title, file: place.split('/').pop()!, size: 1, updated: 100, waiting: undefined, text: ['text/a.loc'], textSize: 1, official: false, ...more,
});
const A = 'workshop:1/1212base.pack', B = 'workshop:2/1-scripts.pack', R = 'workshop:3/ru.pack', T = 'workshop:4/uk.pack';

describe('choosing mods', () => {
  it('gives roles; only one mod is the existing translation', () => {
    let c = choose({}, A, 'target');
    c = choose(c, T, 'target');
    c = choose(choose(c, B, 'source'), A, 'source');
    expect(c).toEqual({ [T]: { role: 'target', lang: '' }, [B]: { role: 'source', lang: '' }, [A]: { role: 'source', lang: '' } });
    expect(choose(c, B, undefined)).not.toHaveProperty([B]);
  });

  it('turns the choice into packs in game order, one reference per language', () => {
    const c = { ...fromPacks({ source: [B, A], references: {}, target: T }), [R]: { role: 'reference' as const, lang: 'ru' }, 'workshop:5/ru2.pack': { role: 'reference' as const, lang: 'ru' } };
    expect(toPacks(c)).toEqual({ packs: { source: [A, B], references: { ru: ['workshop:5/ru2.pack', R] }, target: T }, references: [{ id: 'ru', lang: 'ru' }] });
  });

  it('uses the reference the project already has for a language', () => {
    const c = choose({}, R, 'reference');
    c[R]!.lang = 'ru';
    const have = [{ id: 'ru_old', lang: 'ru' }, { id: 'ru2', lang: 'ru' }];
    expect(toPacks(c, have).references).toEqual([{ id: 'ru_old', lang: 'ru' }]);
    expect(toPacks(c, have, { ru2: [R] }).packs.references).toEqual({ ru2: [R] });
    expect(fromPacks({ source: [A], references: { ru2: [R] } }, have)[R]).toEqual({ role: 'reference', lang: 'ru' });
  });

  it('finds a mod by words of its title or file', () => {
    const x = mod(B, 'Kingdoms Scripts');
    expect(['', 'king scr', '1-scripts', 'base'].map((s) => matches(x, s))).toEqual([true, true, true, false]);
  });
});

describe('updated mods', () => {
  const packs = { source: [A, B], references: { ru: [R] }, target: T };
  it('compares the installed dates with those the project took', () => {
    const taken = takenDates(packs, [mod(A, 'Base'), mod(B, 'Scripts')]);
    expect(taken).toEqual({ [A]: 100, [B]: 100 });
    const now = packStates(packs, taken, [mod(A, 'Base', { updated: 200 }), mod(B, 'Scripts', { waiting: 300 }), mod(R, 'Ru')]);
    expect(now.map((s) => [s.title, s.newer, s.waiting])).toEqual([['Base', true, undefined], ['Scripts', false, 300], ['Ru', false, undefined]]);
    expect(packStates(packs, taken, [])[0]).toMatchObject({ title: '1212base.pack', updated: undefined, newer: false });
  });

  it('says what the user has to do: only a new original needs action', () => {
    const packs = { source: [A, B], references: { ru: [R] } };
    const taken = { [A]: 100, [B]: 100, [R]: 100 };
    const advice = (a: Partial<ScannedMod>, r: Partial<ScannedMod>, had: Record<string, number> = taken) => modAdvice(packStates(packs, had, [mod(A, 'Base', a), mod(B, 'Scripts'), mod(R, 'Ru', r)]));
    expect(advice({}, {})).toBe('none');
    expect(advice({}, { updated: 200 })).toBe('reference');
    expect(advice({ updated: 200 }, { updated: 200 })).toBe('source');
    expect(advice({ waiting: 300 }, { updated: 200 })).toBe('waiting');
    expect(advice({}, {}, {})).toBe('check');
  });

  it('remembers the dates in the project state', () => {
    const state = { marks: {}, packs: { [A]: 100 } };
    expect(parseState(serializeState(state)).packs).toEqual({ [A]: 100 });
    expect(parseState('{"marks":{},"packs":{"a":"x","b":0,"c":5}}').packs).toEqual({ b: 0, c: 5 });
    expect(parseState('{"marks":{}}').packs).toBeUndefined();
  });
});
