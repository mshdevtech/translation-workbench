// What the project remembers about its own progress (M8 item 12), in .cache/state.json inside the
// project folder, never in the work files: when autoprepare last ran, when the project was last
// exported, and the checklist steps the user marked done or skipped by hand. Pure: tested.
import type { Step, StepId } from './checklist.ts';
import { STEPS } from './checklist.ts';

export const STATE_PATH = '.cache/state.json';

export type StepMark = 'done' | 'skip';

export interface ProjectState {
  /** When autoprepare last ran (ms since epoch), even if it changed nothing. */
  preparedAt?: number | undefined;
  exportedAt?: number | undefined;
  /** Update dates of the mod versions the project has, by pack place (M9 step 3). */
  packs?: Record<string, number> | undefined;
  /** The pack last put into the game from here (M9 step 4). */
  installed?: { place: string; size: number; modified: number } | undefined;
  marks: Partial<Record<StepId, StepMark>>;
}

export const EMPTY_STATE: ProjectState = { marks: {} };

/** Steps whose state the app cannot fully compute, so the user may mark them done or skip them. */
export const MARKABLE: ReadonlySet<StepId> = new Set<StepId>(['sources', 'base', 'prepare', 'review', 'export']);

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined);

/** Reads state.json; anything unreadable counts as nothing remembered. */
export function parseState(text: string | undefined): ProjectState {
  if (!text) return { marks: {} };
  try {
    const v = JSON.parse(text) as Record<string, unknown>;
    const marks: ProjectState['marks'] = {};
    const m = v.marks;
    if (m && typeof m === 'object') {
      for (const [k, x] of Object.entries(m as Record<string, unknown>)) {
        if ((STEPS as readonly string[]).includes(k) && MARKABLE.has(k as StepId) && (x === 'done' || x === 'skip')) marks[k as StepId] = x;
      }
    }
    const state: ProjectState = { preparedAt: num(v.preparedAt), exportedAt: num(v.exportedAt), marks };
    if (v.packs && typeof v.packs === 'object') {
      state.packs = Object.fromEntries(Object.entries(v.packs as Record<string, unknown>).filter((e): e is [string, number] => typeof e[1] === 'number' && e[1] >= 0));
    }
    const i = v.installed as Record<string, unknown> | undefined;
    if (i && typeof i.place === 'string' && num(i.size) && num(i.modified)) state.installed = { place: i.place, size: num(i.size)!, modified: num(i.modified)! };
    return state;
  } catch {
    return { marks: {} };
  }
}

export function serializeState(s: ProjectState): string {
  return `${JSON.stringify({ preparedAt: s.preparedAt, exportedAt: s.exportedAt, packs: s.packs, installed: s.installed, marks: s.marks }, null, 2)}\n`;
}

/** The checklist with the user's marks applied: a mark wins over the computed state. */
export function withMarks(steps: Step[], marks: ProjectState['marks']): (Step & { marked?: StepMark | undefined })[] {
  return steps.map((s) => {
    const mark = MARKABLE.has(s.id) ? marks[s.id] : undefined;
    return mark ? { ...s, state: mark === 'done' ? 'done' : 'skip', marked: mark } : s;
  });
}
