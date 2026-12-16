// The project checklist on the Home view (M7 item 4): seven steps in order, each one's state
// computed from the project, never stored as a tick. Pure: tested without a UI.
import { filesForFirstImport, type Project, skipReason } from '@tw/core';

export const STEPS = ['sources', 'base', 'prepare', 'review', 'translate', 'qa', 'export'] as const;
export type StepId = (typeof STEPS)[number];
/** todo: not done yet; done; attention: something to look at; skip: not needed in this project. */
export type StepState = 'todo' | 'done' | 'attention' | 'skip';

export interface Step {
  id: StepId;
  state: StepState;
  /** What the state is about: files to import, rows to review, errors… */
  count: number;
}

export interface ChecklistFacts {
  files: number;
  /** Source files no adapter reads (for example .lua before the lua folders are listed). */
  skippedFiles: number;
  bases: number;
  /** Files with nothing from the base yet: all of them before the first import. */
  filesForFirstImport: number;
  /** Rows autoprepare touched (TM or base), or a remembered autoprepare run. */
  prepared: boolean;
  /** Suggestions waiting for a person: needs-review rows, fuzzy and choose. */
  toReview: number;
  /** Untranslated rows a person has to translate (not placeholders, not keep-as-is). */
  untranslated: number;
  /** QA has run (it runs after load). */
  qaReady: boolean;
  qaErrors: number;
  /** When the project was last exported, if ever; and whether rows changed since. */
  exported: boolean;
  changedSinceExport: boolean;
}

export function checklist(f: ChecklistFacts): Step[] {
  const step = (id: StepId, state: StepState, count = 0): Step => ({ id, state, count });
  return [
    f.files === 0 ? step('sources', 'attention') : f.skippedFiles > 0 ? step('sources', 'attention', f.skippedFiles) : step('sources', 'done', f.files),
    f.bases === 0
      ? step('base', 'skip')
      : f.filesForFirstImport === 0
        ? step('base', 'done')
        : f.filesForFirstImport < f.files
          ? step('base', 'attention', f.filesForFirstImport)
          : step('base', 'todo', f.filesForFirstImport),
    f.prepared || f.untranslated === 0 ? step('prepare', 'done') : step('prepare', 'todo', f.untranslated),
    // Nothing to review is done once autoprepare ran or nothing is left to fill (never-green trap).
    f.toReview > 0 ? step('review', 'attention', f.toReview) : f.prepared || f.untranslated === 0 ? step('review', 'done') : step('review', 'todo'),
    f.untranslated === 0 ? step('translate', 'done') : step('translate', 'todo', f.untranslated),
    !f.qaReady ? step('qa', 'todo') : f.qaErrors > 0 ? step('qa', 'attention', f.qaErrors) : step('qa', 'done'),
    !f.exported ? step('export', 'todo') : f.changedSinceExport ? step('export', 'attention') : step('export', 'done'),
  ];
}

const isSuggestion = (flags: readonly string[]) => flags.some((x) => x === 'choose' || x === 'fuzzy' || x.startsWith('fuzzy:'));

/** The facts of a loaded project; `extra` comes from the store and remembered choices. */
/**
 * Files the first import can still fill: nothing translated yet, and the base has text for at
 * least one row. Files the base does not cover (and files with no rows) never count, or the base
 * step could never be done.
 */
export function filesBaseCanFill(project: Pick<Project, 'files'>): string[] {
  const open = new Set(filesForFirstImport(project));
  return project.files
    .filter((f) => open.has(f.path) && f.units.some((u) => Object.values(u.bases).some((t) => t !== undefined && t !== '')))
    .map((f) => f.path);
}

export function projectFacts(
  project: Project,
  extra: { qaReady: boolean; qaErrors: number; preparedBefore: boolean; exported: boolean; changedSinceExport: boolean },
): ChecklistFacts {
  let untranslated = 0;
  let toReview = 0;
  let touched = false;
  for (const file of project.files) {
    for (const u of file.units) {
      if (u.status === 'untranslated' && skipReason(u) === undefined && !u.flags.includes('keep-as-is')) untranslated++;
      if (u.status === 'needs-review' || isSuggestion(u.flags)) toReview++;
      if (u.origin === 'tm' || isSuggestion(u.flags)) touched = true;
    }
  }
  return {
    files: project.files.length,
    skippedFiles: project.report.skippedFiles.length,
    bases: project.config.bases.length,
    filesForFirstImport: project.config.bases.length > 0 ? filesBaseCanFill(project).length : 0,
    prepared: extra.preparedBefore || touched,
    toReview,
    untranslated,
    qaReady: extra.qaReady,
    qaErrors: extra.qaErrors,
    exported: extra.exported,
    changedSinceExport: extra.changedSinceExport,
  };
}
