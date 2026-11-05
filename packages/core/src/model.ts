// Core data model, SPEC §3. Pure types, no runtime dependencies.

/** BCP-47 language code, e.g. "en", "uk", "ru". Languages are data, never hard-wired. */
export type LangCode = string;

/** Id of a reference: its folder name under `refs/`, e.g. "ru" or "ru_origin". */
export type ReferenceId = string;

/** A reference text set. Two references may share a language (§3). */
export interface Reference {
  id: ReferenceId;
  lang: LangCode;
}

/** Languages configured for a project. Exactly one source, 0..n references, one target. */
export interface LanguageConfig {
  source: LangCode;
  reference: Reference[];
  target: LangCode;
}

/** Role an imported column takes (§3). */
export type ColumnRole =
  | 'source'
  | `reference:${ReferenceId}`
  | `base:${string}`
  | `mt:${string}`
  | 'target';

export const STATUSES = [
  'untranslated',
  'inherited',
  'mt',
  'edited',
  'reviewed',
  'needs-review',
] as const;
export type Status = (typeof STATUSES)[number];

export function isStatus(value: string): value is Status {
  return (STATUSES as readonly string[]).includes(value);
}

/** Where a target came from. Empty string means no target yet. */
export type Origin = `base:${string}` | 'tm' | 'deepl' | 'manual';

export function isOrigin(value: string): value is Origin {
  return value === 'tm' || value === 'deepl' || value === 'manual' || /^base:.+/.test(value);
}

/** One translatable row, joined from all columns (§3). */
export interface Unit {
  key: string;
  /** Origin file (path relative to its language folder), used to split output back. */
  file: string;
  source: string;
  /** Reference texts by reference id (not by language: two references may share one). */
  refs: Record<ReferenceId, string>;
  bases: Record<string, string>;
  mt: Record<string, string>;
  /** The user's translation. Empty means untranslated. */
  target: string;
  status: Status;
  origin: Origin | '';
  sourceHash: string;
  /** Source text before the last update changed it; empty otherwise (§4 work file, §10). */
  prevSource: string;
  flags: string[];
  note: string;
  /** Format-specific columns kept for export, such as `tooltip`. */
  extra: Record<string, string>;
}

/** A row as an adapter reads it from a game file, before any joining. */
export interface SourceRow {
  key: string;
  text: string;
  /** Other columns of the file, by column name (e.g. `tooltip`). */
  extra: Record<string, string>;
}
