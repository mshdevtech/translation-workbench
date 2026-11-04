// Export to game format (§3 empty_policy). A translated row (by status, never by comparing
// with the source) writes its target; any other row is filled by the policy. Files are written
// with the source envelope, in source order, so an untouched file is byte-identical to its source.
import type { EmptyPolicy, ProjectConfig } from './config.ts';
import { EXPORT_DIR } from './config.ts';
import { joinPath, type ProjectFs } from './fs.ts';
import type { SourceRow } from './model.ts';
import { isTranslated, type Project, type ProjectFile } from './project.ts';

export interface ExportOptions {
  policy: EmptyPolicy;
  /** Reference id used by `fill-reference`. */
  reference?: string;
}

export interface ExportSummary {
  files: number;
  translated: number;
  fallback: number;
  written: string[];
}

export function exportOptions(config: ProjectConfig): ExportOptions {
  const options: ExportOptions = { policy: config.emptyPolicy };
  const reference = config.emptyReference ?? config.languages.reference[0]?.id;
  if (config.emptyPolicy === 'fill-reference' && reference !== undefined) options.reference = reference;
  return options;
}

function exportRows(file: ProjectFile, options: ExportOptions): { rows: SourceRow[]; translated: number } {
  let translated = 0;
  const rows = file.units.map((u) => {
    let text: string;
    if (isTranslated(u)) {
      text = u.target;
      translated++;
    } else if (options.policy === 'keep-empty') {
      text = '';
    } else if (options.policy === 'fill-reference' && options.reference !== undefined) {
      text = u.refs[options.reference] ?? u.source;
    } else {
      text = u.source;
    }
    return { key: u.key, text, extra: u.extra };
  });
  return { rows, translated };
}

export function exportFile(file: ProjectFile, options: ExportOptions): Uint8Array {
  return file.adapter.write(file.envelope, exportRows(file, options).rows);
}

export async function exportProject(fs: ProjectFs, project: Project): Promise<ExportSummary> {
  const options = exportOptions(project.config);
  const summary: ExportSummary = { files: 0, translated: 0, fallback: 0, written: [] };
  await Promise.all(
    project.files.map(async (file) => {
      const { rows, translated } = exportRows(file, options);
      const path = joinPath(EXPORT_DIR, file.path);
      await fs.write(path, file.adapter.write(file.envelope, rows));
      summary.files++;
      summary.translated += translated;
      summary.fallback += rows.length - translated;
      summary.written.push(path);
    }),
  );
  summary.written.sort();
  return summary;
}
