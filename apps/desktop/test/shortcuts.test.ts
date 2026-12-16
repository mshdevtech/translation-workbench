import { describe, expect, it } from 'vitest';
import { matches } from '../src/logic/shortcuts.ts';

const key = (k: string, mods: { ctrl?: boolean; meta?: boolean; shift?: boolean; alt?: boolean } = {}) => ({
  key: k,
  ctrlKey: !!mods.ctrl,
  metaKey: !!mods.meta,
  shiftKey: !!mods.shift,
  altKey: !!mods.alt,
});

describe('menu shortcuts', () => {
  it('matches keys with exactly the listed modifiers', () => {
    expect(matches('Ctrl+E', key('e', { ctrl: true }))).toBe(true);
    expect(matches('Ctrl+E', key('E', { meta: true }))).toBe(true);
    expect(matches('Ctrl+E', key('e', { ctrl: true, shift: true }))).toBe(false);
    expect(matches('Ctrl+Shift+D', key('D', { ctrl: true, shift: true }))).toBe(true);
    expect(matches('Alt+Left', key('ArrowLeft', { alt: true }))).toBe(true);
    expect(matches('Alt+Left', key('ArrowLeft'))).toBe(false);
    expect(matches('F8', key('F8'))).toBe(true);
    expect(matches('Ctrl+,', key(',', { ctrl: true }))).toBe(true);
    expect(matches('Ctrl+1', key('1', { ctrl: true }))).toBe(true);
  });
});
