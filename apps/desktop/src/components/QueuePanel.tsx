// All rows (§8 "Global queue"): rows from all files, filtered by status, flag or QA result, with
// full-text search across the project. One list, with rows of the same original together; or grouped
// by original, where choosing a group lists its rows below.
import { type Project, qaKey, type Unit } from '@tw/core';
import type { ColDef, GridApi } from 'ag-grid-community';
import { AgGridReact } from 'ag-grid-react';
import { useDeferredValue, useMemo, useRef, useState } from 'react';
import { PanelHelp, Tip, useI18n } from '../i18n/index.tsx';
import { groupBySource, listBySource, type SourceGroup } from '../logic/queue.ts';
import { useStore } from '../store.ts';
import { gridColumns, useGridTips } from '../tooltip.tsx';
import { agLocaleText } from './agLocale.ts';
import { FullText, GlossaryText, glossaryHits, QaCounts, useGlossary } from './cells.tsx';
import { FILTERS, filterHelp, filterLabel } from './filters.ts';
import { gridTheme } from './gridTheme.ts';
import { ResizeHandle } from './ResizeHandle.tsx';
import { useUi } from '../ui.ts';
import { useFindBox, useUnitGrid } from './UnitGrid.tsx';

interface Group extends SourceGroup {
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
  onFixAll,
}: {
  project: Project;
  filter: string;
  onFilter: (f: string) => void;
  onOpen: (file: string, key: string) => void;
  onClose: () => void;
  onFixAll: (rows: Unit[]) => void;
}) {
  const { t, n, lang } = useI18n();
  // Counting and grouping every row of the project waits until the change itself is on the screen.
  const qa = useDeferredValue(useStore((s) => s.qa));
  const qaOf = useStore((s) => s.qaOf);
  const version = useDeferredValue(useStore((s) => s.version));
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

  const grouped = useUi((s) => s.queueGrouped);
  const setGrouped = useUi((s) => s.setQueueGrouped);
  const sources = useMemo(() => {
    const test = FILTERS[filter] ?? FILTERS.all!;
    const units: Unit[] = [];
    for (const f of project.files) {
      for (const u of f.units) {
        if (!test(u, qaOf(f.path, u.key))) continue;
        if (query && !(u.source.toLocaleLowerCase().includes(query) || u.target.toLocaleLowerCase().includes(query) || u.key.toLocaleLowerCase().includes(query))) continue;
        units.push(u);
      }
    }
    return groupBySource(units);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, filter, query, version, qa]);

  const groups = useMemo((): Group[] => {
    if (!grouped) return [];
    const list = sources.map((g) => {
      const targets = new Set(g.units.map((u) => u.target).filter((x) => x !== ''));
      return { ...g, targets: targets.size, target: [...targets][0] ?? '' };
    });
    return list.sort((a, b) => b.units.length - a.units.length || (a.source < b.source ? -1 : a.source > b.source ? 1 : 0));
  }, [grouped, sources]);

  // The same array while the same rows are listed, so an edit does not hand the grid all rows again.
  const listed = useRef<Unit[]>([]);
  const list = useMemo(() => {
    const next = grouped ? [] : listBySource(sources);
    const same = next.length === listed.current.length && next.every((u, i) => u === listed.current[i]);
    return same ? listed.current : (listed.current = next);
  }, [grouped, sources]);

  const group = groups.find((g) => g.id === groupId) ?? groups[0];
  const rows = sources.reduce((s, g) => s + g.units.length, 0);
  const shown = grouped ? (group?.units ?? []) : list;

  const groupColumns = useMemo(
    (): ColDef<Group>[] =>
      gridColumns<Group>([
      {
        colId: 'source',
        headerName: t('queue.col.source'),
        headerTooltip: t('help.queue.col.source'),
        field: 'source',
        cellRenderer: GroupSourceCell,
        flex: 2,
        minWidth: 220,
        tips: { cell: (g, cut) => (cut ? { content: <FullText text={g.source} /> } : undefined) },
      },
      { colId: 'rows', headerName: t('queue.col.rows'), headerTooltip: t('help.queue.col.rows'), valueGetter: (p) => p.data?.units.length ?? 0, valueFormatter: (p) => n(p.value as number), width: 90, type: 'numericColumn' },
      { colId: 'targets', headerName: t('queue.col.targets'), headerTooltip: t('help.queue.col.targets'), field: 'targets', valueFormatter: (p) => n(p.value as number), width: 110, type: 'numericColumn' },
      {
        colId: 'target',
        headerName: t('queue.col.target'),
        headerTooltip: t('help.queue.col.target'),
        field: 'target',
        flex: 2,
        minWidth: 200,
        tips: { cell: (g, cut) => (cut && g.target ? { content: <FullText text={g.target} /> } : undefined) },
      },
      { colId: 'qa', headerName: t('grid.col.qa'), headerTooltip: t('help.queue.col.qa'), cellRenderer: GroupQaCell, width: 80, sortable: false, filter: false },
    ]),
    [t, n],
  );

  // The row list is the same grid as the Translate view (M7 item 2, M8).
  const membersApi = useRef<GridApi<Unit> | null>(null);
  const groupsApi = useRef<GridApi<Group> | null>(null);
  const groupTips = useGridTips(groupsApi);
  const members = useUnitGrid({
    view: 'queue',
    rows: shown,
    config: project.config,
    withFile: true,
    apiRef: membersApi,
    scopeName: 'list',
    scopeRows: () => shown,
    onOpen,
    onFixAll,
    hasDrafts: useMemo(() => project.files.some((f) => f.units.some((u) => u.mt.deepl)), [project, version]),
  });
  const height = useUi((s) => s.widths.members);
  const searchRef = useRef<HTMLInputElement>(null);
  useFindBox(searchRef);

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-2">
        <h2 className="text-sm font-semibold text-slate-900">{t('queue.title')}</h2>
        <PanelHelp text={t('help.queue.panel')} label={t('common.whatIsThis')} />
        <Tip text={t('help.queue.search')}>
          <input
            ref={searchRef}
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
          {grouped ? t('queue.summary', { count: sources.length, rows }) : t('qaView.summary', { count: rows })}
        </span>
        <Tip text={t('help.queue.grouped')}>
          <label className="flex items-center gap-1.5 text-xs text-slate-600">
            <input type="checkbox" checked={grouped} onChange={(e) => setGrouped(e.target.checked)} />
            {t('queue.grouped')}
          </label>
        </Tip>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          {!grouped && members.bulkButtons}
          {!grouped && members.columnsButton}
          <Tip text={t('help.common.backToGrid')} align="end">
            <button type="button" onClick={onClose} className="text-sm text-slate-600 underline">
              {t('common.backToGrid')}
            </button>
          </Tip>
        </span>
      </div>
      {grouped ? (
        <>
          <div className="min-h-0 flex-1" {...groupTips}>
            <AgGridReact<Group>
              key={`groups-${lang}`}
              theme={gridTheme}
              localeText={localeText}
              rowData={groups}
              columnDefs={groupColumns}
              getRowId={(p) => p.data.id}
              defaultColDef={{ resizable: true, sortable: true }}
              rowSelection={{ mode: 'singleRow', checkboxes: false, enableClickSelection: true }}
              onGridReady={(e) => (groupsApi.current = e.api)}
              onRowClicked={(e) => e.data && setGroupId(e.data.id)}
              onCellFocused={(e) => {
                const row = e.rowIndex === null || e.rowIndex === undefined ? undefined : e.api.getDisplayedRowAtIndex(e.rowIndex);
                if (row?.data) setGroupId(row.data.id);
              }}
            />
          </div>
          <ResizeHandle panel="members" axis="y" label={t('panel.resizeMembers')} />
          <section aria-label={t('queue.membersLabel')} style={{ height }} className="flex max-h-[calc(100%-160px)] min-h-0 shrink-0 flex-col border-t border-slate-200">
            <h3 className="flex items-center gap-1.5 bg-slate-50 px-4 py-1 text-[11px] font-medium uppercase tracking-wide text-slate-500">
              {group ? t('queue.members', { count: group.units.length }) : t('queue.noGroup')}
              <PanelHelp text={t('help.queue.members')} label={t('common.whatIsThis')} />
              <span className="ml-auto flex items-center gap-2 normal-case tracking-normal">
                {members.bulkButtons}
                {members.columnsButton}
              </span>
            </h3>
            {members.grid}
          </section>
        </>
      ) : (
        members.grid
      )}
      {members.overlays}
    </div>
  );
}
