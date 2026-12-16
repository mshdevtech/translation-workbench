// Global queue (§8): rows from all files, filtered by status, flag or QA result, grouped by
// identical source (normalized as for grouping in §6 step 4), with full-text search across the
// project. Choosing a group lists its rows; a target can be edited here, or opened in its file.
import { normalizeForMatch, type Project, qaKey, type Unit } from '@tw/core';
import type { ColDef, GridApi } from 'ag-grid-community';
import { AgGridReact } from 'ag-grid-react';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { PanelHelp, Tip, useI18n } from '../i18n/index.tsx';
import { useStore } from '../store.ts';
import { agLocaleText } from './agLocale.ts';
import { GlossaryText, glossaryHits, QaCounts, useGlossary } from './cells.tsx';
import { ColumnsButton, ColumnsMenu, useHiddenColumns, useUnitColumns, withHidden } from './columns.tsx';
import { useRowMenu } from './RowMenu.tsx';
import { FILTERS, filterHelp, filterLabel } from './filters.ts';
import { gridTheme } from './Grid.tsx';

interface Group {
  id: string;
  source: string;
  units: Unit[];
  targets: number;
  target: string;
}

function GroupSourceCell({ data }: { data?: Group }) {
  const glossary = useGlossary();
  if (!data) return null;
  return <GlossaryText text={data.source} hits={glossaryHits(glossary, { source: data.source, target: '' }).source} side="source" />;
}

function GroupQaCell({ data }: { data?: Group }) {
  const qa = useStore((s) => s.qa);
  const issues = useMemo(() => (data ? data.units.flatMap((u) => qa?.issues.get(qaKey(u.file, u.key)) ?? []) : []), [data, qa]);
  return <QaCounts issues={issues} />;
}

export function QueuePanel({
  project,
  filter,
  onFilter,
  onOpen,
  onClose,
}: {
  project: Project;
  filter: string;
  onFilter: (f: string) => void;
  onOpen: (file: string, key: string) => void;
  onClose: () => void;
}) {
  const { t, n, lang } = useI18n();
  const qa = useStore((s) => s.qa);
  const qaOf = useStore((s) => s.qaOf);
  const version = useStore((s) => s.version);
  const changed = useStore((s) => s.changed);
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search.trim().toLocaleLowerCase());
  const [groupId, setGroupId] = useState<string | undefined>();
  const localeText = useMemo(() => agLocaleText(t), [t]);

  const counts = useMemo(() => {
    const out: Record<string, number> = {};
    for (const id of Object.keys(FILTERS)) out[id] = 0;
    for (const f of project.files) {
      for (const u of f.units) {
        const issues = qaOf(f.path, u.key);
        for (const [id, test] of Object.entries(FILTERS)) if (test(u, issues)) out[id]!++;
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, version, qa]);

  const groups = useMemo(() => {
    const test = FILTERS[filter] ?? FILTERS.all!;
    const byKey = new Map<string, Group>();
    for (const f of project.files) {
      for (const u of f.units) {
        if (!test(u, qaOf(f.path, u.key))) continue;
        if (query && !(u.source.toLocaleLowerCase().includes(query) || u.target.toLocaleLowerCase().includes(query) || u.key.toLocaleLowerCase().includes(query))) continue;
        const k = normalizeForMatch(u.source);
        let g = byKey.get(k);
        if (!g) byKey.set(k, (g = { id: k, source: u.source, units: [], targets: 0, target: '' }));
        g.units.push(u);
      }
    }
    const list = [...byKey.values()];
    for (const g of list) {
      const targets = new Set(g.units.map((u) => u.target).filter((x) => x !== ''));
      g.targets = targets.size;
      g.target = [...targets][0] ?? '';
    }
    return list.sort((a, b) => b.units.length - a.units.length || (a.source < b.source ? -1 : a.source > b.source ? 1 : 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, filter, query, version, qa]);

  const group = groups.find((g) => g.id === groupId) ?? groups[0];
  const rows = groups.reduce((s, g) => s + g.units.length, 0);

  const groupColumns = useMemo(
    (): ColDef<Group>[] => [
      { colId: 'source', headerName: t('queue.col.source'), headerTooltip: t('help.queue.col.source'), field: 'source', cellRenderer: GroupSourceCell, flex: 2, minWidth: 220, tooltipField: 'source' },
      { colId: 'rows', headerName: t('queue.col.rows'), headerTooltip: t('help.queue.col.rows'), valueGetter: (p) => p.data?.units.length ?? 0, valueFormatter: (p) => n(p.value as number), width: 90, type: 'numericColumn' },
      { colId: 'targets', headerName: t('queue.col.targets'), headerTooltip: t('help.queue.col.targets'), field: 'targets', valueFormatter: (p) => n(p.value as number), width: 110, type: 'numericColumn' },
      { colId: 'target', headerName: t('queue.col.target'), headerTooltip: t('help.queue.col.target'), field: 'target', flex: 2, minWidth: 200, tooltipField: 'target' },
      { colId: 'qa', headerName: t('grid.col.qa'), headerTooltip: t('help.queue.col.qa'), cellRenderer: GroupQaCell, width: 80, sortable: false, filter: false },
    ],
    [t, n],
  );

  // The row list uses the same columns as the file grid (M7 item 2), so references show here too.
  const root = useStore((s) => s.root) ?? '';
  const allColumns = useUnitColumns({ config: project.config, withFile: true, hasDrafts: false, onEdit: changed });
  const { hidden, toggle } = useHiddenColumns(root, 'queue');
  const memberColumns = useMemo(() => withHidden(allColumns, hidden), [allColumns, hidden]);
  const [columnsAt, setColumnsAt] = useState<{ x: number; y: number } | undefined>();
  const closeColumns = useCallback(() => setColumnsAt(undefined), []);
  const membersApi = useRef<GridApi<Unit> | null>(null);
  const rowMenu = useRowMenu({
    scopeName: 'list',
    scopeRows: () => group?.units ?? [],
    selectedRows: () => membersApi.current?.getSelectedRows() ?? [],
    refresh: () => membersApi.current?.refreshCells({ force: true }),
    onOpen,
  });
  useEffect(() => {
    membersApi.current?.refreshCells({ force: true });
  }, [version]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-2">
        <h2 className="text-sm font-semibold text-slate-900">{t('queue.title')}</h2>
        <PanelHelp text={t('help.queue.panel')} label={t('common.whatIsThis')} />
        <Tip text={t('help.queue.search')}>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('queue.searchPlaceholder')}
            aria-label={t('queue.searchLabel')}
            className="w-72 rounded-md border border-slate-300 px-2.5 py-1 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
          />
        </Tip>
        <label className="flex items-center gap-1.5 text-xs text-slate-600">
          {t('grid.show')}
          <Tip text={`${t('help.queue.filter')} ${filterHelp(t, filter)}`}>
            <select
              value={filter}
              onChange={(e) => {
                onFilter(e.target.value);
                setGroupId(undefined);
              }}
              aria-label={t('grid.filterLabel')}
              className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            >
              {Object.keys(FILTERS).map((id) => (
                <option key={id} value={id} disabled={id !== 'all' && counts[id] === 0 && id !== filter}>
                  {t('grid.filterOption', { name: filterLabel(t, id), count: n(counts[id] ?? 0) })}
                </option>
              ))}
            </select>
          </Tip>
        </label>
        <span className="text-xs text-slate-500" role="status">
          {t('queue.summary', { count: groups.length, rows })}
        </span>
        <span className="ml-auto">
          <Tip text={t('help.common.backToGrid')} align="end">
            <button type="button" onClick={onClose} className="text-sm text-slate-600 underline">
              {t('common.backToGrid')}
            </button>
          </Tip>
        </span>
      </div>
      <div className="min-h-0 flex-[3]">
        <AgGridReact<Group>
          key={`groups-${lang}`}
          theme={gridTheme}
          localeText={localeText}
          rowData={groups}
          columnDefs={groupColumns}
          getRowId={(p) => p.data.id}
          defaultColDef={{ resizable: true, sortable: true }}
          rowSelection={{ mode: 'singleRow', checkboxes: false, enableClickSelection: true }}
          onRowClicked={(e) => e.data && setGroupId(e.data.id)}
          onCellFocused={(e) => {
            const row = e.rowIndex === null || e.rowIndex === undefined ? undefined : e.api.getDisplayedRowAtIndex(e.rowIndex);
            if (row?.data) setGroupId(row.data.id);
          }}
          tooltipShowDelay={600}
        />
      </div>
      <section aria-label={t('queue.membersLabel')} className="flex min-h-0 flex-[2] flex-col border-t border-slate-200">
        <h3 className="flex items-center gap-1.5 bg-slate-50 px-4 py-1 text-[11px] font-medium uppercase tracking-wide text-slate-500">
          {group ? t('queue.members', { count: group.units.length }) : t('queue.noGroup')}
          <PanelHelp text={t('help.queue.members')} label={t('common.whatIsThis')} />
          <span className="ml-auto normal-case tracking-normal">
            <ColumnsButton onOpen={setColumnsAt} />
          </span>
        </h3>
        <div
          className="min-h-0 flex-1"
          onContextMenu={(e) => {
            if (!(e.target as HTMLElement).closest('.ag-header')) return;
            e.preventDefault();
            setColumnsAt({ x: e.clientX, y: e.clientY });
          }}
        >
          <AgGridReact<Unit>
            key={`members-${lang}`}
            theme={gridTheme}
            localeText={localeText}
            rowData={group?.units ?? []}
            columnDefs={memberColumns}
            getRowId={(p) => `${p.data.file}\u0000${p.data.key}`}
            defaultColDef={{ resizable: true, sortable: true }}
            context={{ onOpen, t }}
            stopEditingWhenCellsLoseFocus
            enterNavigatesVerticallyAfterEdit
            tooltipShowDelay={600}
            onCellValueChanged={(e) => e.api.refreshCells({ rowNodes: [e.node], force: true })}
            onGridReady={(e) => (membersApi.current = e.api)}
            rowSelection={{ mode: 'multiRow', checkboxes: true, headerCheckbox: true, enableClickSelection: false }}
            preventDefaultOnContextMenu
            onCellContextMenu={rowMenu.onCellContextMenu}
          />
        </div>
      </section>
      {columnsAt && <ColumnsMenu columns={allColumns} hidden={hidden} onToggle={toggle} at={columnsAt} onClose={closeColumns} />}
      {rowMenu.element}
    </div>
  );
}
