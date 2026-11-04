// The grid for one file (§8 Files view). Columns: key, source, references, bases, target,
// status. Editing goes through core (editTarget, setStatus); the grid only displays.
import { editTarget, type ProjectConfig, type ProjectFile, setStatus, type Status, type Unit } from '@tw/core';
import {
  AllCommunityModule,
  type CellValueChangedEvent,
  type ColDef,
  type GridApi,
  ModuleRegistry,
  themeQuartz,
} from 'ag-grid-community';
import { AgGridReact } from 'ag-grid-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store.ts';
import { StatusCell, TargetCell, TextCell } from './cells.tsx';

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

export function Grid({ file, config }: { file: ProjectFile; config: ProjectConfig }) {
  const changed = useStore((s) => s.changed);
  const [search, setSearch] = useState('');
  const [hidden, setHidden] = useState(loadHidden);
  const searchRef = useRef<HTMLInputElement>(null);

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

  // Display only: the status chip of the edited row follows the new target.
  const onChanged = (e: CellValueChangedEvent<Unit>) => {
    e.api.refreshCells({ rowNodes: [e.node], force: true });
  };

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
        />
      </div>
    </div>
  );
}
