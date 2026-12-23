import { describe, expect, it } from 'vitest';
import { checkUnit, editTarget, parseStyleYaml, qaContext, reviewRow, reviewSummary, unacceptIssues, type Unit } from '../src/index.ts';

const ctx = qaContext({ targetLang: 'uk', style: parseStyleYaml('{}', { rules: [], packs: [] }) });
const unit = (source: string, target: string, more: Partial<Unit> = {}): Unit => ({
  key: 'k', file: 'f', source, target, status: 'inherited', refs: {}, bases: {}, mt: {}, origin: 'base:uk', sourceHash: '', prevSource: '', flags: [], note: '', extra: {}, ...more,
});
const rules = (u: Unit) => checkUnit(u, ctx).map((i) => i.rule);

describe('marking a row reviewed', () => {
  it('accepts its warnings and keeps its errors', () => {
    const u = unit('Wait for %n men', 'Чекай...  в залежності від');
    expect(rules(u)).toEqual(['placeholder-count', 'space-double', 'forbidden', 'ellipsis']);
    const r = reviewRow(u, ctx);
    expect(r.status).toBe('reviewed');
    expect(rules(r)).toEqual(['placeholder-count']);
    expect(u.flags).toEqual([]);
    expect(rules(unacceptIssues(r))).toHaveLength(4);
  });
  it('asks again for a new finding or a changed original', () => {
    const r = reviewRow(unit('Wait', 'Чекай...'), ctx);
    expect(rules(r)).toEqual([]);
    expect(rules(editTarget(r, 'Чекай...  тут'))).toEqual(['space-double']);
    expect(rules({ ...r, source: 'Wait here' })).toEqual(['ellipsis']);
  });
  it('accepts what is left on a row that was reviewed before, and clears review of a changed one', () => {
    expect(rules(reviewRow(unit('Wait', 'Чекай...', { status: 'reviewed' }), ctx))).toEqual([]);
    const r = reviewRow(unit('Wait', 'Чекай...', { status: 'needs-review', prevSource: 'Stay' }), ctx);
    expect([r.status, r.prevSource, rules(r)]).toEqual(['reviewed', '', []]);
  });
  it('leaves an untranslated row alone', () => {
    const u = unit('Wait', '', { status: 'untranslated' });
    expect(reviewRow(u, ctx)).toMatchObject({ target: '', status: 'untranslated', flags: [] });
  });
  it('counts what a bulk review would accept', () => {
    const rows = [unit('Wait for %n', 'Чекай...'), unit('Text', 'в залежності від'), unit('Iron', 'Залізо')];
    expect(reviewSummary(rows, ctx)).toEqual({ rows: 3, warnings: 2, language: 1, errorRows: 1 });
  });
});
