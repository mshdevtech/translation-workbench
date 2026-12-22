import { describe, expect, it } from 'vitest';
import type { ScannedMod } from '@tw/core';
import { choose, fromPacks, packStates, takenDates, toPacks, visibleMods } from '../src/logic/mods.ts';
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

  it('shows mods with text, searches, and never hides a chosen one', () => {
    const all = [mod(A, 'Kingdoms Base'), mod(B, 'Kingdoms Scripts'), mod(R, 'Music', { text: [] }), mod('data:G/data.pack', 'data', { official: true })];
    const titles = (search: string, every = false, c = {}) => visibleMods(all, c, search, every).map((m) => m.title);
    expect(titles('')).toEqual(['Kingdoms Base', 'Kingdoms Scripts']);
    expect(titles('king scr')).toEqual(['Kingdoms Scripts']);
    expect(titles('1212')).toEqual(['Kingdoms Base']);
    expect(titles('', true)).toHaveLength(4);
    expect(titles('scripts', false, choose({}, R, 'reference'))).toEqual(['Kingdoms Scripts', 'Music']);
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

  it('remembers the dates in the project state', () => {
    const state = { marks: {}, packs: { [A]: 100 } };
    expect(parseState(serializeState(state)).packs).toEqual({ [A]: 100 });
    expect(parseState('{"marks":{},"packs":{"a":"x","b":0,"c":5}}').packs).toEqual({ b: 0, c: 5 });
    expect(parseState('{"marks":{}}').packs).toBeUndefined();
  });
});
