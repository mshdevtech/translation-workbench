// Row filters shared by the Files grid and the Global queue (§8, §10 review queue, §9 QA).
// A filter is a status, a group defined by the review state or a flag, or a QA result.
// Names come from filter.<id> and help from help.filter.<id> (statuses: status.* and help.status.*).
import { hasAcceptedIssues, needsTranslation, type QaIssue, skipReason, STATUSES, type Unit } from '@tw/core';
import type { Params } from '../i18n/index.tsx';
import { shownStatus } from '../logic/files.ts';
import { renamedFrom } from './DiffPanel.tsx';

export const isFuzzyFlag = (f: string) => f === 'fuzzy' || f.startsWith('fuzzy:');

export type RowFilter = (u: Unit, issues: readonly QaIssue[]) => boolean;

export const FILTERS: Record<string, RowFilter> = {
  all: () => true,
  queue: (u) => u.status === 'needs-review',
  'qa-error': (_u, i) => i.some((x) => x.severity === 'error'),
  'qa-warning': (_u, i) => i.some((x) => x.severity === 'warning'),
  'qa-accepted': (u) => hasAcceptedIssues(u),
  glossary: (_u, i) => i.some((x) => x.rule === 'glossary'),
  draft: (u) => needsTranslation(u) && !!u.mt.deepl,
  changed: (u) => u.prevSource !== '' && !u.flags.includes('source-whitespace'),
  renamed: (u) => renamedFrom(u) !== undefined,
  whitespace: (u) => u.flags.includes('source-whitespace'),
  bulk: (u) => u.flags.includes('bulk-replace'),
  fuzzy: (u) => u.flags.some(isFuzzyFlag),
  choose: (u) => u.flags.includes('choose'),
  keep: (u) => shownStatus(u) === 'kept',
  skipped: (u) => skipReason(u) !== undefined,
  ...Object.fromEntries(STATUSES.map((s): [string, RowFilter] => [s, (u) => shownStatus(u) === s])),
  // Rows kept as they are, and placeholders, are not waiting for a translation.
  untranslated: (u) => needsTranslation(u),
};

type T = (key: string, params?: Params) => string;
const isStatus = (id: string) => (STATUSES as readonly string[]).includes(id);

/** The filter's name in the interface language. */
export function filterLabel(t: T, id: string): string {
  return isStatus(id) ? t('filter.status', { status: t(`status.${id}`) }) : t(`filter.${id}`);
}

/** What the filter shows: help for the filter select (a native option cannot show a popup). */
export function filterHelp(t: T, id: string): string {
  return isStatus(id) ? t(`help.status.${id}`) : t(`help.filter.${id}`);
}
