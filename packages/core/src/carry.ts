// Work done in one project folder, taken into another one of the same mod (M9): what a person
// wrote or accepted, and what DeepL was paid for. A text that came from a published translation is
// taken only where the new project has none.
import { mergeDeeplCache } from './deepl.ts';
import type { ProjectFs, ReadFs } from './fs.ts';
import { sourceHash } from './hash.ts';
import type { Unit } from './model.ts';
import { isTranslated, loadProject, type Project, saveWorkFile } from './project.ts';

export interface CarryReport {
  /** Rows filled with their old translation and status. */
  taken: number;
  /** Rows whose original text changed since: filled, and sent to review. */
  review: number;
  /** DeepL results added to this project's own, so they are not paid for again. */
  drafts: number;
}

const ownWork = (u: Unit): boolean => u.target !== '' && u.status !== 'untranslated' && (u.status === 'edited' || u.status === 'reviewed' || u.origin === 'deepl' || u.origin === 'manual' || u.origin === 'tm');
/** A row nobody has worked on in the new project. */
const free = (u: Unit): boolean => u.note === '' && (!isTranslated(u) || !ownWork(u));

/** Takes the work of the project in `from`. Nothing in `from` is changed. */
export async function carryWork(fs: ProjectFs, project: Project, from: ReadFs): Promise<{ project: Project; report: CarryReport }> {
  const old = await loadProject({ list: (d) => from.list(d), read: (p) => from.read(p), write: readOnly, remove: readOnly });
  const report: CarryReport = { taken: 0, review: 0, drafts: 0 };
  const byKey = new Map<string, Unit>();
  /** One translation of an original text, when the old project always used the same. */
  const byText = new Map<string, Unit | null>();
  for (const f of old.files) {
    for (const u of f.units) {
      if (!isTranslated(u) || u.target === '') continue;
      byKey.set(`${f.path}\0${u.key}`, u);
      if (!ownWork(u)) continue;
      const known = byText.get(u.source);
      byText.set(u.source, known === undefined || known?.target === u.target ? u : null);
    }
  }
  for (const f of project.files) {
    let touched = false;
    const units = f.units.map((u) => {
      if (!free(u)) return u;
      const same = byKey.get(`${f.path}\0${u.key}`);
      const w = isTranslated(u) ? (same && ownWork(same) && same.source === u.source ? same : undefined) : same?.source === u.source ? same : (byText.get(u.source) ?? same);
      if (!w) return u;
      const changed = w.source !== u.source;
      if (changed) report.review++;
      else report.taken++;
      touched = true;
      return {
        ...u,
        target: w.target,
        origin: w.origin,
        note: w.note,
        flags: [...w.flags],
        status: changed ? ('needs-review' as const) : w.status,
        prevSource: changed ? w.source : w.prevSource,
        sourceHash: sourceHash(u.source),
      };
    });
    if (touched) await saveWorkFile(fs, project.config, { ...f, units });
  }
  report.drafts = await mergeDeeplCache(fs, from);
  return { project: await loadProject(fs), report };
}

const readOnly = async (): Promise<never> => {
  throw new Error('the other project is only read');
};
