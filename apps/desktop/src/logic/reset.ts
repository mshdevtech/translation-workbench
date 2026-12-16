// Tools → Reset project (M8 item 13): which files each choice removes. Pure: tested. The project's
// inputs (sources, references, bases, older versions, project.yaml, the glossary and the style
// file, the key in .env) and earlier backups are never on the list, whatever is chosen.
import { STATE_PATH } from './projectState.ts';

export const RESET_PARTS = ['caches', 'deepl', 'state', 'work'] as const;
export type ResetPart = (typeof RESET_PARTS)[number];

/** Parts that delete the user's own work: they need the project name typed to confirm. */
export const DESTRUCTIVE: ReadonlySet<ResetPart> = new Set<ResetPart>(['work', 'deepl']);

export const BACKUP_DIR = 'backups';
const PROTECTED = /^(sources|refs|bases|versions|backups)\/|^(project\.yaml|glossary\.tsv|style\.yaml|\.env|\.gitignore|\.gitattributes)$/;

export const isProtected = (path: string) => PROTECTED.test(path);

/** The part a project file belongs to, if any part removes it. */
export function partOf(path: string): ResetPart | undefined {
  if (isProtected(path)) return undefined;
  if (path === STATE_PATH) return 'state';
  if (path.startsWith('.cache/deepl/')) return 'deepl';
  if (path.startsWith('.cache/')) return 'caches';
  if (path.startsWith('work/')) return 'work';
  return undefined;
}

/** The files the chosen parts remove, from the list of every file in the project. */
export function resetPlan(paths: readonly string[], parts: ReadonlySet<ResetPart>): string[] {
  return paths.filter((p) => {
    const part = partOf(p);
    return part !== undefined && parts.has(part);
  });
}

/** A backup folder name from a date: backups/work-2026-12-16-1405. */
export function backupFolder(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${BACKUP_DIR}/work-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** The project name typed to confirm: compared without case and surrounding spaces. */
export const nameConfirmed = (typed: string, name: string) => typed.trim().toLocaleLowerCase() === name.trim().toLocaleLowerCase() && name.trim() !== '';
