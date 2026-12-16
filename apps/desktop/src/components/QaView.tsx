// The QA view (§8 "Navigation and layout", M7 item 6): every row with a QA finding, across files,
// with the same columns as the file grid, so the reference and base columns show where a
// translation comes from. Hover the Quality cell for the rule and the fix; right-click for fixes.
import { type Project, type Unit } from '@tw/core';
import type { GridApi } from 'ag-grid-community';
import { AgGridReact } from 'ag-grid-react';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { PanelHelp, Tip, useI18n } from '../i18n/index.tsx';
import { useStore } from '../store.ts';
import { agLocaleText } from './agLocale.ts';
import { ColumnsButton, ColumnsMenu, useHiddenColumns, useUnitColumns, withHidden } from './columns.tsx';
import { gridTheme } from './Grid.tsx';
import { useRowMenu } from './RowMenu.tsx';

/** qa-error, qa-warning, or rule:<id>. */
export const QA_FILTERS = ['qa-error', 'qa-warning'] as const;

export function QaView({ project, filter, onFilter, onOpen }: { project: Project; filter: string; onFilter: (f: string) => void; onOpen: (file: string, key: string) => void }) {
  const { t, n, lang } = useI18n();
  const qa = useStore((s) => s.qa);
  const version = useStore((s) => s.version);
  const changed = useStore((s) => s.changed);
  const root = useStore((s) => s.root) ?? '';
  const localeText = useMemo(() => agLocaleText(t), [t]);
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search);
  const apiRef = useRef<GridApi<Unit> | null>(null);

  const rows = useMemo(() => {
    if (!qa) return [];
    const out: Unit[] = [];
    for (const f of project.files) {
      for (const u of f.units) {
        const issues = qa.issues.get(`${f.path}\u0000${u.key}`);
        if (!issues) continue;
        const pass =
          filter === 'qa-error'
            ? issues.some((i) => i.severity === 'error')
            : filter === 'qa-warning'
              ? issues.some((i) => i.severity === 'warning')
              : filter.startsWith('rule:')
                ? issues.some((i) => i.rule === filter.slice(5))
                : true;
        if (pass) out.push(u);
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, qa, filter, version]);

  const allColumns = useUnitColumns({ config: project.config, withFile: true, hasDrafts: false, onEdit: changed });
  const { hidden, toggle } = useHiddenColumns(root, 'qa');
  const columns = useMemo(() => withHidden(allColumns, hidden), [allColumns, hidden]);
  const [columnsAt, setColumnsAt] = useState<{ x: number; y: number } | undefined>();
  const closeColumns = useCallback(() => setColumnsAt(undefined), []);
  const rowMenu = useRowMenu({
    scopeName: 'list',
    scopeRows: () => {
      const out: Unit[] = [];
      apiRef.current?.forEachNodeAfterFilterAndSort((node) => node.data && out.push(node.data));
      return out;
    },
    selectedRows: () => apiRef.current?.getSelectedRows() ?? [],
    refresh: () => apiRef.current?.refreshCells({ force: true }),
    onOpen,
  });
  useEffect(() => {
    apiRef.current?.refreshCells({ force: true });
  }, [version]);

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
              <option value="qa-warning">{t('qaView.warnings', { count: n(qa?.summary.warningRows ?? 0) })}</option>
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
        <span className="ml-auto">
          <ColumnsButton onOpen={setColumnsAt} />
        </span>
      </div>
      <div
        className="min-h-0 flex-1"
        onContextMenu={(e) => {
          if (!(e.target as HTMLElement).closest('.ag-header')) return;
          e.preventDefault();
          setColumnsAt({ x: e.clientX, y: e.clientY });
        }}
      >
        <AgGridReact<Unit>
          key={`qa-${lang}`}
          theme={gridTheme}
          localeText={localeText}
          rowData={rows}
          columnDefs={columns}
          getRowId={(p) => `${p.data.file}\u0000${p.data.key}`}
          defaultColDef={{ resizable: true, sortable: true, filter: true }}
          quickFilterText={query}
          context={{ onOpen, t }}
          stopEditingWhenCellsLoseFocus
          enterNavigatesVerticallyAfterEdit
          tooltipShowDelay={400}
          tooltipInteraction
          onGridReady={(e) => (apiRef.current = e.api)}
          onCellValueChanged={(e) => e.api.refreshCells({ rowNodes: [e.node], force: true })}
          rowSelection={{ mode: 'multiRow', checkboxes: true, headerCheckbox: true, selectAll: 'filtered', enableClickSelection: false }}
          preventDefaultOnContextMenu
          onCellContextMenu={rowMenu.onCellContextMenu}
        />
      </div>
      {columnsAt && <ColumnsMenu columns={allColumns} hidden={hidden} onToggle={toggle} at={columnsAt} onClose={closeColumns} />}
      {rowMenu.element}
    </div>
  );
}
