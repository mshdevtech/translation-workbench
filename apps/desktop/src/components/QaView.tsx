// The QA view (§8 "Navigation and layout", M7 item 6): every row with a QA finding, across files,
// with the same columns as the file grid, so the reference and base columns show where a
// translation comes from. Hover the Quality cell for the rule and the fix; right-click for fixes.
import { hasAcceptedIssues, isLanguageRule, type Project, type Unit } from '@tw/core';
import type { GridApi } from 'ag-grid-community';
import { useDeferredValue, useMemo, useRef, useState } from 'react';
import { PanelHelp, Tip, useI18n } from '../i18n/index.tsx';
import { useStore } from '../store.ts';
import { useUnitGrid } from './UnitGrid.tsx';

/** qa-error, qa-language (wrong letters and words), qa-warning, qa-accepted (findings the user accepted), or rule:<id>. */
export const QA_FILTERS = ['qa-error', 'qa-language', 'qa-warning', 'qa-accepted'] as const;

export function QaView({
  project,
  filter,
  onFilter,
  onOpen,
  onFixAll,
}: {
  project: Project;
  filter: string;
  onFilter: (f: string) => void;
  onOpen: (file: string, key: string) => void;
  onFixAll: (rows: Unit[]) => void;
}) {
  const { t, n } = useI18n();
  const qa = useStore((s) => s.qa);
  const version = useStore((s) => s.version);
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search);
  const apiRef = useRef<GridApi<Unit> | null>(null);

  const rows = useMemo(() => {
    if (!qa) return [];
    const out: Unit[] = [];
    // Real mistakes of the language come before advice on typography, which is far more numerous.
    const first: Unit[] = [];
    for (const f of project.files) {
      for (const u of f.units) {
        if (filter === 'qa-accepted') {
          if (hasAcceptedIssues(u)) out.push(u);
          continue;
        }
        const issues = qa.issues.get(`${f.path}\u0000${u.key}`);
        if (!issues) continue;
        const pass =
          filter === 'qa-error'
            ? issues.some((i) => i.severity === 'error')
            : filter === 'qa-language'
              ? issues.some((i) => isLanguageRule(i.rule))
              : filter === 'qa-warning'
                ? issues.some((i) => i.severity === 'warning')
                : filter.startsWith('rule:')
                  ? issues.some((i) => i.rule === filter.slice(5))
                  : true;
        if (pass) (filter === 'qa-warning' && issues.some((i) => isLanguageRule(i.rule)) ? first : out).push(u);
      }
    }
    return [...first, ...out];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, qa, filter, version]);

  const acceptedRows = useMemo(
    () => project.files.reduce((s, f) => s + f.units.filter(hasAcceptedIssues).length, 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project, version],
  );

  const unitGrid = useUnitGrid({
    view: 'qa',
    rows,
    config: project.config,
    withFile: true,
    apiRef,
    scopeName: 'list',
    scopeRows: () => {
      const out: Unit[] = [];
      apiRef.current?.forEachNodeAfterFilterAndSort((node) => node.data && out.push(node.data));
      return out;
    },
    onOpen,
    onFixAll,
    quickFilterText: query,
  });

  const byRule = Object.entries(qa?.summary.byRule ?? {}).sort((a, b) => b[1] - a[1]);
  // The chosen rule stays in the list after its last finding is fixed (showing 0).
  if (filter.startsWith('rule:') && !byRule.some(([r]) => r === filter.slice(5))) byRule.push([filter.slice(5), 0]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-2">
        <h2 className="text-sm font-semibold text-slate-900">{t('qaView.title')}</h2>
        <PanelHelp text={t('help.qaView.panel')} label={t('common.whatIsThis')} />
        <Tip text={t('help.qaView.search')}>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('qaView.searchPlaceholder')}
            aria-label={t('qaView.searchLabel')}
            className="w-64 rounded-md border border-slate-300 px-2.5 py-1 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
          />
        </Tip>
        <label className="flex items-center gap-1.5 text-xs text-slate-600">
          {t('grid.show')}
          <Tip text={t('help.qaView.filter')}>
            <select
              value={filter}
              onChange={(e) => onFilter(e.target.value)}
              aria-label={t('qaView.filterLabel')}
              className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            >
              <option value="qa-error">{t('qaView.errors', { count: n(qa?.summary.errorRows ?? 0) })}</option>
              <option value="qa-language">{t('qaView.language', { count: n(qa?.summary.languageRows ?? 0) })}</option>
              <option value="qa-warning">{t('qaView.warnings', { count: n(qa?.summary.warningRows ?? 0) })}</option>
              <option value="qa-accepted">{t('qaView.accepted', { count: n(acceptedRows) })}</option>
              {byRule.map(([rule, count]) => (
                <option key={rule} value={`rule:${rule}`}>
                  {t('qaView.rule', { rule: t(`qa.rule.${rule}`), count: n(count) })}
                </option>
              ))}
            </select>
          </Tip>
        </label>
        <span className="text-xs text-slate-500" role="status">
          {t('qaView.summary', { count: n(rows.length) })}
        </span>
        <span className="ml-auto flex items-center gap-2">
          {unitGrid.reviewButton}
          <Tip text={t('help.fixAll.open')}>
            <button
              type="button"
              onClick={() => onFixAll(unitGrid.shownRows())}
              className="rounded-md bg-white px-2 py-1 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50"
            >
              {t('fixAll.button')}
            </button>
          </Tip>
          {unitGrid.columnsButton}
        </span>
      </div>
      {unitGrid.grid}
      {unitGrid.overlays}
    </div>
  );
}
