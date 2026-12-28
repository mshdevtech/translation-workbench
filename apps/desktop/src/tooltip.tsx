// One tooltip for the whole app (M8 items 2, 3 and 9): help popups on controls, grid header help,
// the full text of a truncated cell and the Quality details all go through this host.
// - It opens after about 700 ms of hover (or at once when another tooltip was just open, so
//   moving along a row of controls does not wait each time), and on keyboard focus.
// - It never covers the element it belongs to: it goes below with a gap, or above, or to a side,
//   and it is always kept inside the window (logic/placement.ts).
// - Cell tooltips can be hovered and scrolled; help tooltips let the mouse through.
// - A click, a key, scrolling or leaving the element closes it.
import type { ColDef, GridApi } from 'ag-grid-community';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import { placeTooltip } from './logic/placement.ts';

export const TIP_DELAY = 700;
/** After a tooltip closed, the next one within this time opens at once. */
const WARM_MS = 400;
const HIDE_GRACE = 120;

export type TipVariant = 'help' | 'cell' | 'rich';

interface Open {
  anchor: Element;
  content: ReactNode;
  variant: TipVariant;
}

interface TipStore {
  open?: Open | undefined;
  set(open: Open | undefined): void;
}

const useTipStore = create<TipStore>((set) => ({ set: (open) => set({ open }) }));

let showTimer: ReturnType<typeof setTimeout> | undefined;
let hideTimer: ReturnType<typeof setTimeout> | undefined;
let lastClosed = 0;
let pending: Element | undefined;

/** Asks for a tooltip on `anchor`; it opens after the delay unless the pointer leaves first. */
export function requestTip(anchor: Element | null, content: ReactNode, variant: TipVariant = 'help') {
  if (!anchor || content === undefined || content === null || content === '') return;
  clearTimeout(hideTimer);
  clearTimeout(showTimer);
  pending = anchor;
  const current = useTipStore.getState().open;
  const warm = current !== undefined || Date.now() - lastClosed < WARM_MS;
  if (current?.anchor === anchor) return;
  const show = () => {
    if (pending === anchor && anchor.isConnected) useTipStore.getState().set({ anchor, content, variant });
  };
  if (warm) show();
  else showTimer = setTimeout(show, TIP_DELAY);
}

/** The pointer left the element: the tooltip closes after a short grace (to let it be hovered). */
export function leaveTip(anchor?: Element | null) {
  if (anchor && pending !== anchor) return;
  clearTimeout(showTimer);
  pending = undefined;
  clearTimeout(hideTimer);
  hideTimer = setTimeout(closeTip, HIDE_GRACE);
}

export function closeTip() {
  clearTimeout(showTimer);
  clearTimeout(hideTimer);
  pending = undefined;
  if (useTipStore.getState().open) {
    lastClosed = Date.now();
    useTipStore.getState().set(undefined);
  }
}

const STYLE: Record<TipVariant, string> = {
  ['help' as const]: 'pointer-events-none max-w-[320px] rounded-md bg-slate-800 px-2.5 py-1.5 text-xs leading-snug text-white shadow-lg',
  cell: 'max-h-[300px] max-w-[360px] overflow-y-auto rounded-md bg-white px-2.5 py-1.5 text-[13px] leading-snug text-slate-800 shadow-lg ring-1 ring-slate-300',
  rich: 'max-h-[420px] max-w-[360px] overflow-y-auto rounded-md bg-white p-3 text-xs text-slate-800 shadow-lg ring-1 ring-slate-200',
};

/** Rendered once at the root of the app. */
export function TooltipHost() {
  const open = useTipStore((s) => s.open);
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | undefined>();

  useLayoutEffect(() => {
    setPos(undefined);
  }, [open]);
  useLayoutEffect(() => {
    if (!open || pos || !box.current) return;
    if (!open.anchor.isConnected) return closeTip();
    const a = open.anchor.getBoundingClientRect();
    const b = box.current.getBoundingClientRect();
    const p = placeTooltip({ left: a.left, top: a.top, width: a.width, height: a.height }, { width: b.width, height: b.height }, { width: window.innerWidth, height: window.innerHeight });
    setPos({ left: p.left, top: p.top });
  }, [open, pos]);

  useEffect(() => {
    if (!open) return;
    const onScroll = (e: Event) => {
      if (box.current && e.target instanceof Node && box.current.contains(e.target)) return;
      closeTip();
    };
    const onDown = (e: Event) => {
      if (box.current && e.target instanceof Node && box.current.contains(e.target)) return;
      closeTip();
    };
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', closeTip, true);
    window.addEventListener('resize', closeTip);
    window.addEventListener('blur', closeTip);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', closeTip, true);
      window.removeEventListener('resize', closeTip);
      window.removeEventListener('blur', closeTip);
    };
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div
      ref={box}
      role="tooltip"
      data-tw-tip={open.variant}
      onMouseEnter={() => clearTimeout(hideTimer)}
      onMouseLeave={() => leaveTip()}
      style={{ position: 'fixed', left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden', zIndex: 70 }}
      className={`tip-in w-max whitespace-pre-wrap break-words text-left font-normal ${STYLE[open.variant]}`}
    >
      {open.content}
    </div>,
    document.body,
  );
}

/** Props for an element that shows a tooltip on hover and on keyboard focus. */
export function hoverTip(content: () => ReactNode, variant: TipVariant = 'help', when?: (el: Element) => boolean) {
  return {
    onMouseEnter: (e: React.MouseEvent) => {
      if (!when || when(e.currentTarget)) requestTip(e.currentTarget, content(), variant);
    },
    onMouseLeave: (e: React.MouseEvent) => leaveTip(e.currentTarget),
    onFocus: (e: React.FocusEvent) => {
      if ((e.target as Element).matches?.(':focus-visible') && (!when || when(e.currentTarget))) requestTip(e.currentTarget, content(), variant);
    },
    onBlur: () => closeTip(),
  };
}

// ---------------------------------------------------------------- grids

/** What a grid column shows on hover: help for its header, and per cell (optional). */
export interface ColumnTips<T> {
  help?: string | undefined;
  /** The cell's tooltip; `truncated` says whether the cell's text is cut off. */
  cell?: ((data: T, truncated: boolean) => { content: ReactNode; variant?: TipVariant } | undefined) | undefined;
}

type TipColDef<T> = ColDef<T> & { tips?: ColumnTips<T> };

/**
 * Column definitions for AG Grid with every tooltip moved to the shared host: AG Grid's own
 * tooltips are off. `headerTooltip` stays in our definitions (every column has help, M3b) and is
 * read from here.
 */
export function gridColumns<T>(cols: readonly TipColDef<T>[]): ColDef<T>[] {
  return cols.map(({ tips, headerTooltip, tooltipField: _f, tooltipValueGetter: _g, tooltipComponent: _c, ...rest }) => ({
    ...rest,
    context: { ...(rest.context as object | undefined), tips: { help: typeof headerTooltip === 'string' ? headerTooltip : undefined, ...tips } satisfies ColumnTips<T> },
  }));
}

const CELL_OR_HEADER = ['.ag-cell', '.ag-header-cell'].join(',');

export function isTruncated(cell: Element): boolean {
  const el = (cell.querySelector('.ag-cell-value') as HTMLElement | null) ?? (cell as HTMLElement);
  const inner = el.firstElementChild as HTMLElement | null;
  const over = (x: HTMLElement) => x.scrollWidth > x.clientWidth + 1 || x.scrollHeight > x.clientHeight + 1;
  // A cell with buttons cuts its text in an element of its own, deeper in.
  return over(el) || (!!inner && over(inner)) || [...el.querySelectorAll<HTMLElement>('.truncate')].some(over);
}

/**
 * Mouse handlers for the element around an AG Grid: one listener for every header and cell, so
 * nothing is added per cell.
 */
export function useGridTips<T>(api: React.RefObject<GridApi<T> | null>) {
  const at = useRef<Element | undefined>(undefined);
  return {
    onMouseOver(e: React.MouseEvent) {
      const target = e.target as Element;
      const cell = target.closest(CELL_OR_HEADER);
      if (cell === at.current) return;
      if (at.current) leaveTip(at.current);
      at.current = cell ?? undefined;
      if (!cell || !api.current) return;
      const colId = cell.getAttribute('col-id');
      if (!colId) return;
      const tips = (api.current.getColumnDef(colId)?.context as { tips?: ColumnTips<T> } | undefined)?.tips;
      if (cell.classList.contains('ag-header-cell')) {
        if (tips?.help) requestTip(cell, tips.help, 'help');
        return;
      }
      const rowId = cell.closest('.ag-row')?.getAttribute('row-id');
      const data = rowId === null || rowId === undefined ? undefined : api.current.getRowNode(rowId)?.data;
      if (data === undefined || !tips?.cell) return;
      // A cell being edited shows the editor, not a tooltip.
      if (cell.classList.contains('ag-cell-inline-editing') || cell.classList.contains('ag-cell-popup-editing')) return;
      const tip = tips.cell(data, isTruncated(cell));
      if (tip) requestTip(cell, tip.content, tip.variant ?? 'cell');
    },
    onMouseLeave() {
      if (at.current) leaveTip(at.current);
      at.current = undefined;
    },
  };
}
