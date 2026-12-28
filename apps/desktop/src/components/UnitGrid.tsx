// One grid of rows for every view that lists rows (M7 item 2, M8): the Translate view (text tables
// and Lua scripts), the Global queue's rows and the QA view. They share the columns, the shown and
// wrapped columns (remembered per project and view), the tooltips, the editor, the right-click
// menu, the cell range (drag or Shift+click), the buttons for the ticked rows and the keys: Ctrl+C,
// Ctrl+Enter (take the draft), F9 (reviewed, next row), Alt+Down and Alt+Up (next and previous flagged row).
import { inReview, type ProjectConfig, reviewableWarnings, reviewSummary, rowState, type Unit } from '@tw/core';
import type { CellFocusedEvent, ColDef, GridApi, IRowNode, RowSelectionOptions } from 'ag-grid-community';
import { AgGridReact } from 'ag-grid-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Rich, Tip, useI18n } from '../i18n/index.tsx';
import { type CellRange, inRange, isMultiCell } from '../logic/copy.ts';
import { nextMatch, rowFlagged } from '../logic/files.ts';
import type { Coverage } from '../logic/coverage.ts';
import { useStore } from '../store.ts';
import { useGridTips } from '../tooltip.tsx';
import { type GridView, useUi } from '../ui.ts';
import { agLocaleText } from './agLocale.ts';
import { type CellContext, hasNewDraft, type RowActions } from './cells.tsx';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { ReviewNote } from './ReviewNote.tsx';
import { ColumnsButton, ColumnsMenu, type UnitCol, useHiddenColumns, useUnitColumns, withLayout } from './columns.tsx';
import { gridTheme } from './gridTheme.ts';
import { cellText, copyText, dataColumns, rangeTsv, rowsTsv } from './gridCopy.ts';
import { useRowMenu } from './RowMenu.tsx';
import { type EditorContext, focusRow } from './TargetEditor.tsx';

/** Sent by Edit → Find: the view's search box takes the focus. */
export const FIND_EVENT = 'tw:find';
/** Check → Next/Previous flagged row (Alt+Down, Alt+Up): `detail` is 1 or -1. */
export const NEXT_FLAGGED_EVENT = 'tw:next-flagged';
/** Check → Reviewed, next row (F9): the focused row, then the focus moves on. */
export const REVIEW_EVENT = 'tw:review';
/** Check → Back to the original, next row (Shift+F9). */
export const ORIGINAL_EVENT = 'tw:original';

const isKept = (u: Unit) => rowState(u) === 'kept';
const hasOwnText = (u: Unit) => u.target.trim() !== '' && u.target.trim() !== u.source.trim();

const ROW_SELECTION: RowSelectionOptions = { mode: 'multiRow', checkboxes: true, headerCheckbox: true, selectAll: 'filtered', enableClickSelection: false };

const getRowId = (p: { data: Unit }) => rowId(p.data);

export function useFindBox(box: React.RefObject<HTMLInputElement | null>) {
  useEffect(() => {
    const onFind = () => {
      box.current?.focus();
      box.current?.select();
    };
    window.addEventListener(FIND_EVENT, onFind);
    return () => window.removeEventListener(FIND_EVENT, onFind);
  }, [box]);
}

/** Every grid of rows identifies a row by file and key. */
export const rowId = (u: Pick<Unit, 'file' | 'key'>) => `${u.file}\u0000${u.key}`;

export interface UnitGridOptions {
  view: GridView;
  rows: Unit[];
  config: ProjectConfig;
  withFile: boolean;
  hasDrafts?: boolean;
  coverage?: Coverage[] | undefined;
  /** A column of this view only, before the translation. The same object at every render. */
  extra?: UnitCol | undefined;
  /** Columns not shown until the user turns them on. */
  hiddenByDefault?: string[] | undefined;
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
  const unitColumns = useUnitColumns({ config: o.config, withFile: o.withFile, hasDrafts: o.hasDrafts ?? false, coverage: o.coverage });
  const [toKeep, setToKeep] = useState<Unit[] | undefined>();
  const { extra } = o;
  const allColumns = useMemo(() => (extra ? unitColumns.flatMap((c) => (c.colId === 'target' ? [extra, c] : [c])) : unitColumns), [unitColumns, extra]);
  const { hidden, toggle } = useHiddenColumns(root, o.view, o.hiddenByDefault);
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
  // Drawing the cell under an open editor would close it and lose the text (a term added from the
  // editor checks the whole project again), so that waits until the editor closes.
  const refreshLater = useRef(false);
  const showChanges = useCallback(() => {
    const api = apiRef.current;
    if (!api || api.isDestroyed()) return;
    api.refreshCells({ force: true });
    // A row that no longer passes the filter leaves the list.
    if (filterRef.current?.present()) api.onFilterChanged();
  }, [apiRef]);
  useEffect(() => {
    const api = apiRef.current;
    if (!api || api.isDestroyed()) return;
    if (api.getEditingCells().length > 0) refreshLater.current = true;
    else showChanges();
  }, [version, apiRef, showChanges]);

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

  // Taking drafts asks only when it would replace translations; Undo brings everything back.
  const acceptDrafts = useStore((s) => s.acceptDrafts);
  const [draftConfirm, setDraftConfirm] = useState<Unit[] | undefined>();
  const takeDrafts = (rows: Unit[]) => {
    acceptDrafts(rows.map((unit) => ({ file: unit.file, unit })));
    if (rows.length > 1) apiRef.current?.deselectAll();
    setDraftConfirm(undefined);
    refresh();
  };
  const askDrafts = (rows: Unit[]) => {
    const fresh = rows.filter(hasNewDraft);
    if (fresh.length > 1 && fresh.some((u) => u.target !== '')) setDraftConfirm(fresh);
    else takeDrafts(fresh);
  };
  const keepMany = useStore((s) => s.keepMany);
  const applySimilar = useStore((s) => s.applySimilar);
  /** Keeps the original in the rows, or lets them wait for a translation when all are kept already. */
  const setKeep = (rows: Unit[], keep: boolean) => {
    setToKeep(undefined);
    keepMany(rows.map((unit) => ({ file: unit.file, unit })), keep);
    if (rows.length > 1) apiRef.current?.deselectAll();
    refresh();
  };

  const toggleKeep = (rows: Unit[]) => {
    const keep = !rows.every(isKept);
    // Several translations at once are worth a question.
    if (keep && rows.length > 1 && rows.some(hasOwnText)) setToKeep(rows);
    else setKeep(rows, keep);
  };

  /** One row from its own button or F9: the ticks of other rows stay. */
  const reviewOne = (u: Unit) => {
    review('status', [u]);
    refresh();
  };
  const rowActions = useRef<RowActions>(undefined);
  rowActions.current = { review: reviewOne, draft: (u) => takeDrafts([u]), keep: (u) => setKeep([u], true), original: (u) => setKeep([u], true), unkeep: (u) => setKeep([u], false) };
  useEffect(() => {
    const onReview = (e: Event) => {
      const api = apiRef.current;
      const cell = api?.getFocusedCell();
      const u = cell ? api?.getDisplayedRowAtIndex(cell.rowIndex)?.data : undefined;
      const original = e.type === ORIGINAL_EVENT;
      if (!api || !cell || !u || (original ? isKept(u) : u.target === '') || api.getEditingCells().length > 0) return;
      const next = api.getDisplayedRowAtIndex(cell.rowIndex + 1);
      if (original) rowActions.current?.original(u);
      else rowActions.current?.review(u);
      // The row may leave the list (its filter); the focus still goes to the one after it.
      if (next) focusRow(api, next, cell.column.getColId());
    };
    for (const name of [REVIEW_EVENT, ORIGINAL_EVENT]) window.addEventListener(name, onReview);
    return () => {
      for (const name of [REVIEW_EVENT, ORIGINAL_EVENT]) window.removeEventListener(name, onReview);
    };
  }, [apiRef]);

  // §8: Alt+Down jumps to the next row with a QA finding or a flag, Alt+Up to the previous one, in the
  // order the grid shows them, wrapping round.
  const qaOf = useStore((s) => s.qaOf);
  useEffect(() => {
    const onNext = (e: Event) => {
      const api = apiRef.current;
      if (!api) return;
      const step = (e as CustomEvent<1 | -1>).detail === -1 ? -1 : 1;
      api.stopEditing();
      const rows: Unit[] = [];
      api.forEachNodeAfterFilterAndSort((node) => node.data && rows.push(node.data));
      const at = nextMatch(rows.length, api.getFocusedCell()?.rowIndex ?? -1, step, (i) => rowFlagged(rows[i]!, qaOf(rows[i]!.file, rows[i]!.key)));
      if (at < 0) return;
      api.ensureIndexVisible(at, 'middle');
      api.setFocusedCell(at, 'target');
    };
    window.addEventListener(NEXT_FLAGGED_EVENT, onNext);
    return () => window.removeEventListener(NEXT_FLAGGED_EVENT, onNext);
  }, [apiRef, qaOf]);

  const rowMenu = useRowMenu({
    review: askReview,
    takeDrafts: askDrafts,
    toggleKeep,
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
      rowActions: { review: (u) => rowActions.current?.review(u), draft: (u) => rowActions.current?.draft(u), keep: (u) => rowActions.current?.keep(u), original: (u) => rowActions.current?.original(u), unkeep: (u) => rowActions.current?.unkeep(u) },
      openTranslate: (node, at) => rowMenu.openTranslate(node as IRowNode<Unit>, at),
      editor: { refs: o.config.languages.reference.map((r) => ({ id: r.id, lang: r.lang })), sourceLang: o.config.languages.source },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [o.onOpen, t, o.config, rowMenu.openTranslate],
  );

  // The same objects at every render: with new ones the grid builds its columns and filters again, and that closes an open editor.
  const filterPresent = useCallback(() => filterRef.current?.present() ?? false, []);
  const filterPasses = useCallback((node: IRowNode<Unit>) => !!node.data && (filterRef.current?.pass(node.data) ?? true), []);
  const defaultColDef = useMemo(
    (): ColDef<Unit> => ({
      resizable: true,
      sortable: true,
      filter: true,
      cellClassRules: { 'tw-range': (p) => p.node.rowIndex !== null && inRange(isMultiCell(range.current) ? range.current : undefined, rangeCols.current, p.node.rowIndex, p.colDef.colId ?? '') },
    }),
    [],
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
      // Before the grid sees the key: Enter alone would open the editor.
      onKeyDownCapture={(e) => {
        if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key !== 'Enter' || isTyping(e.target) || (apiRef.current?.getEditingCells().length ?? 0) > 0) return;
        if (e.shiftKey) {
          e.preventDefault();
          e.stopPropagation();
          applySimilar();
          return;
        }
        const cell = apiRef.current?.getFocusedCell();
        const u = cell ? apiRef.current?.getDisplayedRowAtIndex(cell.rowIndex)?.data : undefined;
        if (!u || !hasNewDraft(u)) return;
        e.preventDefault();
        e.stopPropagation();
        takeDrafts([u]);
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
        getRowId={getRowId}
        defaultColDef={defaultColDef}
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
        onCellEditingStopped={() => {
          if (!refreshLater.current) return;
          refreshLater.current = false;
          requestAnimationFrame(showChanges);
        }}
        isExternalFilterPresent={filterPresent}
        doesExternalFilterPass={filterPasses}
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
        rowSelection={ROW_SELECTION}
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
  const drafts = selected.filter(hasNewDraft);
  const button = 'rounded-md bg-white px-2 py-1 text-xs font-medium normal-case tracking-normal text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:opacity-40';
  /** The buttons for the ticked rows, the same above every grid of rows. */
  const bulkButtons = (
    <>
      {reviewButton}
      {o.hasDrafts && (
        <Tip text={t('help.grid.acceptDrafts')}>
          <button type="button" disabled={drafts.length === 0} onClick={() => askDrafts(drafts)} className={button}>
            {t('grid.acceptDrafts', { count: n(drafts.length) })}
          </button>
        </Tip>
      )}
      <Tip text={t('help.grid.keep')}>
        <button type="button" disabled={selected.length === 0} onClick={() => toggleKeep(selected)} className={button}>
          {t(selected.length > 0 && selected.every(isKept) ? 'grid.unkeep' : 'grid.keep')}
        </button>
      </Tip>
      {o.onFixAll && (
        <Tip text={t('help.fixAll.open')}>
          <button type="button" onClick={() => o.onFixAll!(shownRows())} className={button}>
            {t('fixAll.button')}
          </button>
        </Tip>
      )}
    </>
  );
  const overlays = (
    <>
      {draftConfirm && (
        <ConfirmDialog
          title={t('grid.draftsTitle')}
          confirmLabel={t('grid.draftsConfirm', { count: draftConfirm.length })}
          confirmHelp={t('help.grid.draftsConfirm')}
          onCancel={() => setDraftConfirm(undefined)}
          onConfirm={() => takeDrafts(draftConfirm)}
        >
          <p>
            <Rich text={t('grid.draftsBody', { count: draftConfirm.length })} />
          </p>
        </ConfirmDialog>
      )}
      {columnsAt && <ColumnsMenu columns={allColumns} hidden={hidden} onToggle={toggle} view={o.view} at={columnsAt} onClose={closeColumns} />}
      {rowMenu.element}
      {toKeep && (
        <ConfirmDialog
          title={t('keep.title', { count: toKeep.filter(hasOwnText).length })}
          confirmLabel={t('keep.confirm', { count: toKeep.length })}
          confirmHelp={t('help.inline.original')}
          onCancel={() => setToKeep(undefined)}
          onConfirm={() => setKeep(toKeep, true)}
        >
          <p>{t('keep.body')}</p>
        </ConfirmDialog>
      )}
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
  return { grid, columnsButton, bulkButtons, overlays, selected, refresh, shownRows, takeDrafts };
}
