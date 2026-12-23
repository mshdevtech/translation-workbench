// project.yaml, SPEC §4.
import { parse } from 'yaml';
import { CoreError, type CoreMessage, type MessageParams } from './messages.ts';
import type { LangCode, LanguageConfig, Reference, ReferenceId } from './model.ts';

export const EMPTY_POLICIES = ['fill-source', 'keep-empty', 'fill-reference'] as const;
export type EmptyPolicy = (typeof EMPTY_POLICIES)[number];

/** A folder inside each language folder, and the adapter that reads the files under it. */
export interface FolderConfig {
  path: string;
  adapter: string;
}

export interface BaseConfig {
  name: string;
  /** Folder relative to the project root. Default `bases/<name>`. */
  folder: string;
  /** Id of the older source version this base was made from (§4). Used by the first import (M2b). */
  madeFrom?: string;
  /** §4, §6: the base's translations enter the TM (M3). Default false. */
  tm: boolean;
}

export interface VersionConfig {
  id: string;
  sources: Record<LangCode, string>;
  refs: Record<ReferenceId, string>;
}

export interface CreditConfig {
  base: string;
  author: string;
  licence: string;
  url?: string;
}

/** §4 "Mods" (M9): the packs the project was made from, by place (`workshop:`, `data:` or `file:`). */
export interface PacksConfig {
  /** The original, in load order: a later pack replaces a file of the same path. */
  source: string[];
  references: Record<ReferenceId, string[]>;
  /** The existing translation mod to continue. */
  target?: string;
}

const PACK_PLACE = /^(?:workshop:\d+\/[^/\\:]+|data:[^/\\:]+\/[^/\\:]+|file:.+)\.pack$/i;
export const isPackPlace = (s: string): boolean => PACK_PLACE.test(s) && (s.startsWith('file:') || !s.includes('..'));

export interface ProjectConfig {
  game: string;
  languages: LanguageConfig;
  folders: FolderConfig[];
  versions: VersionConfig[];
  bases: BaseConfig[];
  emptyPolicy: EmptyPolicy;
  /** Reference used by `fill-reference`. Default: the first reference. */
  emptyReference?: ReferenceId;
  credits: CreditConfig[];
  /** `tm` thresholds (§4, §6 step 7), with the spec defaults. */
  tmSettings: TmSettings;
  /** `deepl` section (§4 caps, §7), with defaults. */
  deeplSettings: DeeplSettings;
  packs?: PacksConfig;
}

/** §7: DeepL caps and run defaults, from `deepl:` in project.yaml. */
export interface DeeplSettings {
  /** Hard stops in billed characters: per run, per calendar day (UTC), per project (all runs). */
  caps: { run: number; day: number; project: number };
  /** Default input language of a run: `source`, or a reference id. */
  input: string;
  /** Rows whose input reference is empty are sent from the source instead. */
  fallbackToSource: boolean;
  /** The DeepL glossary used read-only: `auto` (the one glossary for the run's language pair), `none`, or a glossary name. */
  glossary: string;
}

export const DEFAULT_DEEPL: DeeplSettings = {
  caps: { run: 20_000, day: 50_000, project: 450_000 },
  input: 'source',
  fallbackToSource: true,
  glossary: 'auto',
};

/** §6 step 7. Scores are edit-distance ratios; overlaps are shares of the query's trigrams. */
export interface TmSettings {
  /** At or above: proposed as target with flag fuzzy. Default 0.90. */
  propose: number;
  /** At or above (and below propose): shown as a suggestion only. Default 0.70. */
  suggest: number;
  /** Trigram overlap for the batch pass. Default 0.50. */
  overlapBatch: number;
  /** Trigram overlap for a single-row lookup (side panel). Default 0.30. */
  overlapLookup: number;
}

export const DEFAULT_TM: TmSettings = { propose: 0.9, suggest: 0.7, overlapBatch: 0.5, overlapLookup: 0.3 };
const TM_FIELDS: Record<string, keyof TmSettings> = { propose: 'propose', suggest: 'suggest', overlap_batch: 'overlapBatch', overlap_lookup: 'overlapLookup' };

/**
 * project.yaml problems. `issues` are codes with parameters for the UI to translate (M3b: core
 * holds no interface text); `problems` are the same in English, for the CLI, logs and tests.
 */
export class ProjectConfigError extends CoreError {
  readonly problems: string[];
  readonly issues: CoreMessage[];
  constructor(problems: string[], issues: CoreMessage[]) {
    super('config.invalid', { count: issues.length }, `project.yaml: ${problems.join('; ')}`);
    this.name = 'ProjectConfigError';
    this.problems = problems;
    this.issues = issues;
  }
}

/** Folder of the current source language, relative to the project root. */
export const sourceDir = (c: ProjectConfig) => `sources/${c.languages.source}`;
export const refDir = (id: ReferenceId) => `refs/${id}`;
export const workDir = (c: ProjectConfig) => `work/${c.languages.target}`;
export const EXPORT_DIR = 'export';

/** Adapters this build knows; config validation refuses others. */
export const KNOWN_ADAPTERS = ['tw-loc-tsv', 'lua'] as const;

const TOP_LEVEL = [
  'game', 'languages', 'folders', 'versions', 'bases', 'empty_policy', 'empty_reference', 'credits', 'tm', 'deepl', 'packs',
];

const BASE_FIELDS = ['name', 'folder', 'made_from', 'tm'];

/** Ids become folder names, so only safe characters. Language codes are BCP-47-like. */
const ID = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** YAML turns `2025-08` into a string but `2025` into a number; ids and codes are always text. */
const scalar = (v: unknown): string | undefined =>
  typeof v === 'string' ? v : typeof v === 'number' || v instanceof Date ? String(v) : undefined;

function safeRelative(p: string): boolean {
  if (p === '' || p.startsWith('/') || p.startsWith('\\') || /^[A-Za-z]:/.test(p)) return false;
  return !p.split(/[\\/]/).includes('..');
}

export function parseProjectYaml(text: string): ProjectConfig {
  let doc: unknown;
  try {
    doc = parse(text);
  } catch (e) {
    const detail = (e as Error).message.split('\n')[0] ?? '';
    throw new ProjectConfigError([`not valid YAML: ${detail}`], [{ code: 'config.invalidYaml', params: { detail } }]);
  }
  const problems: string[] = [];
  const issues: CoreMessage[] = [];
  const bad = (code: string, params: MessageParams, msg: string) => {
    problems.push(msg);
    issues.push({ code, params });
  };
  if (!isObj(doc)) throw new ProjectConfigError(['the file must be a mapping of fields'], [{ code: 'config.notMapping', params: { field: 'project.yaml' } }]);

  for (const k of Object.keys(doc)) if (!TOP_LEVEL.includes(k)) bad('config.unknownField', { field: k }, `unknown field "${k}"`);

  const id = (v: unknown, where: string): string => {
    const s = scalar(v);
    if (s === undefined || !ID.test(s)) {
      bad('config.invalidId', { field: where }, `${where} must be a name of letters, digits, "_", "-" or "."`);
      return '';
    }
    return s;
  };
  const relPath = (v: unknown, where: string): string => {
    const s = scalar(v);
    if (s === undefined || !safeRelative(s)) {
      bad('config.invalidPath', { field: where }, `${where} must be a relative path inside the project`);
      return '';
    }
    return s.replaceAll('\\', '/').replace(/\/+$/, '');
  };
  const list = (v: unknown, where: string): unknown[] => {
    if (v === undefined || v === null) return [];
    if (!Array.isArray(v)) {
      bad('config.notList', { field: where }, `${where} must be a list`);
      return [];
    }
    return v;
  };
  const pathMap = (v: unknown, where: string): Record<string, string> => {
    const out: Record<string, string> = {};
    if (v === undefined) return out;
    if (!isObj(v)) {
      bad('config.notMapping', { field: where }, `${where} must be a mapping`);
      return out;
    }
    for (const [k, p] of Object.entries(v)) out[id(k, `${where} key`)] = relPath(p, `${where}.${k}`);
    return out;
  };

  const game = scalar(doc.game) ?? (bad('config.required', { field: 'game' }, 'game is required'), '');

  // languages
  const langs = isObj(doc.languages) ? doc.languages : (bad('config.required', { field: 'languages' }, 'languages is required'), {} as Obj);
  const source = id(langs.source, 'languages.source');
  const target = id(langs.target, 'languages.target');
  const reference: Reference[] = [];
  list(langs.reference, 'languages.reference').forEach((r, i) => {
    if (!isObj(r)) return void bad('config.notMapping', { field: `languages.reference[${i}]` }, `languages.reference[${i}] must be { id, lang }`);
    const ref = { id: id(r.id, `languages.reference[${i}].id`), lang: id(r.lang, `languages.reference[${i}].lang`) };
    if (reference.some((x) => x.id === ref.id)) bad('config.duplicate', { field: 'languages.reference', value: ref.id }, `duplicate reference id "${ref.id}"`);
    reference.push(ref);
  });

  // folders
  const folders: FolderConfig[] = [];
  list(doc.folders, 'folders').forEach((f, i) => {
    if (!isObj(f)) return void bad('config.notMapping', { field: `folders[${i}]` }, `folders[${i}] must be { path, adapter }`);
    const adapter = scalar(f.adapter) ?? '';
    if (!(KNOWN_ADAPTERS as readonly string[]).includes(adapter)) bad('config.unknownAdapter', { field: `folders[${i}]`, value: adapter }, `folders[${i}]: unknown adapter "${adapter}"`);
    folders.push({ path: relPath(f.path, `folders[${i}].path`), adapter });
  });
  if (doc.folders !== undefined && folders.length === 0 && Array.isArray(doc.folders)) bad('config.emptyList', { field: 'folders' }, 'folders must not be empty');
  if (doc.folders === undefined) bad('config.required', { field: 'folders' }, 'folders is required');

  // versions
  const versions: VersionConfig[] = [];
  list(doc.versions, 'versions').forEach((v, i) => {
    if (!isObj(v)) return void bad('config.notMapping', { field: `versions[${i}]` }, `versions[${i}] must be a mapping`);
    const vid = id(v.id, `versions[${i}].id`);
    if (versions.some((x) => x.id === vid)) bad('config.duplicate', { field: 'versions', value: vid }, `duplicate version id "${vid}"`);
    versions.push({ id: vid, sources: pathMap(v.sources, `versions[${i}].sources`), refs: pathMap(v.refs, `versions[${i}].refs`) });
  });

  // bases
  const bases: BaseConfig[] = [];
  list(doc.bases, 'bases').forEach((b, i) => {
    if (!isObj(b)) return void bad('config.notMapping', { field: `bases[${i}]` }, `bases[${i}] must be a mapping`);
    const name = id(b.name, `bases[${i}].name`);
    if (bases.some((x) => x.name === name)) bad('config.duplicate', { field: 'bases', value: name }, `duplicate base name "${name}"`);
    for (const k of Object.keys(b)) if (!BASE_FIELDS.includes(k)) bad('config.unknownField', { field: `bases[${i}].${k}` }, `bases[${i}]: unknown field "${k}"`);
    if (b.tm !== undefined && typeof b.tm !== 'boolean') bad('config.notBoolean', { field: `bases[${i}].tm` }, `bases[${i}].tm must be true or false`);
    const base: BaseConfig = {
      name,
      folder: b.folder === undefined ? `bases/${name}` : relPath(b.folder, `bases[${i}].folder`),
      tm: b.tm === true,
    };
    if (b.made_from !== undefined) {
      const m = scalar(b.made_from) ?? '';
      if (!versions.some((v) => v.id === m)) bad('config.unknownVersion', { field: `bases[${i}].made_from`, value: m }, `bases[${i}]: made_from "${m}" is not a declared version`);
      base.madeFrom = m;
    }
    bases.push(base);
  });

  // empty policy
  const policy = doc.empty_policy === undefined ? 'fill-source' : scalar(doc.empty_policy);
  if (!(EMPTY_POLICIES as readonly (string | undefined)[]).includes(policy)) {
    bad('config.oneOf', { field: 'empty_policy', values: EMPTY_POLICIES.join(', ') }, `empty_policy must be one of ${EMPTY_POLICIES.join(', ')}`);
  }
  let emptyReference: string | undefined;
  if (doc.empty_reference !== undefined) {
    emptyReference = scalar(doc.empty_reference) ?? '';
    if (!reference.some((r) => r.id === emptyReference)) bad('config.unknownReference', { field: 'empty_reference', value: emptyReference }, `empty_reference "${emptyReference}" is not a declared reference`);
  }
  if (policy === 'fill-reference' && reference.length === 0) bad('config.needsReference', {}, 'fill-reference needs a reference in languages.reference');

  // credits
  const credits: CreditConfig[] = [];
  list(doc.credits, 'credits').forEach((c, i) => {
    if (!isObj(c)) return void bad('config.notMapping', { field: `credits[${i}]` }, `credits[${i}] must be a mapping`);
    const credit: CreditConfig = {
      base: scalar(c.base) ?? (bad('config.required', { field: `credits[${i}].base` }, `credits[${i}].base is required`), ''),
      author: scalar(c.author) ?? (bad('config.required', { field: `credits[${i}].author` }, `credits[${i}].author is required`), ''),
      licence: scalar(c.licence) ?? (bad('config.required', { field: `credits[${i}].licence` }, `credits[${i}].licence is required`), ''),
    };
    const url = scalar(c.url);
    if (url !== undefined) credit.url = url;
    credits.push(credit);
  });

  // tm thresholds
  const tmSettings: TmSettings = { ...DEFAULT_TM };
  if (doc.tm !== undefined) {
    if (!isObj(doc.tm)) bad('config.notMapping', { field: 'tm' }, 'tm must be a mapping');
    else {
      for (const [k, v] of Object.entries(doc.tm)) {
        const field = TM_FIELDS[k];
        if (!field) {
          bad('config.unknownField', { field: `tm.${k}` }, `tm: unknown field "${k}"`);
          continue;
        }
        if (typeof v !== 'number' || v < 0 || v > 1) bad('config.notRatio', { field: `tm.${k}` }, `tm.${k} must be a number from 0 to 1`);
        else tmSettings[field] = v;
      }
      if (tmSettings.suggest > tmSettings.propose) bad('config.suggestAbovePropose', {}, 'tm.suggest must not be above tm.propose');
    }
  }

  // deepl (§7)
  const deeplSettings: DeeplSettings = { ...DEFAULT_DEEPL, caps: { ...DEFAULT_DEEPL.caps } };
  if (doc.deepl !== undefined) {
    if (!isObj(doc.deepl)) bad('config.notMapping', { field: 'deepl' }, 'deepl must be a mapping');
    else {
      for (const [k, v] of Object.entries(doc.deepl)) {
        if (k === 'caps') {
          if (!isObj(v)) {
            bad('config.notMapping', { field: 'deepl.caps' }, 'deepl.caps must be a mapping');
            continue;
          }
          for (const [c, n] of Object.entries(v)) {
            if (c !== 'run' && c !== 'day' && c !== 'project') bad('config.unknownField', { field: `deepl.caps.${c}` }, `deepl.caps: unknown field "${c}"`);
            else if (typeof n !== 'number' || !Number.isInteger(n) || n < 0) bad('config.notCount', { field: `deepl.caps.${c}` }, `deepl.caps.${c} must be a whole number of characters`);
            else deeplSettings.caps[c] = n;
          }
        } else if (k === 'input') {
          const s = scalar(v);
          if (s === undefined || (s !== 'source' && !reference.some((r) => r.id === s))) {
            bad('config.unknownReference', { field: 'deepl.input', value: String(v) }, `deepl.input "${String(v)}" must be source or a declared reference`);
          } else deeplSettings.input = s;
        } else if (k === 'fallback_to_source') {
          if (typeof v !== 'boolean') bad('config.notBoolean', { field: 'deepl.fallback_to_source' }, 'deepl.fallback_to_source must be true or false');
          else deeplSettings.fallbackToSource = v;
        } else if (k === 'glossary') {
          const s = scalar(v);
          if (s === undefined || s.trim() === '') bad('config.required', { field: 'deepl.glossary' }, 'deepl.glossary must be auto, none or a glossary name');
          else deeplSettings.glossary = s.trim();
        } else bad('config.unknownField', { field: `deepl.${k}` }, `deepl: unknown field "${k}"`);
      }
    }
  }

  // packs (M9)
  let packs: PacksConfig | undefined;
  if (doc.packs !== undefined) {
    if (!isObj(doc.packs)) bad('config.notMapping', { field: 'packs' }, 'packs must be a mapping');
    else {
      const place = (v: unknown, where: string): string => {
        const s = scalar(v) ?? '';
        if (!isPackPlace(s)) bad('config.packPlace', { field: where, value: s }, `${where} "${s}" must be workshop:<id>/<name>.pack, data:<game folder>/<name>.pack or file:<path>.pack`);
        return s;
      };
      const places = (v: unknown, where: string) => list(v, where).map((x, i) => place(x, `${where}[${i}]`));
      for (const k of Object.keys(doc.packs)) if (!['source', 'references', 'target'].includes(k)) bad('config.unknownField', { field: `packs.${k}` }, `packs: unknown field "${k}"`);
      packs = { source: places(doc.packs.source, 'packs.source'), references: {} };
      if (packs.source.length === 0) bad('config.emptyList', { field: 'packs.source' }, 'packs.source must not be empty');
      const refs = doc.packs.references ?? {};
      if (!isObj(refs)) bad('config.notMapping', { field: 'packs.references' }, 'packs.references must be a mapping');
      else {
        for (const [k, v] of Object.entries(refs)) {
          if (!reference.some((r) => r.id === k)) bad('config.unknownReference', { field: 'packs.references', value: k }, `packs.references "${k}" is not a declared reference`);
          packs.references[k] = places(v, `packs.references.${k}`);
        }
      }
      if (doc.packs.target !== undefined) packs.target = place(doc.packs.target, 'packs.target');
    }
  }

  if (problems.length > 0) throw new ProjectConfigError(problems, issues);
  const config: ProjectConfig = {
    game,
    languages: { source, reference, target },
    folders,
    versions,
    bases,
    emptyPolicy: policy as EmptyPolicy,
    credits,
    tmSettings,
    deeplSettings,
  };
  if (emptyReference !== undefined) config.emptyReference = emptyReference;
  if (packs !== undefined) config.packs = packs;
  return config;
}

export type { Reference };
