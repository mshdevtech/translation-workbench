import { describe, expect, it } from 'vitest';
import { back, canBack, canForward, current, forward, push, replace, startHistory } from '../src/logic/history.ts';
import { isStringList, loadPref, oneOf, type PrefStore, savePref } from '../src/logic/prefs.ts';

const same = (a: string, b: string) => a === b;

describe('view history (item 5)', () => {
  it('goes back and forward, and a new place drops the forward part', () => {
    let h = startHistory('home');
    h = push(h, 'translate', same);
    h = push(h, 'qa', same);
    expect(current(h)).toBe('qa');
    h = back(back(h));
    expect(current(h)).toBe('home');
    expect(canBack(h)).toBe(false);
    h = forward(h);
    expect(current(h)).toBe('translate');
    h = push(h, 'queue', same);
    expect(h.entries).toEqual(['home', 'translate', 'queue']);
    expect(canForward(h)).toBe(false);
  });

  it('adds nothing for the place you are at, and replace changes it in place', () => {
    let h = push(startHistory('home'), 'home', same);
    expect(h.entries).toEqual(['home']);
    h = replace(push(h, 'qa', same), 'qa:errors');
    expect(h.entries).toEqual(['home', 'qa:errors']);
  });
});

describe('remembered choices per project and view (item 2 column persistence)', () => {
  const memory = (): PrefStore & { data: Map<string, string> } => {
    const data = new Map<string, string>();
    return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
  };

  it('keeps hidden columns apart per project and per view', () => {
    const s = memory();
    savePref('C:/a', 'columns.translate', ['key', 'ref:ru_origin'], s);
    savePref('C:/a', 'columns.qa', ['change'], s);
    savePref('C:/b', 'columns.translate', [], s);
    expect(loadPref('C:/a', 'columns.translate', [], isStringList, s)).toEqual(['key', 'ref:ru_origin']);
    expect(loadPref('C:/a', 'columns.qa', [], isStringList, s)).toEqual(['change']);
    expect(loadPref('C:/b', 'columns.translate', ['x'], isStringList, s)).toEqual([]);
    expect(loadPref('C:/c', 'columns.translate', ['default'], isStringList, s)).toEqual(['default']);
  });

  it('falls back on bad or foreign values', () => {
    const s = memory();
    s.data.set('tw.p:C:/a:kind', 'not json');
    expect(loadPref('C:/a', 'kind', 'text', oneOf(['text', 'lua']), s)).toBe('text');
    savePref('C:/a', 'kind', 'csv', s);
    expect(loadPref('C:/a', 'kind', 'text', oneOf(['text', 'lua']), s)).toBe('text');
    savePref('C:/a', 'kind', 'lua', s);
    expect(loadPref('C:/a', 'kind', 'text', oneOf(['text', 'lua']), s)).toBe('lua');
  });
});
