// The grid for one file (§8 Files view). Columns: key, source, references, bases, target,
// status, change. Editing goes through core (editTarget, setStatus, acceptRow); the grid only
// displays. A status filter selects the review queue (§10), and the diff panel shows the
// focused row's source change.
import {
  acceptRow,
  editTarget,
  inReview,
  type ProjectConfig,
  type ProjectFile,
  setStatus,
  skipReason,
  STATUSES,
  type Status,
  type Unit,
  useSuggestion,
} from '@tw/core';
import {
  AllCommunityModule,
  type CellValueChangedEvent,
  type ColDef,
  type GridApi,
  type IRowNode,
  ModuleRegistry,
  themeQuartz,
} from 'ag-grid-community';
import { AgGridReact } from 'ag-grid-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store.ts';
import { StatusCell, TargetCell, TextCell } from './cells.tsx';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { DiffPanel, renamedFrom } from './DiffPanel.tsx';
import { TmPanel } from './TmPanel.tsx';

/** Status filter values: a status, or a group defined by the review state. */
export const FILTERS = {
  all: { label: 'All rows', test: () => true },
  queue: { label: 'Review queue', test: (u: Unit) => u.status === 'needs-review' },
  changed: { label: 'Source changed', test: (u: Unit) => u.prevSource !== '' && !u.flags.includes('source-whitespace') },
  renamed: { label: 'Key renamed', test: (u: Unit) => renamedFrom(u) !== undefined },
  whitespace: { label: 'Whitespace-only change', test: (u: Unit) => u.flags.includes('source-whitespace') },
  bulk: { label: 'Changed by find and replace', test: (u: Unit) => u.flags.includes('bulk-replace') },
  fuzzy: { label: 'Fuzzy proposal (autoprepare)', test: (u: Unit) => u.flags.some(isFuzzyFlag) },
  choose: { label: 'Bases disagree (choose)', test: (u: Unit) => u.flags.includes('choose') },
  keep: { label: 'Kept as is', test: (u: Unit) => u.flags.includes('keep-as-is') },
  skipped: { label: 'Skipped by autoprepare', test: (u: Unit) => skipReason(u) !== undefined },
  ...Object.fromEntries(STATUSES.map((s) => [s, { label: `Status: ${s}`, test: (u: Unit) => u.status === s }])),
} as Record<string, { label: string; test: (u: Unit) => boolean }>;

const isFuzzyFlag = (f: string) => f === 'fuzzy' || f.startsWith('fuzzy:');

function changeLabel(u: Unit): string {
  const fz = u.flags.find(isFuzzyFlag);
  if (fz) return `fuzzy ${fz.includes(':') ? `${Math.floor(Number(fz.slice(6)) * 100)}%` : ''}${u.flags.includes('numbers-differ') ? ' #' : ''}`.trim();
  if (u.flags.includes('choose')) return 'choose';
  if (u.flags.includes('keep-as-is')) return 'keep as is';
  if (renamedFrom(u) !== undefined) return 'renamed';
  if (u.flags.includes('source-whitespace')) return 'whitespace';
  if (u.flags.includes('source-changed')) return 'changed (outside)';
  if (u.prevSource !== '') return 'changed';
  return '';
}

ModuleRegistry.registerModules([AllCommunityModule]);

const theme = themeQuartz.withParams({
  fontSize: 13,
  headerFontSize: 12,
  spacing: 6,
  borderColor: '#e2e8f0',
  headerBackgroundColor: '#f8fafc',
  rowHoverColor: '#f1f5f9',
  selectedRowBackgroundColor: '#e0f2fe',
  accentColor: '#2563eb',
});

const MANUAL_STATUSES: Status[] = ['edited', 'reviewed', 'needs-review'];
const HIDDEN_KEY = 'tw.hiddenColumns';

function loadHidden(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}

export function Grid({ file, config, filter, onFilter }: { file: ProjectFile; config: ProjectConfig; filter: string; onFilter: (f: string) => void }) {
  const changed = useStore((s) => s.changed);
  const [search, setSearch] = useState('');
  const [hidden, setHidden] = useState(loadHidden);
  const [focused, setFocused] = useState<Unit | undefined>();
  const [tick, rerender] = useState(0);
  const version = useStore((s) => s.version);
  const acceptMany = useStore((s) => s.acceptMany);
  const keepMany = useStore((s) => s.keepMany);
  const [selectedCount, setSelectedCount] = useState(0);
  const [confirm, setConfirm] = useState<{ what: 'selected' | 'shown'; rows: Unit[] } | undefined>();
  useEffect(() => setFocused(undefined), [file]);
  const searchRef = useRef<HTMLInputElement>(null);
  const filterRef = useRef(filter);
  filterRef.current = filter;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Commit an open editor before this grid goes away (file switch), while its events still work.
  const apiRef = useRef<GridApi<Unit> | null>(null);
  useEffect(() => () => apiRef.current?.stopEditing(false), []);

  const columns = useMemo(() => {
    // Mark the file dirty from the value setter: it runs for every committed value, including a
    // commit during teardown, when AG Grid no longer dispatches cellValueChanged. (Found in the
    // M2 browser check: 3 of 10 edits were exported but never autosaved.)
    const markDirty = () => queueMicrotask(() => changed(file.path));
    const textCol = (id: string, header: string, get: (u: Unit) => string | undefined): ColDef<Unit> => ({
      colId: id,
      headerName: header,
      valueGetter: (p) => (p.data ? (get(p.data) ?? '') : ''),
      cellRenderer: TextCell,
      tooltipValueGetter: (p) => p.value as string,
      flex: 1,
      minWidth: 160,
    });
    const all: ColDef<Unit>[] = [
      { colId: 'key', field: 'key', headerName: 'Key', width: 150, tooltipField: 'key', cellClass: 'font-mono text-[11px] text-slate-500' },
      textCol('source', `Source (${config.languages.source})`, (u) => u.source),
      ...config.languages.reference.map((r) => textCol(`ref:${r.id}`, `${r.id} (${r.lang})`, (u) => u.refs[r.id])),
      ...config.bases.map((b) => textCol(`base:${b.name}`, `Base ${b.name}`, (u) => u.bases[b.name])),
      {
        colId: 'target',
        field: 'target',
        headerName: `Target (${config.languages.target})`,
        editable: true,
        cellRenderer: TargetCell,
        cellClass: 'cursor-text',
        cellEditor: 'agLargeTextCellEditor',
        cellEditorPopup: true,
        cellEditorParams: { maxLength: 100_000, rows: 6, cols: 60 },
        valueSetter: (p) => {
          const next = editTarget(p.data, String(p.newValue ?? ''));
          if (next === p.data) return false;
          Object.assign(p.data, next);
          markDirty();
          return true;
        },
        tooltipValueGetter: (p) => (p.value as string) || p.data?.source,
        flex: 1.4,
        minWidth: 200,
      },
      {
        colId: 'status',
        field: 'status',
        headerName: 'Status',
        width: 128,
        cellRenderer: StatusCell,
        editable: (p) => (p.data?.target ?? '') !== '',
        cellEditor: 'agSelectCellEditor',
        cellEditorParams: (p: { data?: Unit }) => ({
          values: [...new Set([p.data?.status, ...MANUAL_STATUSES].filter((s): s is Status => s !== undefined && s !== 'untranslated'))],
        }),
        valueSetter: (p) => {
          const next = setStatus(p.data, p.newValue as Status);
          if (next === p.data) return false;
          Object.assign(p.data, next);
          markDirty();
          return true;
        },
      },
      {
        colId: 'change',
        headerName: 'Change',
        width: 118,
        valueGetter: (p) => (p.data ? changeLabel(p.data) : ''),
        tooltipValueGetter: (p) => (p.data && renamedFrom(p.data) ? `was ${renamedFrom(p.data)}` : (p.data?.prevSource ?? '')),
        cellClass: 'text-xs text-slate-600',
      },
    ];
    return all.map((c) => ({ ...c, hide: hidden.has(c.colId!) }));
  }, [config, hidden, changed, file.path]);

  const toggle = (id: string) => {
    const next = new Set(hidden);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setHidden(next);
    try {
      localStorage.setItem(HIDDEN_KEY, JSON.stringify([...next]));
    } catch {
      /* not remembered: fine */
    }
  };

  // Display only: the status chip and change column of the edited row follow the new target.
  const onChanged = (e: CellValueChangedEvent<Unit>) => {
    e.api.refreshCells({ rowNodes: [e.node], force: true });
    rerender((n) => n + 1);
  };

  useEffect(() => {
    apiRef.current?.onFilterChanged();
  }, [filter]);

  const accept = () => {
    const api = apiRef.current;
    if (!focused || !api) return;
    Object.assign(focused, acceptRow(focused));
    queueMicrotask(() => changed(file.path));
    const node = api.getRowNode(focused.key);
    if (node) api.refreshCells({ rowNodes: [node], force: true });
    api.onFilterChanged();
    rerender((n) => n + 1);
  };

  /** Rows in review among the selected rows, or among all rows the filter shows. */
  const reviewRows = (what: 'selected' | 'shown'): Unit[] => {
    const api = apiRef.current;
    if (!api) return [];
    const rows: Unit[] = [];
    if (what === 'selected') rows.push(...api.getSelectedRows());
    else api.forEachNodeAfterFilterAndSort((n) => n.data && rows.push(n.data));
    return rows.filter(inReview);
  };

  const bulkAccept = (rows: Unit[]) => {
    acceptMany(rows.map((unit) => ({ file: file.path, unit })));
    const api = apiRef.current;
    if (api) {
      api.deselectAll();
      api.refreshCells({ force: true });
      api.onFilterChanged();
    }
    setConfirm(undefined);
    rerender((n) => n + 1);
  };

  const counts = useMemo(() => {
    const out: Record<string, number> = {};
    for (const [id, f] of Object.entries(FILTERS)) out[id] = file.units.filter(f.test).length;
    return out;
  }, [file, version, tick]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-slate-200 bg-white px-3 py-2">
        <input
          ref={searchRef}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search this file (Ctrl+F)"
          aria-label="Search this file"
          className="w-72 rounded-md border border-slate-300 px-2.5 py-1 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
        />
        <label className="flex items-center gap-1.5 text-xs text-slate-600">
          Show
          <select
            value={filter}
            onChange={(e) => onFilter(e.target.value)}
            aria-label="Status filter"
            className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
          >
            {Object.entries(FILTERS).map(([id, f]) => (
              <option key={id} value={id} disabled={id !== 'all' && counts[id] === 0 && id !== filter}>
                {f.label} ({counts[id]})
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-center gap-1.5" role="group" aria-label="Bulk accept">
          <button
            type="button"
            disabled={selectedCount === 0}
            onClick={() => setConfirm({ what: 'selected', rows: reviewRows('selected') })}
            className="rounded-md bg-white px-2 py-1 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:opacity-40"
          >
            Accept selected ({selectedCount})
          </button>
          <button
            type="button"
            disabled={filter === 'all' || counts[filter] === 0}
            title={filter === 'all' ? 'Pick a filter first, e.g. the review queue' : undefined}
            onClick={() => setConfirm({ what: 'shown', rows: reviewRows('shown') })}
            className="rounded-md bg-white px-2 py-1 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:opacity-40"
          >
            Accept all shown
          </button>
          <button
            type="button"
            disabled={selectedCount === 0}
            title="Keep as is: autoprepare skips these rows (and a machine run never sends them)"
            onClick={() => {
              const api = apiRef.current;
              if (!api) return;
              const rows = api.getSelectedRows();
              const keep = !rows.every((u) => u.flags.includes('keep-as-is'));
              keepMany(rows.map((unit) => ({ file: file.path, unit })), keep);
              api.refreshCells({ force: true });
              rerender((x) => x + 1);
            }}
            className="rounded-md bg-white px-2 py-1 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:opacity-40"
          >
            Keep as is
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-1 text-xs text-slate-600" role="group" aria-label="Columns">
          <span className="mr-1 text-slate-400">Columns</span>
          {columns
            .filter((c) => c.colId !== 'target')
            .map((c) => (
              <button
                key={c.colId}
                type="button"
                onClick={() => toggle(c.colId!)}
                aria-pressed={!c.hide}
                className={`rounded px-1.5 py-0.5 ring-1 ring-inset ${c.hide ? 'text-slate-400 ring-slate-200' : 'bg-slate-100 text-slate-700 ring-slate-300'}`}
              >
                {c.colId!.startsWith('ref:') ? c.colId!.slice(4) : c.colId!.startsWith('base:') ? `base ${c.colId!.slice(5)}` : c.colId}
              </button>
            ))}
        </div>
      </div>
      <div className="min-h-0 flex-1">
        <AgGridReact<Unit>
          theme={theme}
          rowData={file.units}
          columnDefs={columns}
          getRowId={(p) => p.data.key}
          defaultColDef={{ resizable: true, sortable: true, filter: true }}
          quickFilterText={search}
          undoRedoCellEditing
          undoRedoCellEditingLimit={200}
          enterNavigatesVerticallyAfterEdit
          stopEditingWhenCellsLoseFocus
          tooltipShowDelay={600}
          onCellValueChanged={onChanged}
          onGridReady={(e) => (apiRef.current = e.api)}
          isExternalFilterPresent={() => filterRef.current !== 'all'}
          doesExternalFilterPass={(node: IRowNode<Unit>) => !!node.data && (FILTERS[filterRef.current]?.test(node.data) ?? true)}
          onCellFocused={(e) => {
            const row = e.rowIndex === null || e.rowIndex === undefined ? undefined : e.api.getDisplayedRowAtIndex(e.rowIndex);
            setFocused(row?.data);
          }}
          rowSelection={{ mode: 'multiRow', checkboxes: true, headerCheckbox: true, selectAll: 'filtered', enableClickSelection: false }}
          onSelectionChanged={(e) => setSelectedCount(e.api.getSelectedRows().length)}
        />
      </div>
      {focused && inReview(focused) && <DiffPanel unit={focused} onAccept={accept} />}
      {focused && (
        <TmPanel
          unit={focused}
          config={config}
          onUse={(text) => {
            const api = apiRef.current;
            Object.assign(focused, useSuggestion(focused, text));
            queueMicrotask(() => changed(file.path));
            const node = api?.getRowNode(focused.key);
            if (api && node) api.refreshCells({ rowNodes: [node], force: true });
            rerender((x) => x + 1);
          }}
        />
      )}
      {confirm && (
        <ConfirmDialog
          title={confirm.what === 'selected' ? 'Accept the selected rows?' : `Accept all rows shown (${FILTERS[filter]?.label})?`}
          confirmLabel={`Accept ${confirm.rows.length} rows`}
          onCancel={() => setConfirm(undefined)}
          onConfirm={() => bulkAccept(confirm.rows)}
        >
          {confirm.rows.length === 0 ? (
            <p>None of these rows is waiting for review, so there is nothing to accept.</p>
          ) : (
            <p>
              <b>{confirm.rows.length}</b> rows in review will be marked <b>reviewed</b> with their targets unchanged. Their previous source text and review flags are cleared. Rows not in
              review are left alone.
            </p>
          )}
        </ConfirmDialog>
      )}
    </div>
  );
}
