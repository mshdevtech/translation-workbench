// Copying from a grid of rows (M8 item 6): a cell, whole rows, or a dragged range of cells, as the
// text the grid shows, tab-separated. The clipboard API is used when the page may; otherwise the
// older copy command.
import type { Unit } from '@tw/core';
import type { Column, GridApi, IRowNode } from 'ag-grid-community';
import { type CellRange, rangeBounds, toTsv } from '../logic/copy.ts';

/** Columns that hold text to copy, in display order (not the checkbox column). */
export function dataColumns(api: GridApi<Unit>): Column[] {
  return (api.getAllDisplayedColumns() ?? []).filter((c) => !c.getColId().startsWith('ag-Grid-'));
}

export function cellText(api: GridApi<Unit>, node: IRowNode<Unit>, colId: string): string {
  const v: unknown = api.getCellValue({ rowNode: node, colKey: colId, useFormatter: true });
  return v === undefined || v === null ? '' : String(v);
}

export function rowsTsv(api: GridApi<Unit>, nodes: readonly IRowNode<Unit>[]): string {
  const cols = dataColumns(api);
  return toTsv(nodes.map((n) => cols.map((c) => cellText(api, n, c.getColId()))));
}

export function rangeTsv(api: GridApi<Unit>, range: CellRange): string {
  const cols = dataColumns(api).map((c) => c.getColId());
  const b = rangeBounds(range, cols);
  const out: string[][] = [];
  for (let i = b.rows[0]; i <= b.rows[1]; i++) {
    const node = api.getDisplayedRowAtIndex(i);
    if (node) out.push(b.cols.map((c) => cellText(api, node, c)));
  }
  return toTsv(out);
}

export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    /* not allowed here: fall back to the copy command */
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  document.execCommand('copy');
  area.remove();
}
