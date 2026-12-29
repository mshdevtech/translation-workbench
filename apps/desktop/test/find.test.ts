import { describe, expect, it } from 'vitest';
import { fold, placesOf, stepTo } from '../src/logic/find.ts';

describe('find on the page', () => {
  it('ignores case and the kind of apostrophe, and keeps every place', () => {
    expect(fold('П’ЯТЬ')).toBe("п'ять");
    expect(placesOf(fold('Об’єкт, об\'єкт'), fold('ОБʼЄКТ'))).toEqual([0, 8]);
    const text = 'İİ Iznik';
    expect(fold(text)).toHaveLength(text.length);
    expect(placesOf(fold(text), 'iznik')).toEqual([3]);
  });
  it('finds without overlaps, and nothing for an empty word', () => {
    expect(placesOf('aaaa', 'aa')).toEqual([0, 2]);
    expect(placesOf('aaaa', '')).toEqual([]);
  });
  it('goes round', () => {
    expect([stepTo(-1, 1, 3), stepTo(2, 1, 3), stepTo(0, -1, 3), stepTo(0, 1, 0)]).toEqual([0, 0, 2, -1]);
  });
});
