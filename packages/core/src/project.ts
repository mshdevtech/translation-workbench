// Loading a project: sources, references and bases joined by key into Units (§3), plus the
// work files (§4). Editing rules and work-file saving.
//
// M2 scope: bases fill the `bases` column only. Copying a base into `target` is the first
// import (§10), which is M2b. Work-file rows whose key left the source are kept, not dropped.
import { type Adapter, FormatError } from './adapter.ts';
import { luaAdapter } from './adapters/lua.ts';
import { twLocTsv } from './adapters/tw-loc-tsv.ts';
import { parseProjectYaml, refDir, sourceDir, workDir, type ProjectConfig } from './config.ts';
import { joinPath, type ProjectFs, type ReadFs } from './fs.ts';
import { GLOSSARY_FILE, type GlossaryEntry, parseGlossary } from './glossary.ts';
import { CoreError, type CoreMessage, messageOf, msg } from './messages.ts';
import { PACKS } from './packs/index.ts';
import { knownRuleIds } from './qa.ts';
import { EMPTY_STYLE, parseStyleYaml, STYLE_FILE, StyleError, type StyleConfig } from './style.ts';
import { sourceHash } from './hash.ts';
import { buildKeyIndex } from './keyindex.ts';
import type { LuaEnvelope } from './adapters/lua.ts';
import { isOrderKey, pairLua } from './luapair.ts';
import { isScript, ScreenTexts, scriptStrings } from './scripts.ts';
import type { SourceRow, Status, Unit } from './model.ts';
import { isStoredFlag, readWorkFile, type WorkRow, writeWorkFile } from './workfile.ts';

export interface ProjectFile {
  /** Path relative to the source language folder, e.g. "text/db/names.loc.tsv". */
  path: string;
  adapter: Adapter;
  /** The source file's envelope; export writes with it, so untouched files are byte-identical. */
  envelope: unknown;
  /** One unit per source row, in source order. */
  units: Unit[];
  /** Work-file rows whose key is no longer in the source. Kept on save, handled in M2b. */
  obsoleteWork: WorkRow[];
  /** Strings of a script that are not listed (§5 `lua`) but have work. Kept on save. */
  hiddenWork: WorkRow[];
  /** Comparisons with text on the screen, written with the translation of that text on export. */
  screen: { key: string; source: string }[];
  /** Keys of a script's strings that it searches for in text on the screen (`linkedRows`). */
  sought: ReadonlySet<string>;
}

export interface RefReport {
  id: string;
  files: number;
  combinedFiles: number;
  rows: number;
  /** Rows attached to at least one unit. */
  mapped: number;
  /** Rows of a combined file whose key is in more than one source file. */
  ambiguous: number;
  unmapped: number;
  /** Order-keyed rows (Lua) whose number is another one in the current source. */
  realigned: number;
  /** Order-keyed rows left out: the code around them is not in the current source. */
  notPaired: number;
}

export interface BaseReport {
  name: string;
  files: number;
  rows: number;
  /** Non-empty base rows attached to a unit by exact key in the same file. */
  matched: number;
  filesWithoutSource: string[];
  keysWithoutSource: number;
  /** As in RefReport. */
  realigned: number;
  notPaired: number;
}

export interface LoadReport {
  files: number;
  units: number;
  /** Source files that no adapter reads yet (e.g. .lua until M6). */
  skippedFiles: string[];
  refs: RefReport[];
  bases: BaseReport[];
  /** Strings of scripts that are not listed, and how many of them the code decides by. */
  scripts: { hidden: number; protected: number };
  workFiles: number;
  obsoleteWorkRows: number;
  /**
   * Translated rows whose stored sourceHash does not match the current source although no update
   * recorded it: `sources/` was replaced outside the app. They are sent to review (§10 step 2),
   * without prevSource, and flagged `source-changed`.
   */
  sourceChangedOutside: number;
  /** The review queue after load (§10): rows in needs-review, and why. */
  review: { needsReview: number; changedSource: number; renamed: number; whitespaceOnly: number };
  /** Codes for the UI to translate (M3b). */
  warnings: CoreMessage[];
}

export interface Project {
  config: ProjectConfig;
  files: ProjectFile[];
  report: LoadReport;
  /** glossary.tsv (§4); empty when the file is missing or cannot be read (a load warning says why). */
  glossary: GlossaryEntry[];
  /** style.yaml (§4, §9); the defaults when the file is missing or invalid (a load warning says why). */
  style: StyleConfig;
}

async function readOptional(fs: ReadFs, path: string): Promise<string | undefined> {
  let bytes: Uint8Array;
  try {
    bytes = await fs.read(path);
  } catch {
    return undefined;
  }
  return new TextDecoder().decode(bytes);
}

/**
 * glossary.tsv and style.yaml are optional. A broken one does not stop the project from opening:
 * it is left out, and each problem becomes a load warning with the file name.
 */
async function readGlossaryAndStyle(fs: ReadFs, warnings: CoreMessage[]): Promise<{ glossary: GlossaryEntry[]; style: StyleConfig }> {
  let glossary: GlossaryEntry[] = [];
  let style: StyleConfig = EMPTY_STYLE;
  const g = await readOptional(fs, GLOSSARY_FILE);
  if (g !== undefined) {
    try {
      glossary = parseGlossary(g);
    } catch (e) {
      const m = messageOf(e);
      warnings.push({ code: m.code, params: { ...m.params, file: GLOSSARY_FILE } });
    }
  }
  const st = await readOptional(fs, STYLE_FILE);
  if (st !== undefined) {
    try {
      style = parseStyleYaml(st, { rules: knownRuleIds(), packs: Object.keys(PACKS) });
    } catch (e) {
      const list = e instanceof StyleError ? e.issues : [messageOf(e)];
      for (const m of list) warnings.push({ code: m.code, params: { ...m.params, file: STYLE_FILE } });
    }
  }
  return { glossary, style };
}

const ADAPTERS: Record<string, Adapter> = { 'tw-loc-tsv': twLocTsv as Adapter, lua: luaAdapter as Adapter };

/** The adapter for a path relative to a language folder, from the `folders` config. */
export function adapterFor(config: Pick<ProjectConfig, 'folders'>, path: string): Adapter | undefined {
  for (const f of config.folders) {
    if (path === f.path || path.startsWith(`${f.path}/`)) {
      const a = ADAPTERS[f.adapter];
      if (a?.detect(path)) return a;
    }
  }
  return undefined;
}

async function readRows(fs: ReadFs, adapter: Adapter, path: string): Promise<{ envelope: unknown; rows: SourceRow[] }> {
  try {
    return adapter.read(await fs.read(path));
  } catch (e) {
    throw e instanceof FormatError ? e.inFile(path) : e;
  }
}

/** Files of one language folder that an adapter handles, read in parallel. */
export async function readFolder(fs: ReadFs, config: ProjectConfig, dir: string) {
  const all = await fs.list(dir);
  const handled = all.flatMap((p) => {
    const adapter = adapterFor(config, p);
    return adapter ? [{ path: p, adapter }] : [];
  });
  const read = await Promise.all(handled.map(async (f) => ({ ...f, ...(await readRows(fs, f.adapter, joinPath(dir, f.path))) })));
  return { all, read };
}

function newUnit(file: string, row: SourceRow): Unit {
  return {
    key: row.key,
    file,
    source: row.text,
    refs: {},
    bases: {},
    mt: {},
    target: '',
    status: 'untranslated',
    origin: '',
    sourceHash: '',
    prevSource: '',
    flags: [],
    note: '',
    extra: { ...row.extra },
  };
}

/**
 * Leaves in each script only the strings to translate (§5 `lua`): what the player sees, and what
 * already has a translation, so no work is lost. A string the code decides by is never listed.
 */
function listScriptText(files: readonly ProjectFile[], read: Parameters<typeof scriptStrings>[0]): LoadReport['scripts'] {
  const { kinds, sought } = scriptStrings(read);
  const report = { hidden: 0, protected: 0 };
  const texts = new Set(files.filter((f) => !isScript(f)).flatMap((f) => f.units.map((u) => u.source)));
  for (const f of files) {
    const kind = kinds.get(f.path);
    if (kind) for (const u of f.units) if (kind.get(u.key) === 'shown') texts.add(u.source);
  }
  for (const f of files) {
    const kind = kinds.get(f.path);
    if (!kind) continue;
    f.sought = sought.get(f.path)!;
    f.units = f.units.filter((u) => {
      const k = kind.get(u.key)!;
      if (k === 'screen') f.screen.push({ key: u.key, source: u.source });
      const has = (t: string) => t !== '' && t !== u.source;
      const listed = k === 'shown' || (k === 'screen' && !texts.has(u.source)) || (k === 'other' && (has(u.target) || Object.values(u.bases).some(has)));
      if (listed) return true;
      if (k !== 'screen') report.hidden++;
      if (k === 'decides') report.protected++;
      if (has(u.target) || u.note !== '') f.hiddenWork.push(toWorkRow(u));
      return false;
    });
  }
  return report;
}

/** The translations a comparison with the screen can meet, from the whole project. */
export function screenTexts(project: Pick<Project, 'files'>): ScreenTexts {
  const out = new ScreenTexts();
  const wanted = new Set(project.files.flatMap((f) => f.screen.map((s) => s.source)));
  if (wanted.size === 0) return out;
  for (const f of project.files) {
    const own = new Set(f.screen.map((s) => s.key));
    for (const u of f.units) if (wanted.has(u.source) && isTranslated(u) && !own.has(u.key)) out.add(u.source, u.target);
  }
  return out;
}

export async function loadProject(fs: ProjectFs): Promise<Project> {
  let yamlBytes: Uint8Array;
  try {
    yamlBytes = await fs.read('project.yaml');
  } catch {
    throw new CoreError('project.noYaml', {}, 'project.yaml not found in the project folder');
  }
  const config = parseProjectYaml(new TextDecoder().decode(yamlBytes));
  const warnings: CoreMessage[] = [];
  const { glossary, style } = await readGlossaryAndStyle(fs, warnings);

  // Sources
  const src = await readFolder(fs, config, sourceDir(config));
  let files: ProjectFile[] = src.read
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .map((f) => {
      const seen = new Set<string>();
      for (const r of f.rows) {
        if (seen.has(r.key)) throw new FormatError('format.duplicateKey', { key: r.key, file: `${sourceDir(config)}/${f.path}` }, `${sourceDir(config)}/${f.path}: duplicate key "${r.key}"`);
        seen.add(r.key);
      }
      return { path: f.path, adapter: f.adapter, envelope: f.envelope, units: f.rows.map((r) => newUnit(f.path, r)), obsoleteWork: [], hiddenWork: [], screen: [], sought: new Set() };
    });
  const unitIn = new Map(files.map((f) => [f.path, new Map(f.units.map((u) => [u.key, u]))]));
  const handledSources = new Set(files.map((f) => f.path));
  const skippedFiles = src.all.filter((p) => !handledSources.has(p));

  // Order keys of a script (`Check#4`) name another line when the reference or base was made from
  // another version of it, so they are paired by the code (luapair.ts); if that is not enough,
  // through the older English of `versions`, read only when needed.
  const olderCache = new Map<string, Promise<LuaEnvelope[]>>();
  const olderScripts = (file: ProjectFile) => {
    let p = olderCache.get(file.path);
    if (!p) {
      p = Promise.all(
        config.versions.flatMap((v) => {
          const dir = v.sources[config.languages.source];
          if (dir === undefined) return [];
          return [
            readRows(fs, file.adapter, joinPath(dir, file.path)).then(
              (r) => r.envelope as LuaEnvelope,
              () => undefined,
            ),
          ];
        }),
      ).then((list) => list.filter((e) => e !== undefined));
      olderCache.set(file.path, p);
    }
    return p;
  };
  const fileOf = new Map(files.map((f) => [f.path, f]));
  /** The rows of one other-language file, keyed to the current source of the same file. */
  const pairRows = async (f: { path: string; rows: readonly SourceRow[]; envelope: unknown }) => {
    const file = fileOf.get(f.path)!;
    if (!isScript(file) || !f.rows.some((r) => isOrderKey(r.key))) return { rows: f.rows, realigned: 0, notPaired: 0 };
    const [source, other] = [file.envelope as LuaEnvelope, f.envelope as LuaEnvelope];
    const pairs = pairLua(source, other);
    const open = () => f.rows.some((r) => isOrderKey(r.key) && !pairs.has(r.key));
    if (open()) {
      const taken = new Set(pairs.values());
      for (const old of await olderScripts(file)) {
        const toOld = pairLua(old, other);
        const toSource = pairLua(source, old, true);
        for (const r of f.rows) {
          const key = toSource.get(toOld.get(r.key) ?? '');
          if (key === undefined || pairs.has(r.key) || taken.has(key)) continue;
          pairs.set(r.key, key);
          taken.add(key);
        }
      }
    }
    const out: SourceRow[] = [];
    let realigned = 0;
    let notPaired = 0;
    for (const r of f.rows) {
      const key = isOrderKey(r.key) ? pairs.get(r.key) : r.key;
      if (key === undefined) {
        if (r.text !== '') notPaired++;
      } else {
        if (key !== r.key) realigned++;
        out.push(key === r.key ? r : { ...r, key });
      }
    }
    return { rows: out, realigned, notPaired };
  };

  // References: a file at a source path joins that file; any other file is a combined file,
  // mapped to source files through a key index (§4).
  let index: ReturnType<typeof buildKeyIndex> | undefined;
  const refs: RefReport[] = [];
  for (const ref of config.languages.reference) {
    const { read } = await readFolder(fs, config, refDir(ref.id));
    const rep: RefReport = { id: ref.id, files: read.length, combinedFiles: 0, rows: 0, mapped: 0, ambiguous: 0, unmapped: 0, realigned: 0, notPaired: 0 };
    for (const f of read) {
      const perFile = unitIn.get(f.path);
      if (!perFile && isScript(f)) {
        // Keys of a script (`main#1`) mean something only in that script.
        rep.rows += f.rows.length;
        rep.unmapped += f.rows.filter((r) => r.text !== '').length;
        continue;
      }
      if (!perFile) {
        rep.combinedFiles++;
        index ??= buildKeyIndex(files.filter((x) => !isScript(x)).map((x) => ({ file: x.path, keys: x.units.map((u) => u.key) })));
      }
      let rows: readonly SourceRow[] = f.rows;
      if (perFile) {
        const paired = await pairRows(f);
        rep.realigned += paired.realigned;
        rep.notPaired += paired.notPaired;
        rows = paired.rows;
      }
      for (const row of rows) {
        rep.rows++;
        if (row.text === '') continue; // §3: empty means no translation
        const targets = perFile
          ? [perFile.get(row.key)].filter((u) => u !== undefined)
          : (index!.get(row.key) ?? []).map((file) => unitIn.get(file)!.get(row.key)!);
        if (targets.length === 0) rep.unmapped++;
        else rep.mapped++;
        if (!perFile && targets.length > 1) rep.ambiguous++;
        // A script that repeats the original has no translation there; showing it would mislead.
        const script = isScript(fileOf.get(targets[0]?.file ?? '') ?? f);
        for (const u of targets) if (!script || u.source !== row.text) u.refs[ref.id] = row.text;
      }
    }
    refs.push(rep);
  }

  // Bases: joined by exact key in the same file, into the `bases` column.
  const bases: BaseReport[] = [];
  for (const base of config.bases) {
    const { read } = await readFolder(fs, config, base.folder);
    const rep: BaseReport = { name: base.name, files: read.length, rows: 0, matched: 0, filesWithoutSource: [], keysWithoutSource: 0, realigned: 0, notPaired: 0 };
    for (const f of read) {
      const perFile = unitIn.get(f.path);
      if (!perFile) rep.filesWithoutSource.push(f.path);
      let rows: readonly SourceRow[] = f.rows;
      if (perFile) {
        const paired = await pairRows(f);
        rep.realigned += paired.realigned;
        rep.notPaired += paired.notPaired;
        rows = paired.rows;
      }
      for (const row of rows) {
        rep.rows++;
        const u = perFile?.get(row.key);
        if (!u) rep.keysWithoutSource++;
        else if (row.text !== '') {
          u.bases[base.name] = row.text;
          rep.matched++;
        }
      }
    }
    rep.filesWithoutSource.sort();
    bases.push(rep);
  }

  // Work files
  let workFiles = 0;
  let obsoleteWorkRows = 0;
  let sourceChangedOutside = 0;
  const wdir = workDir(config);
  const workPaths = new Set(await fs.list(wdir));
  await Promise.all(
    files.map(async (file) => {
      const rel = workFilePath(config, file.path).slice(wdir.length + 1);
      if (!workPaths.has(rel)) return;
      workFiles++;
      let rows: WorkRow[];
      try {
        rows = readWorkFile(await fs.read(joinPath(wdir, rel)));
      } catch (e) {
        throw e instanceof FormatError ? e.inFile(`${wdir}/${rel}`) : e;
      }
      const units = unitIn.get(file.path)!;
      for (const w of rows) {
        const u = units.get(w.key);
        if (!u) {
          file.obsoleteWork.push(w);
          continue;
        }
        u.target = w.target;
        u.status = w.status;
        u.origin = w.origin;
        u.sourceHash = w.sourceHash;
        u.note = w.note;
        u.prevSource = w.prevSource;
        u.flags = [...w.flags];
        // §10 step 1 compares the stored hash with the source. A mismatch here means the source
        // was replaced without the update flow: send the row to review, flagged.
        if (u.sourceHash !== '' && u.status !== 'untranslated' && u.sourceHash !== sourceHash(u.source)) {
          u.status = 'needs-review';
          u.flags.push('source-changed');
          sourceChangedOutside++;
        }
      }
      obsoleteWorkRows += file.obsoleteWork.length;
    }),
  );
  const scripts = listScriptText(files, src.read);
  if (sourceChangedOutside > 0) {
    warnings.push(msg('load.sourceChangedOutside', { count: sourceChangedOutside }));
  }
  const review = { needsReview: 0, changedSource: 0, renamed: 0, whitespaceOnly: 0 };
  for (const f of files) {
    for (const u of f.units) {
      if (u.status === 'needs-review') review.needsReview++;
      if (u.prevSource !== '' && !u.flags.includes('source-whitespace')) review.changedSource++;
      if (u.flags.some((x) => x.startsWith('key-renamed:'))) review.renamed++;
      if (u.flags.includes('source-whitespace')) review.whitespaceOnly++;
    }
  }
  if (obsoleteWorkRows > 0) warnings.push(msg('load.obsoleteWorkRows', { count: obsoleteWorkRows }));
  if (workFiles === 0) {
    for (const b of config.bases) {
      warnings.push(b.madeFrom ? msg('load.noWorkFilesMadeFrom', { base: b.name, version: b.madeFrom }) : msg('load.noWorkFiles', { base: b.name }));
    }
  }
  // A script with no listed string is not a file to translate.
  files = files.filter((f) => f.units.length + f.obsoleteWork.length + f.hiddenWork.length + f.screen.length > 0 || !isScript(f));
  return {
    config,
    files,
    glossary,
    style,
    report: {
      files: files.length,
      units: files.reduce((n, f) => n + f.units.length, 0),
      skippedFiles,
      refs,
      bases,
      scripts,
      workFiles,
      obsoleteWorkRows,
      sourceChangedOutside,
      review,
      warnings,
    },
  };
}

/** `work/_obsolete/<path without extension>.work.tsv` (§10: removed keys move to work/_obsolete/). */
export function obsoleteFilePath(path: string): string {
  return `work/_obsolete/${stemOf(path)}.work.tsv`;
}

function stemOf(path: string): string {
  return path.endsWith('.loc.tsv') ? path.slice(0, -'.loc.tsv'.length) : path.replace(/\.[^./]*$/, '');
}

/** `work/<target>/<path without extension>.work.tsv` (§4). `.loc.tsv` counts as one extension. */
export function workFilePath(config: ProjectConfig, path: string): string {
  return `${workDir(config)}/${stemOf(path)}.work.tsv`;
}

/**
 * Flags that belong to a pending review; accepting the row clears them (DECISIONS M2b rule 1).
 * `bulk-replace` (M2c) is cleared the same way: once the row is accepted or edited by hand,
 * the replace has been looked at.
 */
const REVIEW_FLAG = (f: string) =>
  f.startsWith('key-renamed:') ||
  f === 'source-whitespace' ||
  f === 'source-changed' ||
  f === 'bulk-replace' ||
  // M3 pipeline proposals: accepting means a person checked them.
  f === 'fuzzy' ||
  f.startsWith('fuzzy:') ||
  f === 'numbers-differ' ||
  f === 'choose';

/** True when the row waits for review of a source change or a rename. */
export function inReview(unit: Unit): boolean {
  return (
    unit.status === 'needs-review' ||
    unit.prevSource !== '' ||
    unit.flags.some((f) => f.startsWith('key-renamed:') || f === 'source-whitespace' || f === 'source-changed')
  );
}

/**
 * A key-renamed row in review whose source text did not change: the old key's text equals the
 * new one (no prevSource) and nothing else is pending. Safe to accept in bulk (M2c).
 */
export function isUnchangedRename(unit: Unit): boolean {
  return (
    unit.status === 'needs-review' &&
    unit.target !== '' &&
    unit.prevSource === '' &&
    unit.flags.some((f) => f.startsWith('key-renamed:')) &&
    !unit.flags.includes('source-changed') &&
    !unit.flags.includes('source-whitespace')
  );
}

/** The row as accepted: prevSource and review flags cleared (§4: prevSource is cleared on accept). */
function accepted(unit: Unit): Pick<Unit, 'prevSource' | 'flags'> {
  return { prevSource: '', flags: unit.flags.filter((f) => !REVIEW_FLAG(f)) };
}

/**
 * The user's edit of a target. Real line breaks become the literal `\n` that game text uses,
 * and tabs become spaces. An empty result marks the row untranslated. Editing a row in review
 * accepts it.
 */
export function editTarget(unit: Unit, text: string): Unit {
  const target = text.replace(/\r\n|\r|\n/g, '\\n').replaceAll('\t', ' ');
  if (target === unit.target) return unit;
  if (target === '') {
    // Accepted QA findings belong to the translation that is gone.
    const { prevSource, flags } = accepted(unit);
    return { ...unit, prevSource, flags: flags.filter((f) => !/^(qa|consistent)-ok:/.test(f)), target: '', status: 'untranslated', origin: '', sourceHash: '' };
  }
  return { ...unit, ...accepted(unit), target, status: 'edited', origin: 'manual', sourceHash: sourceHash(unit.source) };
}

/** A status set by hand. Setting a status on a row in review accepts it. */
export function setStatus(unit: Unit, status: Status): Unit {
  if (status === unit.status && !inReview(unit)) return unit;
  if (status === 'untranslated') throw new CoreError('edit.clearToUntranslate', {}, 'to mark a row untranslated, clear the target');
  if (unit.target === '') throw new CoreError('edit.emptyTargetStatus', { status }, `a row with an empty target cannot be "${status}"`);
  return { ...unit, ...accepted(unit), status, sourceHash: sourceHash(unit.source) };
}

/**
 * The "Accept unchanged renames" shortcut (M2c, fixed in M2d). The row only changed its key, and
 * no person reviewed it, so it does not become `reviewed`: it goes back to the status its origin
 * implies (base or TM → inherited, manual → edited, DeepL → mt). Only the rename flag is cleared;
 * `bulk-replace` stays, because nobody has looked at that change either.
 */
export function acceptUnchangedRename(unit: Unit): Unit {
  if (!isUnchangedRename(unit)) throw new CoreError('accept.notUnchangedRename', { key: unit.key }, `row "${unit.key}" is not an unchanged rename: its source text changed or it is not in review`);
  const status: Status = unit.origin === 'manual' ? 'edited' : unit.origin === 'deepl' ? 'mt' : 'inherited';
  return { ...unit, status, prevSource: '', flags: unit.flags.filter((f) => !f.startsWith('key-renamed:')), sourceHash: sourceHash(unit.source) };
}

/**
 * Takes a TM suggestion (side panel, §8) as the target: a person chose it, so status edited, and
 * the origin records where the text came from. Like an edit, it accepts a row in review.
 */
export function useSuggestion(unit: Unit, text: string): Unit {
  const next = editTarget(unit, text);
  return next.target === '' ? next : { ...next, status: 'edited', origin: 'tm' };
}

/**
 * Marks a row keep-as-is: the game shows the original, so a translation it has is taken out. The
 * mark is skipped by autoprepare (§6 step 2). Clearing the mark lets the row wait for a translation.
 */
export function setKeepAsIs(unit: Unit, keep: boolean): Unit {
  const has = unit.flags.includes('keep-as-is');
  const copy = unit.target.trim() === unit.source.trim();
  if (keep ? has && (unit.target === '' || copy) : !has) return unit;
  const flags = unit.flags.filter((f) => f !== 'keep-as-is');
  const bare = !keep && !copy ? { ...unit, flags } : editTarget({ ...unit, flags }, '');
  return keep ? { ...bare, flags: [...bare.flags, 'keep-as-is'] } : bare;
}

/** "Accept": the target stays as it is and is now reviewed against the current source. */
export function acceptRow(unit: Unit): Unit {
  if (unit.target === '') return { ...unit, ...accepted(unit) };
  return setStatus(unit, 'reviewed');
}

export function isTranslated(unit: Unit): boolean {
  return unit.status !== 'untranslated';
}

export function fileProgress(file: ProjectFile): { total: number; translated: number } {
  let translated = 0;
  for (const u of file.units) if (isTranslated(u)) translated++;
  return { total: file.units.length, translated };
}

const toWorkRow = (u: Unit): WorkRow => ({
  key: u.key,
  target: u.target,
  status: u.status,
  origin: u.origin,
  sourceHash: u.sourceHash,
  note: u.note,
  prevSource: u.prevSource,
  flags: u.flags.filter(isStoredFlag),
});

/** Every key of the file, plus rows that are not listed, for the work file. */
export function toWorkRows(file: ProjectFile): WorkRow[] {
  const rows = file.units.map(toWorkRow);
  return [...rows, ...file.obsoleteWork, ...file.hiddenWork].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

export async function saveWorkFile(fs: ProjectFs, config: ProjectConfig, file: ProjectFile): Promise<string> {
  const path = workFilePath(config, file.path);
  await fs.write(path, writeWorkFile(toWorkRows(file)));
  return path;
}
