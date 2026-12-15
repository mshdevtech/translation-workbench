import { describe, expect, it } from 'vitest';
import { alignToSource } from '../src/align.ts';

const map = (pairs: [string, string][]) => new Map(pairs);

describe('alignToSource: rows keyed by function and order (Lua)', () => {
  // The shape found in mechanics_pope_favour.lua: the reference was made from an older English
  // where the function held fewer strings, so "#6" now means a different line.
  const older = map([
    ['Check#1', 'Conditions:'],
    ['Check#2', 'Is not excommunicated.'],
    ['Check#3', 'Result:'],
  ]);
  const source = map([
    ['Check#1', 'Conditions:'],
    ['Check#2', 'Is not excommunicated.'],
    ['Check#3', 'There is a Pope.'],
    ['Check#4', 'Result:'],
    ['REGIONS.att_reg_x', 'Rome'],
  ]);
  const ref = [
    { key: 'Check#1', text: 'Условия:' },
    { key: 'Check#2', text: 'Вы не отлучены.' },
    { key: 'Check#3', text: 'Результат:' },
    { key: 'REGIONS.att_reg_x', text: 'Рим' },
  ];

  it('pairs by the older English text when the order no longer lines up', () => {
    const r = alignToSource(source, ref, [older]);
    expect(Object.fromEntries(r.rows)).toEqual({
      'Check#1': 'Условия:',
      'Check#2': 'Вы не отлучены.',
      'Check#4': 'Результат:',
      'REGIONS.att_reg_x': 'Рим',
    });
    expect(r.realigned).toBe(3);
    expect(r.notPaired).toBe(0);
  });

  it('never shifts: without an older English that lines up, the scope is left out and counted', () => {
    const r = alignToSource(source, ref, []);
    expect(Object.fromEntries(r.rows)).toEqual({ 'REGIONS.att_reg_x': 'Рим' });
    expect(r.notPaired).toBe(3);
    expect(r.realigned).toBe(0);
  });

  it('keeps rows by key when the counts match, and keys that are paths as they are', () => {
    const same = [
      { key: 'Check#1', text: 'a' },
      { key: 'Check#2', text: 'b' },
      { key: 'Check#3', text: 'c' },
      { key: 'Check#4', text: 'd' },
      { key: 'Other#1', text: 'not in the source' },
    ];
    const r = alignToSource(source, same, [older]);
    expect(r.rows.get('Check#3')).toBe('c');
    expect(r.rows.get('Other#1')).toBe('not in the source');
    expect(r.realigned + r.notPaired).toBe(0);
  });

  it('pairs a repeated English line once per occurrence, in order', () => {
    const old2 = map([
      ['F#1', 'Yes'],
      ['F#2', 'Yes'],
    ]);
    const src2 = map([
      ['F#1', 'New line'],
      ['F#2', 'Yes'],
      ['F#3', 'Yes'],
    ]);
    const r = alignToSource(src2, [{ key: 'F#1', text: 'Так1' }, { key: 'F#2', text: 'Так2' }], [old2]);
    expect(Object.fromEntries(r.rows)).toEqual({ 'F#2': 'Так1', 'F#3': 'Так2' });
  });

  it('leaves out a line whose English changed since the older version', () => {
    const src3 = map([
      ['F#1', 'Changed text'],
      ['F#2', 'Kept'],
      ['F#3', 'Added'],
    ]);
    const old3 = map([
      ['F#1', 'Old text'],
      ['F#2', 'Kept'],
    ]);
    const r = alignToSource(src3, [{ key: 'F#1', text: 'Старий' }, { key: 'F#2', text: 'Лишився' }], [old3]);
    expect(Object.fromEntries(r.rows)).toEqual({ 'F#2': 'Лишився' });
    expect(r.realigned).toBe(1);
    expect(r.notPaired).toBe(1);
  });
});
