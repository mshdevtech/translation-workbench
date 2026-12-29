// What the QA view shows: a group of findings, or one type of finding (a rule) inside a group.
import { isLanguageRule, type QaIssue, type Severity } from '@tw/core';

export const QA_GROUPS = ['qa-error', 'qa-language', 'qa-warning', 'qa-accepted'] as const;
export type QaGroup = (typeof QA_GROUPS)[number];

/** The rule of a `rule:<id>` filter. */
export const ruleOf = (filter: string): string | undefined => (filter.startsWith('rule:') ? filter.slice(5) : undefined);

/** `language` can be passed in, to look the rule up once for many rows. */
export function inGroup(group: QaGroup, issue: Pick<QaIssue, 'rule' | 'severity'>, language = isLanguageRule): boolean {
  if (group === 'qa-error') return issue.severity === 'error';
  if (group === 'qa-warning') return issue.severity === 'warning';
  return group === 'qa-language' && language(issue.rule);
}

/** The findings a filter is about. */
export const inFilter = (filter: string, issue: Pick<QaIssue, 'rule' | 'severity'>): boolean =>
  ruleOf(filter) === undefined ? inGroup(filter as QaGroup, issue) : issue.rule === ruleOf(filter);

/** The group a filter is in. For a type it stays the group it was chosen in, when it belongs there. */
export function groupOf(filter: string, last: QaGroup, severityOf: (rule: string) => Severity | undefined): QaGroup {
  const rule = ruleOf(filter);
  if (rule === undefined) return QA_GROUPS.find((g) => g === filter) ?? 'qa-error';
  const severity = severityOf(rule) ?? 'warning';
  return inGroup(last, { rule, severity }) ? last : severity === 'error' ? 'qa-error' : 'qa-warning';
}

export interface TypeCount {
  rule: string;
  severity: Severity;
  language: boolean;
  /** Rows with at least one finding of this type. */
  rows: number;
}

/** Every type of finding with its rows: mistakes of the language first, then by the number of rows. */
export function typeCounts(issues: Iterable<readonly QaIssue[]>): TypeCount[] {
  const types = new Map<string, TypeCount>();
  for (const row of issues) {
    const seen = new Set<string>();
    for (const { rule, severity } of row) {
      if (seen.has(rule)) continue;
      seen.add(rule);
      const type = types.get(rule);
      if (type) type.rows++;
      else types.set(rule, { rule, severity, language: isLanguageRule(rule), rows: 1 });
    }
  }
  return [...types.values()].sort((a, b) => Number(b.language) - Number(a.language) || b.rows - a.rows || (a.rule < b.rule ? -1 : 1));
}
