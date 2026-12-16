// Undo for translation changes (M8 item 6): every change to rows (an edit, a paste, a fix, a
// machine draft, a reset, a bulk action) is one step that remembers what the rows were before.
// One Undo puts the whole step back. Pure: tested.

export interface UndoStep<R> {
  /** What the step did, for the Edit menu ("Undo: Fix 12 rows"). */
  label: string;
  rows: R[];
}

export const UNDO_LIMIT = 100;

export function pushStep<R>(stack: readonly UndoStep<R>[], step: UndoStep<R>): UndoStep<R>[] {
  if (step.rows.length === 0) return [...stack];
  return [...stack, step].slice(-UNDO_LIMIT);
}

export function popStep<R>(stack: readonly UndoStep<R>[]): { step: UndoStep<R> | undefined; rest: UndoStep<R>[] } {
  return { step: stack.at(-1), rest: stack.slice(0, -1) };
}
