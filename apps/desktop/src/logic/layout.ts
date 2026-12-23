// Resizable panels (M8 item 11): the left navigation, the file list, and the height of the rows under
// the groups in All rows. Sizes are remembered per project; a size from storage or a drag is kept between the panel's minimum and maximum.

export const PANELS = {
  nav: { min: 120, max: 320, initial: 200 },
  files: { min: 200, max: 560, initial: 288 },
  members: { min: 120, max: 1200, initial: 300 },
} as const;
export type Panel = keyof typeof PANELS;

export function clampWidth(panel: Panel, width: number): number {
  const p = PANELS[panel];
  if (!Number.isFinite(width)) return p.initial;
  return Math.round(Math.max(p.min, Math.min(p.max, width)));
}

/** The arrow keys on a focused handle move it by 16 px (64 with Shift). */
export function keyStep(key: string, shift: boolean): number {
  const step = shift ? 64 : 16;
  return key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0;
}

/** The same for a panel at the bottom, whose handle is its upper edge: up makes it higher. */
export function keyStepUp(key: string, shift: boolean): number {
  const step = shift ? 64 : 16;
  return key === 'ArrowUp' ? step : key === 'ArrowDown' ? -step : 0;
}
