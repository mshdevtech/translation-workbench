import type { QaIssue } from '@tw/core';
import { describe, expect, it } from 'vitest';
import { groupOf, inFilter, typeCounts } from '../src/logic/qaTypes.ts';

const issue = (rule: string, severity: QaIssue['severity'] = 'warning'): QaIssue => ({ rule, severity, params: {} });
const severityOf = (rule: string) => (rule === 'tag-broken' ? 'error' : 'warning');

describe('types of QA findings', () => {
  it('counts rows, not findings, with the language first', () => {
    const rows = [[issue('dash'), issue('dash')], [issue('dash'), issue('forbidden'), issue('forbidden')], [issue('tag-broken', 'error')]];
    expect(typeCounts(rows).map((x) => [x.rule, x.rows])).toEqual([['forbidden', 1], ['dash', 2], ['tag-broken', 1]]);
  });

  it('keeps the group a type was chosen in, when the type belongs to it', () => {
    expect(groupOf('rule:forbidden', 'qa-language', severityOf)).toBe('qa-language');
    expect(groupOf('rule:forbidden', 'qa-warning', severityOf)).toBe('qa-warning');
    expect(groupOf('rule:dash', 'qa-language', severityOf)).toBe('qa-warning');
    expect(groupOf('rule:tag-broken', 'qa-accepted', severityOf)).toBe('qa-error');
    expect(groupOf('qa-accepted', 'qa-warning', severityOf)).toBe('qa-accepted');
  });

  it('a type takes only its own findings of a row', () => {
    const row = [issue('dash'), issue('forbidden'), issue('tag-broken', 'error')];
    const left = (filter: string) => row.filter((i) => inFilter(filter, i)).map((i) => i.rule);
    expect(left('rule:dash')).toEqual(['dash']);
    expect(left('qa-warning')).toEqual(['dash', 'forbidden']);
    expect(left('qa-language')).toEqual(['forbidden']);
    expect(left('qa-error')).toEqual(['tag-broken']);
  });
});
