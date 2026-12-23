import { describe, expect, it } from 'vitest';
import type { Unit } from '../src/model.ts';
import { checkUnit, qaContext } from '../src/qa.ts';
import { fixRow } from '../src/qafix.ts';
import { issueMarks } from '../src/marks.ts';
import { quotePairs, restoreQuotes, styleQuotes } from '../src/quotes.ts';

const ctx = qaContext({ targetLang: 'uk' });
const unit = (source: string, target: string): Unit => ({
  key: 'k', file: 'a.loc.tsv', source, refs: {}, bases: {}, mt: {}, target, status: 'edited', origin: '', sourceHash: '', prevSource: '', flags: [], note: '', extra: {},
});
const found = (source: string, target: string) => checkUnit(unit(source, target), ctx).filter((i) => i.rule.startsWith('quotes')).map((i) => [i.rule, i.params]);
const fixed = (source: string, target: string) => {
  const u = unit(source, target);
  return fixRow(u, checkUnit(u, ctx), ctx)?.target;
};

describe('quotation marks in pairs', () => {
  it('matches marks as brackets, straight ones by the text around them', () => {
    expect(quotePairs('"a "b" c"')).toEqual([{ open: 0, close: 8, depth: 0 }, { open: 3, close: 5, depth: 1 }]);
    expect(quotePairs('„a“ and “b”')?.map((p) => p.depth)).toEqual([0, 0]);
    expect(quotePairs('"a" "b"')?.map((p) => p.depth)).toEqual([0, 0]);
    expect(quotePairs('a 5" pipe')).toBeUndefined();
    expect(quotePairs('«a')).toBeUndefined();
    // Stray marks of a damaged translation do not make a pair.
    expect(quotePairs('Слово Йди!" каже. Вони..."')).toBeUndefined();
    expect(quotePairs('каже: Йди!""')).toBeUndefined();
    expect(quotePairs('каже: Йди!«»')).toBeUndefined();
    expect(quotePairs('Слово Йди!« каже. Вони...»')).toBeUndefined();
  });

  it('gives a quotation inside another one marks of its own', () => {
    expect(styleQuotes('"Він сказав "йди""', '«»')).toBe('«Він сказав „йди“»');
    expect(styleQuotes('«Він сказав «йди»»', '«»')).toBe('«Він сказав „йди“»');
    expect(styleQuotes('«Він сказав „йди“»', '«»')).toBe('«Він сказав „йди“»');
    expect(styleQuotes('[[col:red]]"так"[[/col]]', '«»')).toBe('[[col:red]]«так»[[/col]]');
  });
});

describe('quotation marks the translation lost', () => {
  it('puts them back around the whole text, and keeps a full stop outside when the original has it there', () => {
    expect(fixed('"Behind every great man."', 'За кожним великим чоловіком.')).toBe('«За кожним великим чоловіком.»');
    expect(fixed('"Go".', 'Йди.')).toBe('«Йди».');
    expect(fixed(' "Go" ', ' Йди ')).toBe(' «Йди» ');
    expect(fixed('[[i]]"Go"[[/i]]', '[[i]]Йди[[/i]]')).toBe('[[i]]«Йди»[[/i]]');
  });

  it('works by lines, so the author under a quotation stays outside', () => {
    expect(fixed('"Go!"\\n\\nCaesar', 'Йди!\\n\\nЦезар')).toBe('«Йди!»\\n\\nЦезар');
    expect(fixed('"One\\nTwo"', 'Один\\nДва')).toBe('«Один\\nДва»');
    // Two backslashes, as some game texts have it.
    expect(fixed('"Go!"\\\\n\\\\nCaesar', 'Йди!\\\\n\\\\nЦезар')).toBe('«Йди!»\\\\n\\\\nЦезар');
    // The lines do not correspond: no guess.
    expect(fixed('"Go!"\\nCaesar', 'Йди! Цезар')).toBeUndefined();
  });

  it('turns marks already inside into inner ones', () => {
    expect(fixed('"He said "go""', 'Він сказав «йди»')).toBe('«Він сказав „йди“»');
  });

  it('reports a mark in the middle but does not guess its place', () => {
    expect(found('He said "go" now', 'Він сказав йди')).toEqual([['quotes-missing', { expected: 1, found: 0, marks: '«»' }]]);
    expect(fixed('He said "go" now', 'Він сказав йди')).toBeUndefined();
    expect(restoreQuotes('"A" and "B"', 'А і Б', '«»')).toBeUndefined();
  });

  it('is quiet when the marks are there, in the marks of the style', () => {
    expect(found('He said "go"', 'Він сказав «йди»')).toEqual([]);
    expect(found('"He said "go""', '«Він сказав „йди“»')).toEqual([]);
    expect(found('"He said "go""', '«Він сказав «йди»»')).toEqual([['quotes', { found: '« »', expected: '„“' }]]);
    // As before: the finding of the outer marks keeps its parameters, so accepted ones stay accepted.
    expect(found('He said "go"', 'Він сказав „йди“')).toEqual([['quotes', { found: '„ “', expected: '«»' }]]);
  });

  it('marks the lost quotation marks in the original', () => {
    const u = unit('He said "go"', 'Він сказав йди');
    expect(issueMarks(u, checkUnit(u, ctx)).source.map((m) => m.start)).toEqual([8, 11]);
  });

  it('says nothing for a language without a quote style', () => {
    expect(checkUnit(unit('"Go"', 'Geh'), qaContext({ targetLang: 'xx' })).filter((i) => i.rule.startsWith('quotes'))).toEqual([]);
  });
});
