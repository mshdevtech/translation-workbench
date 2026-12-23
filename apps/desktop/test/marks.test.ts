import { describe, expect, it } from 'vitest';
import { fromEditor } from '../src/logic/editor.ts';
import { cut, toBox } from '../src/logic/marks.ts';

describe('marks for display (M9)', () => {
  it('cuts at every border and keeps the whole text', () => {
    const p = cut(10, [{ start: 2, end: 6 }], [{ start: 4, end: 8 }]);
    expect(p.map((x) => [x.start, x.end, !!x.a, !!x.b])).toEqual([[0, 2, false, false], [2, 4, true, false], [4, 6, true, true], [6, 8, false, true], [8, 10, false, false]]);
    expect(cut(3, [], [])).toEqual([{ start: 0, end: 3 }]);
  });
  it('maps game text ranges to the box, where a line break is one character', () => {
    const box = 'a\nb\nword \\n x';
    const game = fromEditor(box);
    const at = game.indexOf('word');
    const [w, br] = toBox(box, [{ start: at, end: at + 4 }, { start: 1, end: 3 }]);
    expect(box.slice(w!.start, w!.end)).toBe('word');
    expect(box.slice(br!.start, br!.end)).toBe('\n');
  });
});
