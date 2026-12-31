import { describe, expect, it } from 'vitest';
import { formsOf, inflectLike, packFor } from '../src/index.ts';

const uk = packFor('uk', { rules: {}, forbidden: [] } as never)!.inflection!;
const pick = (word: string, list: string) => list.split(' ').filter(formsOf(word, uk));

describe('forms of a word', () => {
  it('tells the forms of a noun from its relatives', () => {
    expect(pick('найм', 'найм Найму наймом наймі наймів наймами найманці найманий наймит наймати найменший найкращий')).toEqual(['найм', 'Найму', 'наймом', 'наймі', 'наймів', 'наймами']);
    expect(pick('найму', 'найм наймами найманці')).toEqual(['найм', 'наймами']);
    expect(pick('князь', 'князя князем князівство княжий князі')).toEqual(['князя', 'князем', 'князі']);
    expect(pick('армія', 'армію армією армій армійський')).toEqual(['армію', 'армією', 'армій']);
    expect(pick('завдання', 'завданням завдань завданнях завдати')).toEqual(['завданням', 'завдань', 'завданнях']);
  });

  it('knows vowel changes, adjectives and verbs', () => {
    expect(pick('набір', 'набору наборами набори набрати набірний')).toEqual(['набору', 'наборами', 'набори']);
    expect(pick('стрілець', 'стрільця стрілець стрільцями стрілецький')).toEqual(['стрільця', 'стрілець', 'стрільцями']);
    expect(pick('важкий', 'важка важкого важкими важко важкість')).toEqual(['важка', 'важкого', 'важкими']);
    expect(pick('наймати', 'наймає наймають наймав найманець найматися')).toEqual(['наймає', 'наймають', 'наймав']);
  });

  it('without a pack takes the word with up to two more characters', () => {
    expect("chief chiefs chief's chiefdom chieftain chie".split(' ').filter(formsOf('Chief', undefined))).toEqual(['chief', 'chiefs', "chief's"]);
    expect(formsOf(' ', undefined)('a')).toBe(false);
  });
});

describe('the replacement in the same form', () => {
  it('prefers a form the project has, then puts one together', () => {
    expect(inflectLike('найм', 'найму', 'набір', ['набір', 'набору', 'наборами'], uk)).toBe('набору');
    expect(inflectLike('найм', 'наймами', 'набір', ['набору', 'наборами'], uk)).toBe('наборами');
    expect(inflectLike('вождь', 'вождем', 'князь', [], uk)).toBe('князем');
    expect(inflectLike('найм', 'найм', 'Набір', [], uk)).toBe('Набір');
  });
  it('allows for hard and soft endings and for the vowel of the base', () => {
    expect(inflectLike('лицар', 'лицаря', 'вершник', ['вершника'], uk)).toBe('вершника');
    expect(inflectLike('казарма', 'казармами', 'стайня', ['стайнями'], uk)).toBe('стайнями');
    expect(inflectLike('казарма', 'казармами', 'стайня', [], uk)).toBe('');
    expect(inflectLike('найм', 'наймі', 'набір', ['набору'], uk)).toBe('наборі');
  });
  it('stays empty when the words do not inflect alike', () => {
    expect(inflectLike('найм', 'найму', 'вербування', [], uk)).toBe('');
    expect(inflectLike('найм', 'найму', ' ', [], uk)).toBe('');
    expect(inflectLike('найм', 'найму', 'набір', [], uk)).toBe('');
  });
});
