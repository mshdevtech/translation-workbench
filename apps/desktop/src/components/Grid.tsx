// The grid for one file (§8 Files view). Columns: key, source, references, bases, target,
// status, change. Editing goes through core (editTarget, setStatus, acceptRow); the grid only
// displays. A status filter selects the review queue (§10), and the diff panel shows the
// focused row's source change.
import {
  acceptRow,
  inReview,
  type ProjectConfig,
  type ProjectFile,
  type Unit,
  useSuggestion,
} from '@tw/core';
import {
  AllCommunityModule,
  type CellValueChangedEvent,
  type GridApi,
  type IRowNode,
  ModuleRegistry,
  themeQuartz,
} from 'ag-grid-community';
import { AgGridReact } from 'ag-grid-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Rich, Tip, useI18n } from '../i18n/index.tsx';
import { useStore } from '../store.ts';
import { agLocaleText } from './agLocale.ts';
import { FILTERS, filterHelp, filterLabel } from './filters.ts';
import { nextMatch, rowFlagged } from '../logic/files.ts';
import { ColumnsButton, ColumnsMenu, useHiddenColumns, useUnitColumns, withHidden } from './columns.tsx';
import { useRowMenu } from './RowMenu.tsx';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { DiffPanel } from './DiffPanel.tsx';
import { DraftPanel } from './DraftPanel.tsx';
import { QaPanel } from './QaPanel.tsx';
import { TmPanel } from './TmPanel.tsx';

ModuleRegistry.registerModules([AllCommunityModule]);

/** Sent by Edit → Find in this file. */
export const FIND_EVENT = 'tw:find';
/** Check → Next/Previous flagged row (Alt+Down, Alt+Up): `detail` is 1 or -1. */
export const NEXT_FLAGGED_EVENT = 'tw:next-flagged';

export const gridTheme = themeQuartz.withParams({
  fontSize: 13,
  headerFontSize: 12,
  spacing: 6,
  borderColor: '#e2e8f0',
  headerBackgroundColor: '#f8fafc',
  rowHoverColor: '#f1f5f9',
  selectedRowBackgroundColor: '#e0f2fe',
  accentColor: '#2563eb',
});

export function Grid({
  file,
  config,
  filter,
  onFilter,
  focus,
}: {
  file: ProjectFile;
  config: ProjectConfig;
  filter: string;
  onFilter: (f: string) => void;
  /** A row to scroll to and focus (opened from the Global queue); a new nonce jumps again. */
  focus?: { key: string; nonce: number } | undefined;
}) {
  const { t, n, lang } = useI18n();
  const qaOf = useStore((s) => s.qaOf);
  const qa = useStore((s) => s.qa);
  const localeText = useMemo(() => agLocaleText(t), [t]);
  const changed = useStore((s) => s.changed);
  const [search, setSearch] = useState('');
  const [focused, setFocused] = useState<Unit | undefined>();
  const [tick, rerender] = useState(0);
  const [gridReady, setGridReady] = useState(false);
  const version = useStore((s) => s.version);
  const acceptMany = useStore((s) => s.acceptMany);
  const keepMany = useStore((s) => s.keepMany);
  const [selectedCount, setSelectedCount] = useState(0);
  const [confirm, setConfirm] = useState<{ what: 'selected' | 'shown'; rows: Unit[] } | undefined>();
  useEffect(() => setFocused(undefined), [file]);
  const acceptDrafts = useStore((s) => s.acceptDrafts);
  const [selectedDrafts, setSelectedDrafts] = useState(0);
  const [draftConfirm, setDraftConfirm] = useState<Unit[] | undefined>();
  const focusedRef = useRef<Unit | undefined>(undefined);
  focusedRef.current = focused;
  // The DeepL column shows only when this file has drafts (§7 step 7, §8 grid columns).
  const hasDrafts = file.units.some((u) => u.mt.deepl);
  const searchRef = useRef<HTMLInputElement>(null);
  const filterRef = useRef(filter);
  filterRef.current = filter;
  const qaOfRef = useRef(qaOf);
  qaOfRef.current = qaOf;
  const fileRef = useRef(file);
  fileRef.current = file;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // §8: Ctrl+Enter takes the draft of the focused row (not while a cell is being edited).
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && focusedRef.current?.mt.deepl && (apiRef.current?.getEditingCells().length ?? 0) === 0) {
        e.preventDefault();
        takeDrafts([focusedRef.current]);
      }
    };
    // Edit → Find in this file (Ctrl+F) asks the grid to focus its search box.
    const onFind = () => {
      searchRef.current?.focus();
      searchRef.current?.select();
    };
    // §8: Alt+Down jumps to the next row with a QA finding or a flag, Alt+Up to the previous one,
    // in the order the grid shows them, wrapping round.
    const onNext = (e: Event) => {
      const api = apiRef.current;
      if (!api) return;
      const step = (e as CustomEvent<1 | -1>).detail === -1 ? -1 : 1;
      api.stopEditing();
      const rows: Unit[] = [];
      api.forEachNodeAfterFilterAndSort((node) => node.data && rows.push(node.data));
      const from = api.getFocusedCell()?.rowIndex ?? -1;
      const at = nextMatch(rows.length, from, step, (i) => rowFlagged(rows[i]!, qaOfRef.current(fileRef.current.path, rows[i]!.key)));
      if (at < 0) return;
      api.ensureIndexVisible(at, 'middle');
      api.setFocusedCell(at, 'target');
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener(FIND_EVENT, onFind);
    window.addEventListener(NEXT_FLAGGED_EVENT, onNext);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener(FIND_EVENT, onFind);
      window.removeEventListener(NEXT_FLAGGED_EVENT, onNext);
    };
  }, []);

  // Commit an open editor before this grid goes away (file switch), while its events still work.
  const apiRef = useRef<GridApi<Unit> | null>(null);

  /** Takes the DeepL drafts of these rows into their targets (status mt, origin deepl). */
  const takeDrafts = (rows: Unit[]) => {
    acceptDrafts(rows.map((unit) => ({ file: file.path, unit })));
    const api = apiRef.current;
    if (api) {
      api.refreshCells({ force: true });
      api.onFilterChanged();
      setSelectedDrafts(api.getSelectedRows().filter((u) => u.mt.deepl && u.target !== u.mt.deepl).length);
    }
    rerender((x) => x + 1);
  };
  useEffect(() => () => apiRef.current?.stopEditing(false), []);

  const project = useStore((s) => s.root) ?? '';
  const onEdit = useCallback((path: string) => changed(path), [changed]);
  const allColumns = useUnitColumns({ config, withFile: false, hasDrafts, onEdit });
  const { hidden, toggle } = useHiddenColumns(project, 'translate');
  const columns = useMemo(() => withHidden(allColumns, hidden), [allColumns, hidden]);
  const [columnsAt, setColumnsAt] = useState<{ x: number; y: number } | undefined>();
  const closeColumns = useCallback(() => setColumnsAt(undefined), []);
  const rowMenu = useRowMenu({
    scopeName: 'file',
    scopeRows: () => file.units,
    selectedRows: () => apiRef.current?.getSelectedRows() ?? [],
    refresh: () => {
      apiRef.current?.refreshCells({ force: true });
      apiRef.current?.onFilterChanged();
      rerender((x) => x + 1);
    },
  });
  // Rows changed elsewhere (a fix, its undo, a bulk action) show at once.
  useEffect(() => {
    apiRef.current?.refreshCells({ force: true });
  }, [version]);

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
    for (const [id, test] of Object.entries(FILTERS)) out[id] = file.units.filter((u) => test(u, qaOf(file.path, u.key))).length;
    return out;
  }, [file, version, tick, qa, qaOf]);

  // Jump to a row opened from the Global queue: show all rows, scroll to it and focus its target.
  useEffect(() => {
    const api = apiRef.current;
    const focusKey = focus?.key;
    if (!focusKey || !api) return;
    const node = api.getRowNode(focusKey);
    if (!node) return;
    if (node.rowIndex === null) onFilter('all');
    requestAnimationFrame(() => {
      const n2 = api.getRowNode(focusKey);
      if (n2?.rowIndex === null || n2?.rowIndex === undefined) return;
      api.ensureIndexVisible(n2.rowIndex, 'middle');
      api.setFocusedCell(n2.rowIndex, 'target');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.nonce, gridReady]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-slate-200 bg-white px-3 py-2">
        <Tip text={t('help.grid.search')}>
          <input
            ref={searchRef}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('grid.searchPlaceholder')}
            aria-label={t('grid.searchLabel')}
            className="w-72 rounded-md border border-slate-300 px-2.5 py-1 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
          />
        </Tip>
        <label className="flex items-center gap-1.5 text-xs text-slate-600">
          {t('grid.show')}
          <Tip text={`${t('help.grid.filter')} ${filterHelp(t, filter)}`}>
            <select
              value={filter}
              onChange={(e) => onFilter(e.target.value)}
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
        <div className="flex items-center gap-1.5" role="group" aria-label={t('grid.bulkLabel')}>
          <Tip text={t('help.grid.acceptSelected')}>
            <button
              type="button"
              disabled={selectedCount === 0}
              onClick={() => setConfirm({ what: 'selected', rows: reviewRows('selected') })}
              className="rounded-md bg-white px-2 py-1 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:opacity-40"
            >
              {t('grid.acceptSelected', { count: n(selectedCount) })}
            </button>
          </Tip>
          <Tip text={filter === 'all' ? `${t('help.grid.acceptShown')} ${t('help.grid.pickFilterFirst')}` : t('help.grid.acceptShown')}>
            <button
              type="button"
              disabled={filter === 'all' || counts[filter] === 0}
              onClick={() => setConfirm({ what: 'shown', rows: reviewRows('shown') })}
              className="rounded-md bg-white px-2 py-1 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:opacity-40"
            >
              {t('grid.acceptShown')}
            </button>
          </Tip>
          {hasDrafts && (
            <Tip text={t('help.grid.acceptDrafts')}>
              <button
                type="button"
                disabled={selectedDrafts === 0}
                onClick={() => setDraftConfirm(apiRef.current?.getSelectedRows().filter((u) => u.mt.deepl && u.target !== u.mt.deepl) ?? [])}
                className="rounded-md bg-white px-2 py-1 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:opacity-40"
              >
                {t('grid.acceptDrafts', { count: n(selectedDrafts) })}
              </button>
            </Tip>
          )}
          <Tip text={t('help.grid.keep')}>
            <button
              type="button"
              disabled={selectedCount === 0}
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
              {t('grid.keep')}
            </button>
          </Tip>
        </div>
        <ColumnsButton onOpen={setColumnsAt} />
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
          key={lang}
          localeText={localeText}
          theme={gridTheme}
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
          preventDefaultOnContextMenu
          onCellContextMenu={rowMenu.onCellContextMenu}
          onGridReady={(e) => {
            apiRef.current = e.api;
            setGridReady(true);
          }}
          isExternalFilterPresent={() => filterRef.current !== 'all'}
          doesExternalFilterPass={(node: IRowNode<Unit>) => !!node.data && (FILTERS[filterRef.current]?.(node.data, qaOf(node.data.file, node.data.key)) ?? true)}
          onCellFocused={(e) => {
            const row = e.rowIndex === null || e.rowIndex === undefined ? undefined : e.api.getDisplayedRowAtIndex(e.rowIndex);
            setFocused(row?.data);
          }}
          rowSelection={{ mode: 'multiRow', checkboxes: true, headerCheckbox: true, selectAll: 'filtered', enableClickSelection: false }}
          onSelectionChanged={(e) => {
            const rows = e.api.getSelectedRows();
            setSelectedCount(rows.length);
            setSelectedDrafts(rows.filter((u) => u.mt.deepl && u.target !== u.mt.deepl).length);
          }}
        />
      </div>
      {columnsAt && <ColumnsMenu columns={allColumns} hidden={hidden} onToggle={toggle} at={columnsAt} onClose={closeColumns} />}
      {rowMenu.element}
      {focused && <QaPanel unit={focused} />}
      {focused?.mt.deepl && <DraftPanel unit={focused} onTake={() => takeDrafts([focused])} />}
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
      {draftConfirm && (
        <ConfirmDialog
          title={t('grid.draftsTitle')}
          confirmLabel={t('grid.draftsConfirm', { count: draftConfirm.length })}
          confirmHelp={t('help.grid.draftsConfirm')}
          onCancel={() => setDraftConfirm(undefined)}
          onConfirm={() => {
            takeDrafts(draftConfirm);
            setDraftConfirm(undefined);
          }}
        >
          <p>
            <Rich text={t('grid.draftsBody', { count: draftConfirm.length })} />
          </p>
        </ConfirmDialog>
      )}
      {confirm && (
        <ConfirmDialog
          title={confirm.what === 'selected' ? t('grid.confirmSelectedTitle') : t('grid.confirmShownTitle', { filter: filterLabel(t, filter) })}
          confirmLabel={t('grid.confirmAccept', { count: confirm.rows.length })}
          confirmHelp={t('help.grid.confirmAccept')}
          onCancel={() => setConfirm(undefined)}
          onConfirm={() => bulkAccept(confirm.rows)}
        >
          {confirm.rows.length === 0 ? (
            <p>{t('grid.confirmNone')}</p>
          ) : (
            <p>
              <Rich text={t('grid.confirmBody', { count: confirm.rows.length })} />
            </p>
          )}
        </ConfirmDialog>
      )}
    </div>
  );
}
