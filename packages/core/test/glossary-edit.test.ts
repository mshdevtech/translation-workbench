import { describe, expect, it } from 'vitest';
import { editGlossary, Glossary, parseGlossary, renderingCandidates } from '../src/glossary.ts';
import { qaContext } from '../src/qa.ts';
import { scopeFilter } from '../src/replace.ts';
import type { Unit } from '../src/model.ts';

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

describe('terms of a reference', () => {
  const languages = { source: 'en', reference: [{ id: 'ru', lang: 'ru' }, { id: 'old', lang: 'RU' }] };
  const text = 'source\ttarget\tnote\tlang\nGovernor\tНамісник\t\t\nНаместник\tНамісник\t\tru\nChief\tВождь\t\ten\n';
  const g = new Glossary(parseGlossary(text), languages);
  const [governor, ru, chief] = g.entries as [(typeof g.entries)[0], (typeof g.entries)[0], (typeof g.entries)[0]];

  it('adds the lang column when a term needs it, keeps it, and clears it', () => {
    const first = 'source\ttarget\tnote\nA\tБ\t\n';
    const added = editGlossary(first, { entry: { source: 'А', target: 'Б', note: '', lang: 'ru' } });
    expect(added).toBe('source\ttarget\tnote\tlang\nA\tБ\t\nА\tБ\t\tru\n');
    expect(parseGlossary(added).map((e) => e.lang)).toEqual([undefined, 'ru']);
    expect(editGlossary(added, { line: 3, entry: { source: 'А', target: 'В', note: '' } })).toContain('А\tВ\t\tru');
    expect(editGlossary(added, { line: 3, entry: { source: 'А', target: 'В', note: '', lang: '' } })).toContain('А\tВ\t\t\n');
    expect(editGlossary(first, { entry: { source: 'C', target: 'Д', note: '', lang: '' } })).not.toContain('lang');
  });

  it('allows the same word once for each language', () => {
    const t = 'source\ttarget\tlang\nBan\tБан\t\nBan\tБан\tru\n';
    expect(parseGlossary(t)).toHaveLength(2);
    expect(() => parseGlossary(`${t}ban\tБан\tRU\n`)).toThrow(/already on line 3/);
  });

  it('looks for them in the references in their language only, with other endings', () => {
    expect(g.entriesIn({ source: 'He rules', refs: { ru: 'Власть наместника' } })).toEqual([ru]);
    expect(g.entriesIn({ source: 'He rules', refs: { old: 'наместник' } })).toEqual([ru]);
    expect(g.entriesIn({ source: 'Наместник' })).toEqual([]);
    expect(g.entriesIn({ source: 'The governor', refs: { ru: 'Governor' } })).toEqual([governor]);
    expect(g.entriesIn('The chief')).toEqual([chief]);
    expect(g.refHits('ru', 'О наместниках').map((h) => [h.start, h.end])).toEqual([[2, 13]]);
    expect(g.sourceHas(ru, { source: '', refs: { ru: 'наместник' } })).toBe(true);
    expect(g.sourceHas(ru, 'наместник')).toBe(false);
  });

  it('are checked, and limit a replace to their rows', () => {
    const unit = { key: 'k', source: 'He rules', target: 'Влада губернатора', status: 'edited', refs: { ru: 'Власть наместника' } } as unknown as Unit;
    const ctx = qaContext({ targetLang: 'uk', glossary: g.entries, languages });
    expect(ctx.glossary.missing(unit, unit.target)).toEqual([ru]);
    expect(ctx.glossary.missing(unit, 'Влада намісника')).toEqual([]);
    const scope = scopeFilter({ sourceTerm: ru.source, termRefs: g.refsOf(ru)! });
    expect([scope.unit(unit), scope.unit({ ...unit, refs: {} })]).toEqual([true, false]);
    expect(renderingCandidates({ files: [{ units: [unit] }] }, g, ru).map((c) => c.word)).toContain('губернатора');
  });
});
