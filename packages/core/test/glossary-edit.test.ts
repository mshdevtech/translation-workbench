import { describe, expect, it } from 'vitest';
import { editGlossary, parseGlossary } from '../src/glossary.ts';

const file = '# my terms\nnote\tsource\ttarget\tby\nx\tChief\tВождь\tAnn\n\n# end\n';

describe('editing glossary.tsv', () => {
  it('changes one line and keeps comments, column order and other columns', () => {
    expect(editGlossary(file, { line: 3, entry: { source: 'Chief', target: 'Отаман', note: 'y' } })).toBe('# my terms\nnote\tsource\ttarget\tby\ny\tChief\tОтаман\tAnn\n\n# end\n');
    expect(editGlossary(file, { entry: { source: ' War\tband ', target: 'Загін', note: '' } })).toBe(`${file}\tWar band\tЗагін\t\n`);
    expect(editGlossary(file, { remove: 3 })).toBe('# my terms\nnote\tsource\ttarget\tby\n\n# end\n');
  });

  it('starts a missing file, keeps CRLF, and adds a note column when a note needs it', () => {
    expect(editGlossary('', { entry: { source: 'A', target: 'Б', note: 'c' } })).toBe('source\ttarget\tnote\nA\tБ\tc\n');
    expect(editGlossary('source\ttarget\r\nA\tБ\r\n', { entry: { source: 'C', target: 'Д', note: 'n' } })).toBe('source\ttarget\tnote\r\nA\tБ\r\nC\tД\tn\r\n');
    expect(parseGlossary(editGlossary('', { entry: { source: 'A', target: 'Б', note: '' } }))).toHaveLength(1);
  });

  it('refuses an empty or repeated term, and one that would become a comment', () => {
    expect(() => editGlossary(file, { entry: { source: 'chief', target: 'Б', note: '' } })).toThrow(/already on line 3/);
    expect(() => editGlossary(file, { entry: { source: 'B', target: ' ', note: '' } })).toThrow(/must not be empty/);
    expect(() => editGlossary(file, { entry: { source: '#B', target: 'Б', note: '' } })).toThrow(/start with #/);
  });
});
