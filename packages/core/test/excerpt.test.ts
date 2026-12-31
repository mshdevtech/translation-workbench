import { describe, expect, it } from 'vitest';
import { differingRanges, excerptAround, samePlace, sentenceRanges } from '../src/excerpt.ts';

const cut = (text: string, r: { start: number; end: number }) => text.slice(r.start, r.end);
const filler = (word: string, n: number) => Array.from({ length: n }, () => word).join(' ');

describe('the place where long texts differ', () => {
  it('finds the words another translation does not have', () => {
    const text = 'Велика облогова вежа';
    expect(differingRanges('Велика обложна вежа', text).map((r) => cut(text, r))).toEqual(['облогова']);
    expect(differingRanges(text, text)).toEqual([]);
  });
  it('marks where a word was left out', () => {
    const [r, ...rest] = differingRanges('one two three', 'one three');
    expect(rest).toEqual([]);
    expect(r!.start).toBeGreaterThanOrEqual(3);
    expect(r!.end).toBeLessThanOrEqual(4);
  });
  it('splits at marks, line-break codes and bars, and loses nothing', () => {
    const text = 'Title||First one. Second!\\n\\nThird';
    expect(sentenceRanges(text).map((r) => cut(text, r))).toEqual(['Title||', 'First one. ', 'Second!\\n\\n', 'Third']);
  });
  it('finds the same sentence in the original', () => {
    const target = 'Перше речення. Друге про вежу. Третє.';
    const source = 'The first sentence is much longer than that. A tower. Third.';
    const at = target.indexOf('вежу');
    expect(cut(source, samePlace(target, { start: at, end: at + 4 }, source))).toBe('A tower. ');
  });
  it('goes by the position when the sentences do not match', () => {
    const r = samePlace('a'.repeat(100), { start: 50, end: 60 }, 'One. Two. ' + 'b'.repeat(190));
    expect(r).toEqual({ start: 100, end: 120 });
  });
  it('cuts around the place, between words, and keeps the place inside', () => {
    const text = `${filler('before', 60)} needle ${filler('after', 60)}`;
    const at = text.indexOf('needle');
    const r = excerptAround(text, { start: at, end: at + 6 }, 200);
    const shown = cut(text, r);
    expect(shown).toContain('needle');
    expect(shown.length).toBeLessThanOrEqual(200);
    expect(shown).toMatch(/^before .* after$/);
  });
  it('keeps a place at either end, and a short text whole', () => {
    const text = `needle ${filler('word', 100)} last`;
    expect(cut(text, excerptAround(text, { start: 0, end: 6 }, 100))).toMatch(/^needle /);
    expect(cut(text, excerptAround(text, { start: text.length - 4, end: text.length }, 100))).toMatch(/ last$/);
    expect(excerptAround('short', { start: 0, end: 1 }, 100)).toEqual({ start: 0, end: 5 });
  });
});
