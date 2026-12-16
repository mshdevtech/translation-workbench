// Back and Forward between views (M7 item 5), like a browser: going somewhere new drops the
// forward part; going to the place you are already at adds nothing.

export interface History<P> {
  entries: P[];
  index: number;
}

export function startHistory<P>(first: P): History<P> {
  return { entries: [first], index: 0 };
}

const LIMIT = 100;

export function push<P>(h: History<P>, place: P, same: (a: P, b: P) => boolean): History<P> {
  if (same(h.entries[h.index]!, place)) return h;
  const entries = [...h.entries.slice(0, h.index + 1), place].slice(-LIMIT);
  return { entries, index: entries.length - 1 };
}

/** Replaces the current place (for example the filter inside a view) without a new step. */
export function replace<P>(h: History<P>, place: P): History<P> {
  return { entries: h.entries.map((e, i) => (i === h.index ? place : e)), index: h.index };
}

export const canBack = (h: History<unknown>) => h.index > 0;
export const canForward = (h: History<unknown>) => h.index < h.entries.length - 1;
export function back<P>(h: History<P>): History<P> {
  return canBack(h) ? { ...h, index: h.index - 1 } : h;
}
export function forward<P>(h: History<P>): History<P> {
  return canForward(h) ? { ...h, index: h.index + 1 } : h;
}
export function current<P>(h: History<P>): P {
  return h.entries[h.index]!;
}
