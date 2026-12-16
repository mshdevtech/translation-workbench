// How much of a file each reference covers (M8 item 8): rows with reference text out of all rows.
// A reference that covers none of a file's rows still gets its column, with a note saying why it
// is empty, instead of a column that silently stays blank. Pure: tested.
import type { Project, ProjectFile } from '@tw/core';

export interface Coverage {
  id: string;
  rows: number;
  total: number;
}

export function fileCoverage(file: Pick<ProjectFile, 'units'>, refIds: readonly string[]): Coverage[] {
  return refIds.map((id) => ({
    id,
    total: file.units.length,
    rows: file.units.reduce((n, u) => n + (u.refs[id] !== undefined && u.refs[id] !== '' ? 1 : 0), 0),
  }));
}

export function projectCoverage(project: Pick<Project, 'files' | 'config'>): Coverage[] {
  const ids = project.config.languages.reference.map((r) => r.id);
  const out = ids.map((id) => ({ id, rows: 0, total: 0 }));
  for (const f of project.files) {
    fileCoverage(f, ids).forEach((c, i) => {
      out[i]!.rows += c.rows;
      out[i]!.total += c.total;
    });
  }
  return out;
}
