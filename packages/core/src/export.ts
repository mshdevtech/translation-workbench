// Export to game format (§3 empty_policy). A translated row (by status, never by comparing
// with the source) writes its target; any other row is filled by the policy. Files are written
// with the source envelope, in source order, so an untouched file is byte-identical to its source.
import type { EmptyPolicy, ProjectConfig } from './config.ts';
import { EXPORT_DIR } from './config.ts';
import { joinPath, type ProjectFs } from './fs.ts';
import { CoreError } from './messages.ts';
import type { SourceRow } from './model.ts';
import { checkProject, projectQaContext } from './qa.ts';
import { isTranslated, type Project, type ProjectFile, screenTexts } from './project.ts';
import type { ScreenTexts } from './scripts.ts';

export interface ExportOptions {
  policy: EmptyPolicy;
  /** Reference id used by `fill-reference`. */
  reference?: string;
  /** What scripts compare with the screen (§5 `lua`). */
  screen?: ScreenTexts;
}

export interface ExportSummary {
  files: number;
  translated: number;
  fallback: number;
  written: string[];
}

export function exportOptions(project: Pick<Project, 'config' | 'files'>): ExportOptions {
  const config: ProjectConfig = project.config;
  const options: ExportOptions = { policy: config.emptyPolicy, screen: screenTexts(project) };
  const reference = config.emptyReference ?? config.languages.reference[0]?.id;
  if (config.emptyPolicy === 'fill-reference' && reference !== undefined) options.reference = reference;
  return options;
}

export function exportRows(file: ProjectFile, options: ExportOptions): { rows: SourceRow[]; translated: number } {
  let translated = 0;
  const rows = file.units.map((u) => {
    let text: string;
    if (isTranslated(u)) {
      text = u.target;
      translated++;
    } else if (u.flags.includes('keep-as-is')) {
      // The user's own decision for this row comes before the rule for rows nobody translated.
      text = u.source;
    } else if (options.policy === 'keep-empty') {
      text = '';
    } else if (options.policy === 'fill-reference' && options.reference !== undefined) {
      text = u.refs[options.reference] ?? u.source;
    } else {
      text = u.source;
    }
    return { key: u.key, text, extra: u.extra };
  });
  // A comparison with the screen says what the game says, or the script stops working.
  const listed = new Map(rows.map((r) => [r.key, r]));
  for (const { key, source } of file.screen) {
    const text = options.screen?.get(source);
    const row = listed.get(key);
    if (row) row.text = text ?? (row.text || source);
    else if (text !== undefined) {
      rows.push({ key, text, extra: {} });
      translated++;
    }
  }
  return { rows, translated };
}

export function exportFile(file: ProjectFile, options: ExportOptions): Uint8Array {
  return file.adapter.write(file.envelope, exportRows(file, options).rows);
}

/**
 * §9: a QA error blocks export. Thrown before anything is written; the UI lists the rows.
 * Warnings do not block.
 */
export function assertExportable(project: Project): void {
  const { summary } = checkProject(project, projectQaContext(project));
  if (summary.errorRows > 0) {
    throw new CoreError('export.qaErrors', { count: summary.errorRows, errors: summary.errors }, `export blocked: ${summary.errors} QA errors in ${summary.errorRows} rows`);
  }
}

export async function exportProject(fs: ProjectFs, project: Project): Promise<ExportSummary> {
  assertExportable(project);
  const options = exportOptions(project);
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
