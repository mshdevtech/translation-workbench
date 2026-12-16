// Resizable panels (M8 item 11): the left navigation and the file list. Widths are remembered per
// project; a width from storage or a drag is kept between the panel's minimum and maximum.

export const PANELS = {
  nav: { min: 120, max: 320, initial: 160 },
  files: { min: 200, max: 560, initial: 288 },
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
