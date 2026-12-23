// One grid of rows for every view that lists rows (M7 item 2, M8): the Translate view (text tables
// and Lua scripts), the Global queue's rows and the QA view. They share the columns, the shown and
// wrapped columns (remembered per project and view), the tooltips, the editor, the right-click
// menu, the cell range (drag or Shift+click) and Ctrl+C.
import { inReview, type ProjectConfig, reviewableWarnings, reviewSummary, type Unit } from '@tw/core';
import type { CellFocusedEvent, GridApi, IRowNode } from 'ag-grid-community';
import { AgGridReact } from 'ag-grid-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Rich, Tip, useI18n } from '../i18n/index.tsx';
import { type CellRange, inRange, isMultiCell } from '../logic/copy.ts';
import type { Coverage } from '../logic/coverage.ts';
import { useStore } from '../store.ts';
import { useGridTips } from '../tooltip.tsx';
import { type GridView, useUi } from '../ui.ts';
import { agLocaleText } from './agLocale.ts';
import type { CellContext } from './cells.tsx';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { ReviewNote } from './ReviewNote.tsx';
import { ColumnsButton, ColumnsMenu, useHiddenColumns, useUnitColumns, withLayout } from './columns.tsx';
import { gridTheme } from './gridTheme.ts';
import { cellText, copyText, dataColumns, rangeTsv, rowsTsv } from './gridCopy.ts';
import { useRowMenu } from './RowMenu.tsx';
import type { EditorContext } from './TargetEditor.tsx';

/** Every grid of rows identifies a row by file and key. */
export const rowId = (u: Pick<Unit, 'file' | 'key'>) => `${u.file}\u0000${u.key}`;

export interface UnitGridOptions {
  view: GridView;
  rows: Unit[];
  config: ProjectConfig;
  withFile: boolean;
  hasDrafts?: boolean;
  coverage?: Coverage[] | undefined;
  apiRef: React.RefObject<GridApi<Unit> | null>;
  scopeName: 'file' | 'list';
  scopeRows: () => Unit[];
  onOpen?: ((file: string, key: string) => void) | undefined;
  onFixAll?: ((rows: Unit[]) => void) | undefined;
  quickFilterText?: string;
  filter?: { present: () => boolean; pass: (u: Unit) => boolean } | undefined;
  onReady?: () => void;
  onFocused?: (u: Unit | undefined) => void;
  onSelection?: (rows: Unit[]) => void;
  /** After a change made from the grid (menu, editor), for counts outside it. */
  onChanged?: () => void;
}

const isTyping = (el: EventTarget | null) => !!(el as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable=true]');

export function useUnitGrid(o: UnitGridOptions) {
  const { t, n, lang } = useI18n();
  const changeRows = useStore((s) => s.changeRows);
  const [selected, setSelected] = useState<Unit[]>([]);
  const root = useStore((s) => s.root) ?? '';
  const version = useStore((s) => s.version);
  const localeText = useMemo(() => agLocaleText(t), [t]);
  const { apiRef } = o;
  const allColumns = useUnitColumns({ config: o.config, withFile: o.withFile, hasDrafts: o.hasDrafts ?? false, coverage: o.coverage });
  const { hidden, toggle } = useHiddenColumns(root, o.view);
  const wrap = useUi((s) => s.wrap[o.view]);
  const columns = useMemo(() => withLayout(allColumns, hidden, wrap), [allColumns, hidden, wrap]);
  const [columnsAt, setColumnsAt] = useState<{ x: number; y: number } | undefined>();
  const closeColumns = useCallback(() => setColumnsAt(undefined), []);
  const tips = useGridTips(apiRef);
  const onChangedRef = useRef(o.onChanged);
  onChangedRef.current = o.onChanged;
  const filterRef = useRef(o.filter);
  filterRef.current = o.filter;

  const refresh = useCallback(() => {
    const api = apiRef.current;
    if (api) {
      api.refreshCells({ force: true });
      api.onFilterChanged();
      api.resetRowHeights();
    }
    onChangedRef.current?.();
  }, [apiRef]);
  // Rows changed elsewhere (a fix, an undo, a bulk action) show at once.
  useEffect(() => {
    apiRef.current?.refreshCells({ force: true });
  }, [version, apiRef]);

  // Mark reviewed accepts the rows' warnings too. One row is what the user is looking at; for several
  // rows it says first how many warnings that takes away.
  const review = useStore((s) => s.review);
  const qa = useStore((s) => s.qa?.ctx);
  const [toConfirm, setToConfirm] = useState<Unit[] | undefined>();
  const doReview = (rows: Unit[]) => {
    review('status', rows);
    apiRef.current?.deselectAll();
    setToConfirm(undefined);
    refresh();
  };
  const askReview = (rows: Unit[]) => (rows.length > 1 && qa && reviewSummary(rows, qa).warnings > 0 ? setToConfirm(rows) : doReview(rows));

  const rowMenu = useRowMenu({
    review: askReview,
    scopeName: o.scopeName,
    scopeRows: o.scopeRows,
    api: apiRef,
    config: o.config,
    refresh,
    onOpen: o.onOpen,
    onFixAll: o.onFixAll,
    // Copy on a right-clicked cell inside a dragged range copies the whole range.
    copyRangeAt: (row, col) => {
      const api = apiRef.current;
      if (!api || row === null || !isMultiCell(range.current) || !inRange(range.current, rangeCols.current, row, col)) return false;
      void copyText(rangeTsv(api, range.current!));
      return true;
    },
  });

  // ---- cell range: drag over cells, or click one and Shift+click another (M8 item 6)
  const range = useRef<CellRange | undefined>(undefined);
  const rangeCols = useRef<string[]>([]);
  const dragging = useRef(false);
  const paintRange = () => {
    const api = apiRef.current;
    if (api) api.refreshCells({ rowNodes: api.getRenderedNodes(), force: true });
  };
  const setRange = (next: CellRange | undefined) => {
    const had = isMultiCell(range.current);
    range.current = next;
    if (apiRef.current) rangeCols.current = dataColumns(apiRef.current).map((c) => c.getColId());
    if (had || isMultiCell(next)) paintRange();
  };
  useEffect(() => {
    const up = () => (dragging.current = false);
    window.addEventListener('mouseup', up);
    return () => window.removeEventListener('mouseup', up);
  }, []);

  const copy = () => {
    const api = apiRef.current;
    if (!api) return false;
    if (isMultiCell(range.current)) return void copyText(rangeTsv(api, range.current!)), true;
    const selected = api.getSelectedNodes();
    if (selected.length > 0) return void copyText(rowsTsv(api, selected)), true;
    const cell = api.getFocusedCell();
    const node = cell ? api.getDisplayedRowAtIndex(cell.rowIndex) : undefined;
    if (cell && node && !cell.column.getColId().startsWith('ag-Grid-')) return void copyText(cellText(api, node, cell.column.getColId())), true;
    return false;
  };

  const context = useMemo(
    (): CellContext & { onOpen?: typeof o.onOpen; t: typeof t; editor: EditorContext } => ({
      onOpen: o.onOpen,
      t,
      openTranslate: (node, at) => rowMenu.openTranslate(node as IRowNode<Unit>, at),
      editor: { refs: o.config.languages.reference.map((r) => ({ id: r.id, lang: r.lang })), sourceLang: o.config.languages.source },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [o.onOpen, t, o.config, rowMenu.openTranslate],
  );

  const grid = (
    <div
      className="tw-grid min-h-0 flex-1"
      {...tips}
      onContextMenu={(e) => {
        if (!(e.target as HTMLElement).closest('.ag-header')) return;
        e.preventDefault();
        setColumnsAt({ x: e.clientX, y: e.clientY });
      }}
      onKeyDown={(e) => {
        if (isTyping(e.target) || (apiRef.current?.getEditingCells().length ?? 0) > 0) return;
        if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'c') {
          if (copy()) e.preventDefault();
        } else if (e.key === 'Escape' && isMultiCell(range.current)) setRange(undefined);
      }}
    >
      <AgGridReact<Unit>
        key={`${o.view}-${lang}`}
        theme={gridTheme}
        localeText={localeText}
        rowData={o.rows}
        columnDefs={columns}
        getRowId={(p) => rowId(p.data)}
        defaultColDef={{
          resizable: true,
          sortable: true,
          filter: true,
          cellClassRules: { 'tw-range': (p) => p.node.rowIndex !== null && inRange(isMultiCell(range.current) ? range.current : undefined, rangeCols.current, p.node.rowIndex, p.colDef.colId ?? '') },
        }}
        quickFilterText={o.quickFilterText ?? ''}
        context={context}
        popupParent={document.body}
        enterNavigatesVerticallyAfterEdit
        stopEditingWhenCellsLoseFocus
        onGridReady={(e) => {
          apiRef.current = e.api;
          o.onReady?.();
        }}
        onCellValueChanged={(e) => {
          e.api.refreshCells({ rowNodes: [e.node], force: true });
          if (wrap.all || wrap.cols.length > 0) e.api.resetRowHeights();
          onChangedRef.current?.();
        }}
        isExternalFilterPresent={() => filterRef.current?.present() ?? false}
        doesExternalFilterPass={(node: IRowNode<Unit>) => !!node.data && (filterRef.current?.pass(node.data) ?? true)}
        onCellFocused={(e: CellFocusedEvent<Unit>) => {
          const row = e.rowIndex === null || e.rowIndex === undefined ? undefined : e.api.getDisplayedRowAtIndex(e.rowIndex);
          o.onFocused?.(row?.data);
        }}
        onCellMouseDown={(e) => {
          const ev = e.event as MouseEvent | null | undefined;
          if (!ev || ev.button !== 0 || e.rowIndex === null) return;
          const pos = { row: e.rowIndex, col: e.column.getColId() };
          if (pos.col.startsWith('ag-Grid-')) return;
          if (ev.shiftKey && range.current) setRange({ anchor: range.current.anchor, end: pos });
          else setRange({ anchor: pos, end: pos });
          dragging.current = true;
        }}
        onCellMouseOver={(e) => {
          if (!dragging.current || !range.current || e.rowIndex === null) return;
          const col = e.column.getColId();
          if (col.startsWith('ag-Grid-')) return;
          if (range.current.end.row === e.rowIndex && range.current.end.col === col) return;
          setRange({ anchor: range.current.anchor, end: { row: e.rowIndex, col } });
        }}
        onSortChanged={() => setRange(undefined)}
        onFilterChanged={() => setRange(undefined)}
        rowSelection={{ mode: 'multiRow', checkboxes: true, headerCheckbox: true, selectAll: 'filtered', enableClickSelection: false }}
        onSelectionChanged={(e) => {
          const rows = e.api.getSelectedRows();
          setSelected(rows);
          o.onSelection?.(rows);
        }}
        preventDefaultOnContextMenu
        onCellContextMenu={rowMenu.onCellContextMenu}
      />
    </div>
  );
  const columnsButton = <ColumnsButton onOpen={setColumnsAt} hidden={allColumns.filter((c) => hidden.has(c.colId!)).length} />;
  // Mark reviewed for the ticked rows, next to the filters of every view (also in the row menu).
  // A row reviewed before its warnings were accepted counts too.
  const toReview = selected.filter((u) => inReview(u) || (u.target !== '' && (u.status !== 'reviewed' || (qa !== undefined && reviewableWarnings(u, qa).length > 0))));
  const reviewButton = (
    <Tip text={t('help.grid.markReviewed')}>
      <button
        type="button"
        disabled={toReview.length === 0}
        onClick={() => askReview(toReview)}
        className="rounded-md bg-white px-2 py-1 text-xs font-medium normal-case tracking-normal text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:opacity-40"
      >
        {t('grid.markReviewed', { count: n(toReview.length) })}
      </button>
    </Tip>
  );
  const overlays = (
    <>
      {columnsAt && <ColumnsMenu columns={allColumns} hidden={hidden} onToggle={toggle} view={o.view} at={columnsAt} onClose={closeColumns} />}
      {rowMenu.element}
      {toConfirm && (
        <ConfirmDialog
          title={t('review.title')}
          confirmLabel={t('review.confirm', { count: toConfirm.length })}
          confirmHelp={t('help.review.confirm')}
          onCancel={() => setToConfirm(undefined)}
          onConfirm={() => doReview(toConfirm)}
        >
          <p>
            <Rich text={t('review.body', { count: toConfirm.length })} />
          </p>
          <ReviewNote rows={toConfirm} />
        </ConfirmDialog>
      )}
    </>
  );
  /** The rows the grid shows now, after its filters and sort. */
  const shownRows = () => {
    const out: Unit[] = [];
    apiRef.current?.forEachNodeAfterFilterAndSort((node) => node.data && out.push(node.data));
    return out;
  };
  return { grid, columnsButton, reviewButton, overlays, refresh, shownRows };
}
