// Where a popup goes (M8 items 2, 3 and 15): tooltips, context menus and submenus. Pure: tested
// without a browser. A tooltip never covers the element it explains: it goes below it with a gap,
// or above, or to a side when neither fits, and it is always kept inside the window.

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}
export interface Size {
  width: number;
  height: number;
}

/** Space kept between a popup and the window edge, and between a tooltip and its element. */
export const MARGIN = 8;
export const GAP = 8;

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, Math.max(min, max)));

/**
 * A tooltip for `anchor`: below it if it fits, else above, else to the right, else to the left;
 * in the last resort below and shifted to fit. The other axis is aligned to the anchor's start and
 * shifted to stay inside the window.
 */
export function placeTooltip(anchor: Rect, tip: Size, view: Size): { left: number; top: number; side: 'below' | 'above' | 'right' | 'left' } {
  const right = anchor.left + anchor.width;
  const bottom = anchor.top + anchor.height;
  const x = clamp(anchor.left, MARGIN, view.width - tip.width - MARGIN);
  const y = clamp(anchor.top, MARGIN, view.height - tip.height - MARGIN);
  if (bottom + GAP + tip.height + MARGIN <= view.height) return { left: x, top: bottom + GAP, side: 'below' };
  if (anchor.top - GAP - tip.height >= MARGIN) return { left: x, top: anchor.top - GAP - tip.height, side: 'above' };
  if (right + GAP + tip.width + MARGIN <= view.width) return { left: right + GAP, top: y, side: 'right' };
  if (anchor.left - GAP - tip.width >= MARGIN) return { left: anchor.left - GAP - tip.width, top: y, side: 'left' };
  return { left: x, top: clamp(bottom + GAP, MARGIN, view.height - tip.height - MARGIN), side: 'below' };
}

/** A menu opened at a point (right click): down and right of it, flipped where it would leave the window. */
export function placeMenu(at: { x: number; y: number }, menu: Size, view: Size): { left: number; top: number } {
  const left = at.x + menu.width + MARGIN <= view.width ? at.x : at.x - menu.width;
  const top = at.y + menu.height + MARGIN <= view.height ? at.y : at.y - menu.height;
  return { left: clamp(left, MARGIN, view.width - menu.width - MARGIN), top: clamp(top, MARGIN, view.height - menu.height - MARGIN) };
}

/** A submenu next to its item: to the right, or to the left when the right has no room. */
export function placeSubmenu(item: Rect, menu: Size, view: Size): { left: number; top: number } {
  const right = item.left + item.width;
  const left = right + menu.width + MARGIN <= view.width ? right : item.left - menu.width;
  return { left: clamp(left, MARGIN, view.width - menu.width - MARGIN), top: clamp(item.top, MARGIN, view.height - menu.height - MARGIN) };
}
