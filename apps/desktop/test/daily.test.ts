import type { ProjectFile, Unit } from '@tw/core';
import { describe, expect, it } from 'vitest';
import { fileToTranslate } from '../src/logic/files.ts';
import { termFrom } from '../src/logic/term.ts';

const unit = (over: Partial<Unit>): Unit => ({ file: 'a', key: 'k', source: 'Text', target: '', status: 'untranslated', refs: {}, bases: {}, mt: {}, flags: [], prevSource: '', ...over }) as Unit;
const file = (path: string, units: Unit[], adapter = 'loc') => ({ path, units, adapter: { id: adapter } }) as unknown as ProjectFile;

describe('the file opened for "to translate"', () => {
  const done = file('a', [unit({ target: 'Текст', status: 'edited' })]);
  const lua = file('b.lua', [unit({})], 'lua');
  const kept = file('c', [unit({ flags: ['keep-as-is'] })]);
  const open = file('d', [unit({})]);
  const later = file('e', [unit({})]);
  const all = [done, lua, kept, open, later];
  it('stays on a file that has rows left', () => expect(fileToTranslate(all, 'text', 'e')).toBe('e'));
  it('goes to the first one of the kind otherwise', () => {
    expect(fileToTranslate(all, 'text', 'a')).toBe('d');
    expect(fileToTranslate(all, 'text', 'b.lua')).toBe('d');
    expect(fileToTranslate(all, 'lua', 'd')).toBe('b.lua');
  });
  it('is none when everything is translated', () => expect(fileToTranslate([done, kept], 'text', 'a')).toBeUndefined());
});

describe('termFrom', () => {
  it('takes the selected words first', () => expect(termFrom('Holy Roman Empire', ' Roman\nEmpire ')).toBe('Roman Empire'));
  it('takes a short text whole', () => expect(termFrom(' Feudal Knights ')).toBe('Feudal Knights'));
  it('leaves sentences, line breaks and codes out', () => {
    expect(termFrom('This is a long sentence that nobody would call a term.')).toBe('');
    expect(termFrom('One\\nTwo')).toBe('');
    expect(termFrom('[[col:red]]Red[[/col]]')).toBe('');
    expect(termFrom('%s wins')).toBe('');
  });
});
