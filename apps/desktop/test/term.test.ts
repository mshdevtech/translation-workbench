// Languages a glossary term can be in, and what it is filled in with.
import { describe, expect, it } from 'vitest';
import { termIn, termLangs } from '../src/logic/term.ts';

const reference = [{ id: 'ru', lang: 'ru' }, { id: 'old', lang: 'ru' }, { id: 'us', lang: 'EN' }];

describe('language of a term', () => {
  it('is the original or one of the reference languages, each once', () => {
    expect(termLangs({ source: 'en', reference })).toEqual(['', 'ru']);
    expect(termLangs({ source: 'en', reference: [] })).toEqual(['']);
  });

  it('decides which text fills the term in', () => {
    const unit = { source: 'Governor', refs: { ru: ' ', old: 'Наместник' } };
    expect(termIn(unit, '', '', reference)).toBe('Governor');
    expect(termIn(unit, 'ru', '', reference)).toBe('Наместник');
    expect(termIn(unit, 'ru', 'слово', reference)).toBe('слово');
    expect(termIn({ source: 'Governor', refs: {} }, 'ru', '', reference)).toBe('');
  });
});
