import { describe, expect, it } from 'vitest';
import { checkUnit, issueMarks, parseStyleYaml, qaContext, type Unit } from '../src/index.ts';

const ctx = qaContext({ targetLang: 'uk', style: parseStyleYaml('{}', { rules: [], packs: [] }) });
const marks = (source: string, target: string) => {
  const u = { file: 'f', key: 'k', source, target, status: 'edited', flags: [], prevSource: '', refs: {}, bases: {}, mt: {} } as unknown as Unit;
  const m = issueMarks(u, checkUnit(u, ctx));
  return { source: m.source.map((x) => `${x.start}:${source.slice(x.start, x.end)}`), target: m.target.map((x) => `${x.start}:${target.slice(x.start, x.end)}`) };
};

describe('issueMarks: where a finding sits', () => {
  it('marks the code that differs on both sides', () => {
    expect(marks('[[col:green]]Yes[[/col]]', '[[col:red]]Так[[/col]]')).toEqual({ source: ['0:[[col:green]]'], target: ['0:[[col:red]]'] });
  });
  it('marks the missing pair, not another one with the same closing code', () => {
    const src = '[[b:1]]one[[/b]] [[b:2]]two[[/b]] [[b:3]]six[[/b]]';
    expect(marks(src, '[[b:1]]раз[[/b]] два [[b:3]]три[[/b]]')).toEqual({ source: ['17:[[b:2]]', '27:[[/b]]'], target: [] });
  });
  it('marks a code that moved on both sides', () => {
    expect(marks('%n of %d', '%d із %n')).toEqual({ source: ['0:%n'], target: ['6:%n'] });
  });
  it('marks as many line breaks as are missing or too many', () => {
    expect(marks('One\\nTwo\\nSix', 'Раз\\nДва').source).toHaveLength(1);
    expect(marks('One Two', 'Раз\\nДва')).toEqual({ source: [], target: ['3:\\n'] });
  });
  it('marks words, letters and spaces in the translation', () => {
    expect(marks('Depends', 'В залежності від').target).toEqual(['0:В залежності від']);
    expect(marks('Capture', 'завоюванняl').target).toEqual(['0:завоюванняl']);
    expect(marks('Iron men', 'Залізні  люди').target).toEqual(['7:  ']);
    expect(marks('Iron — men', 'Залізні - люди-воїни').target).toEqual(['8:-']);
  });
  it('says which finding each mark belongs to', () => {
    const u = { file: 'f', key: 'k', source: 'Iron men', target: 'Залізні  люди...', status: 'edited', flags: [] } as unknown as Unit;
    const issues = checkUnit(u, ctx);
    expect(issueMarks(u, issues).target.map((m) => issues[m.issue]!.rule)).toEqual(['space-double', 'ellipsis']);
  });
  it('gives nothing for a row without findings', () => {
    expect(marks('Iron men', 'Залізні люди')).toEqual({ source: [], target: [] });
  });
});
