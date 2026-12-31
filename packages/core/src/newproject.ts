// New project (SPEC §4 layout, §8 setup dialogs). The app asks for a folder and the game files;
// core works out the folders and their adapters, writes project.yaml, and copies in only the files
// an adapter reads (a mod extract also holds models and textures, which are not text).
import { luaAdapter } from './adapters/lua.ts';
import { twLocTsv } from './adapters/tw-loc-tsv.ts';
import type { EmptyPolicy, FolderConfig } from './config.ts';
import { joinPath, type ProjectFs, type ReadFs } from './fs.ts';
import { type CoreMessage, msg } from './messages.ts';

const ADAPTERS = [twLocTsv, luaAdapter];

/** The adapter id for a file, or undefined when no adapter reads it. */
const adapterFor = (path: string) => ADAPTERS.find((a) => a.detect(path))?.id;

/**
 * Folders for project.yaml: each top folder gets the adapter of its files. A folder whose files
 * need different adapters is split one level deeper, as often as needed. Sorted by path.
 */
export function detectFolders(paths: readonly string[]): FolderConfig[] {
  const out: FolderConfig[] = [];
  const walk = (files: string[], prefix: string) => {
    const groups = new Map<string, string[]>();
    for (const f of files) {
      const rest = prefix ? f.slice(prefix.length + 1) : f;
      const slash = rest.indexOf('/');
      if (slash < 0) continue; // a file at this level: no folder to name
      const dir = prefix ? `${prefix}/${rest.slice(0, slash)}` : rest.slice(0, slash);
      groups.set(dir, [...(groups.get(dir) ?? []), f]);
    }
    for (const [dir, list] of groups) {
      const kinds = new Set(list.map(adapterFor).filter((a) => a !== undefined));
      if (kinds.size === 1) out.push({ path: dir, adapter: [...kinds][0]! });
      else if (kinds.size > 1) walk(list, dir);
    }
  };
  walk(paths.filter((p) => adapterFor(p) !== undefined), '');
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

export interface NewProjectOptions {
  /** A short name for the project, e.g. the mod's name. */
  game: string;
  /** Language codes: the original text, and the translation. */
  source: string;
  target: string;
  references: { id: string; lang: string }[];
  /** An existing translation to start from, and the label of the older version it was made from. */
  base?: { name: string; madeFrom?: string } | undefined;
  emptyPolicy: EmptyPolicy;
  folders: FolderConfig[];
}

const LANG = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

/** Problems in the form, as codes for the UI. Empty when the project can be created. */
export function validateNewProject(o: NewProjectOptions): CoreMessage[] {
  const out: CoreMessage[] = [];
  if (!ID.test(o.game)) out.push(msg('newProject.game'));
  for (const lang of [o.source, o.target, ...o.references.map((r) => r.lang)]) {
    if (!LANG.test(lang)) {
      out.push(msg('newProject.language', { value: lang }));
      break;
    }
  }
  if (o.source === o.target) out.push(msg('newProject.sameLanguage'));
  const ids = new Set<string>();
  for (const r of o.references) {
    if (!ID.test(r.id) || ids.has(r.id)) out.push(msg('newProject.referenceId', { value: r.id }));
    ids.add(r.id);
  }
  if (o.base && (!ID.test(o.base.name) || (o.base.madeFrom !== undefined && !ID.test(o.base.madeFrom)))) out.push(msg('newProject.versionId'));
  if (o.folders.length === 0) out.push(msg('newProject.noFiles'));
  return out;
}

const q = (s: string) => (/^[A-Za-z0-9_.\-/]+$/.test(s) ? s : JSON.stringify(s));

/** project.yaml for a new project, with short comments so it can be edited by hand. */
export function newProjectYaml(o: NewProjectOptions): string {
  const lines = [
    '# Translation Workbench project (see SPEC.md §4). Created by "New project".',
    `game: ${q(o.game)}`,
    '',
    'languages:',
    `  source: ${q(o.source)}`,
    ...(o.references.length > 0 ? ['  reference:', ...o.references.map((r) => `    - { id: ${q(r.id)}, lang: ${q(r.lang)} }`)] : []),
    `  target: ${q(o.target)}`,
    '',
    '# Folders inside sources/ and the format of their files.',
    'folders:',
    ...o.folders.map((f) => `  - { path: ${q(f.path)}, adapter: ${f.adapter} }`),
  ];
  if (o.base?.madeFrom) {
    lines.push('', '# The older original the existing translation was made from (used by First import).', 'versions:', `  - id: ${q(o.base.madeFrom)}`, `    sources: { ${q(o.source)}: versions/${o.base.madeFrom}/sources/${o.source} }`);
  }
  if (o.base) {
    lines.push('', '# An existing translation to start from: "First import" copies it in.', 'bases:', `  - name: ${q(o.base.name)}`, `    folder: bases/${o.base.name}`);
    if (o.base.madeFrom) lines.push(`    made_from: ${q(o.base.madeFrom)}`);
  }
  lines.push(
    '',
    '# Untranslated lines in the export: fill-source (the original), keep-empty, or fill-reference.',
    `empty_policy: ${o.emptyPolicy}`,
    '',
    '# DeepL (optional): spending caps in characters. Add your key in Settings → DeepL key.',
    'deepl:',
    '  caps: { run: 20000, day: 50000, project: 450000 }',
    '',
  );
  return lines.join('\n');
}

/** The other files a new project gets. */
export const NEW_PROJECT_FILES: Record<string, string> = {
  '.gitignore': '# Derived data: index, DeepL cache, ledger, find-and-replace log and undo snapshots.\n.cache/\n# Your DeepL key: never commit it.\n.env\n# Built mods can be large; build them again when needed.\nexport/*.pack\n# Backups made by the app.\nbackups/\n',
  '.gitattributes':
    '# Work files and project text stay LF whatever core.autocrlf says.\n*.work.tsv text eol=lf\nproject.yaml text eol=lf\n# Game files are kept byte for byte.\nsources/** -text\nrefs/** -text\nbases/** -text\nversions/** -text\npack/** -text\nexport/** -text\n',
  'glossary.tsv': 'source\ttarget\tnote\n',
};

/**
 * Copies the files an adapter reads from a game folder into `dir` of the project, keeping their
 * paths. Returns how many were copied. `progress` is called after each file.
 */
export async function copyTranslatable(from: ReadFs, to: ProjectFs, dir: string, progress?: (done: number, total: number) => void): Promise<number> {
  const files = (await from.list('')).filter((p) => adapterFor(p) !== undefined);
  let done = 0;
  for (const p of files) {
    await to.write(joinPath(dir, p), await from.read(p));
    progress?.(++done, files.length);
  }
  return files.length;
}
