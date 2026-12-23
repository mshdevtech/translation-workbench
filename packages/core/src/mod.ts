// Mods in, mod out (SPEC §4 "Mods", M9 step 2): fill a project from the packs of the original mod
// and of an existing translation, and build the translation mod. Packs are only read.
import { luaAdapter } from './adapters/lua.ts';
import type { FolderConfig, PacksConfig, ProjectConfig } from './config.ts';
import type { Reference } from './model.ts';
import { EXPORT_DIR, parseProjectYaml, refDir, sourceDir } from './config.ts';
import { assertExportable, exportOptions, exportRows } from './export.ts';
import { joinPath, type ProjectFs, type ReadFs } from './fs.ts';
import { isLocPath, locToTsv, readLoc, writeLoc } from './loc.ts';
import { CoreError, type CoreMessage } from './messages.ts';
import type { SourceRow } from './model.ts';
import { detectFolders, NEW_PROJECT_FILES, type NewProjectOptions, newProjectYaml, validateNewProject } from './newproject.ts';
import { buildPack, type ByteSource, type PackFile, type PackFileData, packPathKey, readPackFile, readPackIndex } from './pack.ts';
import { adapterFor, loadProject, type Project, type ProjectFile } from './project.ts';
import { filesForFirstImport, firstImport, type ImportReport, type UpdateReport, updateSource } from './update.ts';

/** Files of the translation mod that the app does not translate (§4). */
export const KEPT_DIR = 'pack';

/** Opens a pack by its place in project.yaml; the shell finds the file. */
export type OpenPack = (place: string) => Promise<ByteSource>;

/** The place of a pack file, as project.yaml stores it. A place is returned as it is. */
export function packPlace(path: string): string {
  if (/^(?:workshop|data|file):/.test(path)) return path;
  const p = path.replaceAll('\\', '/');
  const workshop = /\/steamapps\/workshop\/content\/\d+\/(\d+\/[^/]+)$/i.exec(p);
  if (workshop) return `workshop:${workshop[1]}`;
  const data = /\/steamapps\/common\/([^/]+)\/data\/([^/]+)$/i.exec(p);
  if (data) return `data:${data[1]}/${data[2]}`;
  return `file:${p}`;
}

export const packFileName = (place: string): string => place.slice(Math.max(place.lastIndexOf('/'), place.indexOf(':')) + 1);

/** Sets one top-level field of a YAML text and leaves everything else, comments included, as it is. */
export function setYamlBlock(text: string, key: string, block: string): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const from = lines.findIndex((l) => l.startsWith(`${key}:`));
  const insert = block.replace(/\n$/, '').split('\n').filter((l, _, all) => all.length > 1 || l !== '');
  if (from === -1) {
    if (insert.length === 0) return text;
    if (lines[lines.length - 1] === '') lines.pop();
    return [...lines, ...insert, ''].join(eol);
  }
  let to = lines.findIndex((l, i) => i > from && /^[A-Za-z_]/.test(l));
  if (to === -1) to = lines.length;
  while (to > from + 1 && /^\s*(?:#.*)?$/.test(lines[to - 1]!)) to--;
  lines.splice(from, to - from, ...insert);
  return lines.join(eol);
}

function packsYaml(p: PacksConfig): string {
  const list = (places: string[]) => `[${places.map((x) => JSON.stringify(x)).join(', ')}]`;
  const lines = ['packs:', `  source: ${list(p.source)}`];
  const refs = Object.entries(p.references);
  if (refs.length > 0) lines.push('  references:', ...refs.map(([id, places]) => `    ${id}: ${list(places)}`));
  if (p.target !== undefined) lines.push(`  target: ${JSON.stringify(p.target)}`);
  return `${lines.join('\n')}\n`;
}

/** The project path of a pack's text file: loc tables become TSV, Lua stays as it is. */
const projectPath = (packPath: string) => (isLocPath(packPath) ? `${packPath}.tsv` : packPath);
/** The way back, for a project file. */
const packPath = (path: string) => path.replace(/(\.loc)\.tsv$/i, '$1');

interface TextFile {
  path: string;
  bytes: Uint8Array;
  rows: number;
}

type Folders = Pick<ProjectConfig, 'folders'>;

/** The text files of one pack that the project's `folders` cover. */
async function textFiles(config: Folders, src: ByteSource, files: readonly PackFile[]): Promise<TextFile[]> {
  const out: TextFile[] = [];
  for (const f of files) {
    const path = projectPath(f.path);
    if (!adapterFor(config, path) || (path === f.path && !luaAdapter.detect(path))) continue;
    const bytes = await readPackFile(src, f);
    if (isLocPath(f.path)) out.push({ path, bytes: locToTsv(f.path, bytes), rows: readLoc(bytes).length });
    else out.push({ path, bytes, rows: luaAdapter.read(bytes).rows.length });
  }
  return out;
}

/** The text of several packs by path key: a later pack replaces a file of the same path. */
async function textOfPacks(config: Folders, places: readonly string[], open: OpenPack): Promise<Map<string, TextFile>> {
  const out = new Map<string, TextFile>();
  for (const place of places) {
    const src = await open(place);
    for (const f of await textFiles(config, src, (await readPackIndex(src)).files)) out.set(packPathKey(f.path), f);
  }
  return out;
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

export interface ConnectReport {
  /** Source files the project did not have. */
  added: string[];
  addedRows: number;
  /** Source files that differ from the packs. Not changed here: that is a source update (§10). */
  changed: string[];
  /** Source files that are in none of the packs, such as those of a mod that is not chosen any more. */
  extra: string[];
  /** Files newly copied to pack/. */
  kept: string[];
  /** The import that filled the added files from the base; undefined when there was nothing to fill. */
  imported: ImportReport | undefined;
}

/**
 * Connects a project to its packs. Adds the source files it lacks, fills them from the base (or,
 * in a project without one, from the translation mod), copies the mod's other files to pack/ and
 * writes `packs` to project.yaml. Existing source and work files are never changed; the text of a
 * reference that comes from packs is replaced. All packs are read before anything is written.
 */
export async function connectPacks(
  fs: ProjectFs,
  project: Project,
  packs: PacksConfig,
  open: OpenPack,
  references: readonly Reference[] = [],
): Promise<{ project: Project; report: ConnectReport }> {
  const { config } = project;
  const source = await textOfPacks(config, packs.source, open);
  const refs = await readRefs(config, packs, open);
  const dir = sourceDir(config);
  const have = new Map((await fs.list(dir)).map((p) => [packPathKey(p), p]));
  const report: ConnectReport = { added: [], addedRows: 0, changed: [], extra: [], kept: [], imported: undefined };
  const write = new Map<string, Uint8Array>();
  for (const [key, f] of source) {
    const existing = have.get(key);
    if (existing === undefined) {
      if (f.rows === 0 && !luaAdapter.detect(f.path)) continue;
      write.set(joinPath(dir, f.path), f.bytes);
      have.set(key, f.path);
      // A script without text only helps to see what the other scripts show.
      if (f.rows > 0) report.added.push(f.path);
      report.addedRows += f.rows;
    } else if (!sameBytes(await fs.read(joinPath(dir, existing)), f.bytes)) report.changed.push(existing);
  }

  report.extra = [...have].filter(([key]) => !source.has(key)).map(([, path]) => path);

  let yaml = addReferences(new TextDecoder().decode(await fs.read('project.yaml')), references);
  if (packs.target !== undefined) {
    const src = await open(packs.target);
    const { files } = await readPackIndex(src);
    const already = new Set((await fs.list(KEPT_DIR)).map(packPathKey));
    const text = new Set<string>();
    for (const f of files) {
      if (isLocPath(f.path) || luaAdapter.detect(f.path)) {
        if (have.has(packPathKey(projectPath(f.path)))) {
          text.add(f.path);
          continue;
        }
      }
      if (already.has(packPathKey(f.path))) continue;
      write.set(joinPath(KEPT_DIR, f.path), await readPackFile(src, f));
      report.kept.push(f.path);
    }
    if (config.bases.length === 0) {
      const name = config.languages.target;
      for (const f of await textFiles(config, src, files.filter((x) => text.has(x.path)))) write.set(joinPath('bases', name, f.path), f.bytes);
      yaml = setYamlBlock(yaml, 'bases', `bases:\n  - name: ${name}\n    folder: bases/${name}\n`);
    }
  }
  report.added.sort();
  report.changed.sort();
  report.extra.sort();
  report.kept.sort();
  yaml = setYamlBlock(yaml, 'packs', packsYaml(packs));
  parseProjectYaml(yaml); // throws before anything is written

  for (const [path, bytes] of write) await fs.write(path, bytes);
  await writeRefs(fs, refs);
  await fs.write('project.yaml', new TextEncoder().encode(yaml));

  let next = await loadProject(fs);
  const base = next.config.bases[0];
  if (base && report.added.length + write.size > 0) {
    const empty = new Set(filesForFirstImport(next));
    if (next.files.some((f) => empty.has(f.path) && f.units.some((u) => (u.bases[base.name] ?? '') !== ''))) {
      const r = await firstImport(fs, next, base.name);
      next = r.project;
      report.imported = r.report;
    }
  }
  return { project: next, report };
}

/** The text of each reference that comes from packs. */
async function readRefs(config: Folders, packs: PacksConfig, open: OpenPack): Promise<{ dir: string; files: Map<string, Uint8Array> }[]> {
  const out: { dir: string; files: Map<string, Uint8Array> }[] = [];
  for (const [id, places] of Object.entries(packs.references)) {
    const text = [...(await textOfPacks(config, places, open)).values()].filter((f) => f.rows > 0);
    if (text.length > 0) out.push({ dir: refDir(id), files: new Map(text.map((f) => [f.path, f.bytes])) });
  }
  return out;
}

/** References are copies of a mod's text, so a new version replaces the old one. */
async function writeRefs(fs: ProjectFs, refs: { dir: string; files: Map<string, Uint8Array> }[]): Promise<void> {
  for (const ref of refs) {
    const keep = new Set([...ref.files.keys()].map(packPathKey));
    for (const [path, bytes] of ref.files) await fs.write(joinPath(ref.dir, path), bytes);
    for (const p of await fs.list(ref.dir)) if (!keep.has(packPathKey(p))) await fs.remove(joinPath(ref.dir, p));
  }
}

/** Declares references in project.yaml that it lacks, leaving the rest of the file as it is. */
export function addReferences(yaml: string, references: readonly Reference[]): string {
  const have = new Set(parseProjectYaml(yaml).languages.reference.map((r) => r.id));
  const add = references.filter((r) => !have.has(r.id)).map((r) => `    - { id: ${r.id}, lang: ${r.lang} }`);
  if (add.length === 0) return yaml;
  const eol = yaml.includes('\r\n') ? '\r\n' : '\n';
  const lines = yaml.split(/\r?\n/);
  const from = lines.findIndex((l) => l.startsWith('languages:'));
  const at = lines.findIndex((l, i) => i > from && /^ +reference:/.test(l));
  if (at === -1) lines.splice(from + 1, 0, '  reference:', ...add);
  else if (/^ +reference:\s*(?:\[\s*\]\s*)?(?:#.*)?$/.test(lines[at]!)) {
    const indent = /^( +)- /.exec(lines[at + 1] ?? '')?.[1];
    lines.splice(at, 1, lines[at]!.replace(/\s*\[\s*\]/, ''), ...add.map((l) => (indent ? indent + l.trimStart() : l)));
  } else throw new CoreError('mod.referencesByHand', {}, 'languages.reference is written on one line');
  return lines.join(eol);
}

/**
 * Several packs of one original in the order the game uses: a pack whose name sorts first wins, so
 * it comes last here. The game's own packs come first.
 */
export function packOrder(places: readonly string[]): string[] {
  const key = (p: string) => packFileName(p).toLowerCase();
  return [...places].sort((a, b) => Number(b.startsWith('data:')) - Number(a.startsWith('data:')) || (key(a) < key(b) ? 1 : -1));
}

/** The folders of the text files in these packs, as project.yaml lists them. */
async function foldersOf(places: readonly string[], open: OpenPack): Promise<FolderConfig[]> {
  const paths: string[] = [];
  for (const place of places) for (const f of (await readPackIndex(await open(place))).files) if (isLocPath(f.path) || luaAdapter.detect(f.path)) paths.push(projectPath(f.path));
  return detectFolders(paths);
}

export interface ModProjectOptions extends Omit<NewProjectOptions, 'folders' | 'base'> {
  packs: PacksConfig;
}

/** Checks a new project made from mods; the folders are read from the packs. */
export async function planModProject(o: ModProjectOptions, open: OpenPack): Promise<{ options: NewProjectOptions; problems: CoreMessage[] }> {
  const options: NewProjectOptions = { ...o, base: undefined, folders: await foldersOf(o.packs.source, open) };
  return { options, problems: validateNewProject(options) };
}

/**
 * Fills an empty folder with a new project made from installed mods: the original's text, the
 * references, and the existing translation with its other files.
 */
export async function createModProject(fs: ProjectFs, options: NewProjectOptions, packs: PacksConfig, open: OpenPack): Promise<{ project: Project; report: ConnectReport }> {
  const files = new Map<string, Uint8Array>();
  // Every script of the original is needed to see which strings the player gets (§5 `lua`).
  const add = async (dir: string, places: readonly string[], scripts = false) => {
    for (const f of (await textOfPacks(options, places, open)).values()) if (f.rows > 0 || (scripts && luaAdapter.detect(f.path))) files.set(joinPath(dir, f.path), f.bytes);
  };
  await add(`sources/${options.source}`, packs.source, true);
  if (files.size === 0) throw new CoreError('mod.noText', {}, 'the chosen packs hold no text');
  for (const [id, places] of Object.entries(packs.references)) await add(refDir(id), places);
  for (const [path, bytes] of files) await fs.write(path, bytes);
  const enc = new TextEncoder();
  for (const [path, text] of Object.entries(NEW_PROJECT_FILES)) await fs.write(path, enc.encode(text));
  await fs.write('project.yaml', enc.encode(newProjectYaml(options)));
  return connectPacks(fs, await loadProject(fs), packs, open);
}

/** Takes the installed version of the original (§10 update) and of the references into the project. */
export async function updateFromPacks(fs: ProjectFs, project: Project, open: OpenPack): Promise<{ project: Project; report: UpdateReport }> {
  const { config } = project;
  const { packs } = config;
  if (!packs) throw new CoreError('mod.notConnected', {}, 'the project has no packs');
  const have = new Map((await fs.list(sourceDir(config))).map((p) => [packPathKey(p), p]));
  const files = new Map<string, Uint8Array>();
  for (const [key, f] of await textOfPacks(config, packs.source, open)) {
    if (f.rows > 0 || have.has(key) || luaAdapter.detect(f.path)) files.set(have.get(key) ?? f.path, f.bytes);
  }
  if (files.size === 0) throw new CoreError('mod.noText', {}, 'the chosen packs hold no text');
  const refs = await readRefs(config, packs, open);
  // Everything is read; now write. The references go first, so the project loads with them.
  await writeRefs(fs, refs);
  const next: ReadFs = { list: async () => [...files.keys()], read: async (p) => files.get(p)! };
  return updateSource(fs, project, next);
}

export interface BuildSummary {
  /** The built pack, relative to the project folder. */
  path: string;
  size: number;
  /** Translated files in the pack, and the files from pack/. */
  files: number;
  kept: number;
  /** Files without any translated row: left out, so the original mod's own file is used. */
  leftOut: number;
  translated: number;
  fallback: number;
}

const LONE_BREAK = /(?<!\\)\\n/g;

/**
 * A line break typed in the app is one backslash and `n`, which the game would show as text (§5).
 * A row whose source has it that way too is left alone.
 */
function withRealBreaks(file: ProjectFile, rows: SourceRow[]): SourceRow[] {
  return rows.map((r, i) => ((file.units[i]?.source ?? '').search(LONE_BREAK) === -1 ? { ...r, text: r.text.replace(LONE_BREAK, '\\\\n') } : r));
}

/** Builds the translation mod into export/. QA errors block it, as they block the export (§9). */
export async function buildMod(fs: ProjectFs, project: Project, now: number): Promise<BuildSummary> {
  assertExportable(project);
  const { config } = project;
  const options = exportOptions(project);
  const files = new Map<string, PackFileData>();
  const summary = { files: 0, kept: 0, leftOut: 0, translated: 0, fallback: 0 };
  for (const file of project.files) {
    const { rows, translated } = exportRows(file, options);
    if (translated === 0) {
      summary.leftOut++;
      continue;
    }
    const path = packPath(file.path);
    const bytes = isLocPath(path) ? writeLoc(withRealBreaks(file, rows)) : file.adapter.write(file.envelope, rows);
    files.set(packPathKey(path), { path, bytes });
    summary.files++;
    summary.translated += translated;
    summary.fallback += rows.length - translated;
  }
  if (files.size === 0) throw new CoreError('mod.nothing', {}, 'nothing is translated yet, so there is no mod to build');
  for (const path of await fs.list(KEPT_DIR)) {
    if (files.has(packPathKey(path))) continue;
    files.set(packPathKey(path), { path, bytes: await fs.read(joinPath(KEPT_DIR, path)) });
    summary.kept++;
  }
  const bytes = buildPack({ dependencies: [], timestamp: now }, [...files.values()]);
  const target = config.packs?.target;
  const path = joinPath(EXPORT_DIR, target === undefined ? `${config.game}_${config.languages.target}.pack` : packFileName(target));
  await fs.write(path, bytes);
  return { path, size: bytes.length, ...summary };
}
