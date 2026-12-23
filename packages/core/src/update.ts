// First import of an existing translation and the source update flow, SPEC §10.
//
// One planner (`planUpdate`) serves both: it takes the old source text per file, the work state
// keyed by old keys, and the new source, and returns the new work rows, the rows for
// work/_obsolete/, and the counts of each case. Rules (§10 and DECISIONS M2/M2b):
//  - changed source (stored sourceHash ≠ hash of the new text) with a target → needs-review,
//    prevSource = old text, sourceHash = new hash;
//  - whitespace-only change → status kept, prevSource = old text, flag source-whitespace;
//  - a row still in review keeps the prevSource it has (the text its target was made for);
//  - a removed key and a new key in the same file with the same `_`-separated parts, unique in
//    both directions → the row moves to the new key, needs-review, flag key-renamed:<old key>;
//  - other removed keys with work → work/_obsolete/; new keys → untranslated.
import type { LuaEnvelope } from './adapters/lua.ts';
import { sourceDir, type ProjectConfig } from './config.ts';
import { joinPath, type ProjectFs, type ReadFs } from './fs.ts';
import { CoreError } from './messages.ts';
import { sourceHash } from './hash.ts';
import { isOrderKey, pairLua } from './luapair.ts';
import type { Status, Unit } from './model.ts';
import { loadProject, obsoleteFilePath, type Project, readFolder, workFilePath } from './project.ts';
import { isScript, scriptStrings } from './scripts.ts';
import { readWorkFile, type WorkRow, writeWorkFile } from './workfile.ts';

export interface UpdateCounts {
  /** Rows in both versions whose source did not change. */
  unchanged: number;
  /** Translated rows whose source changed: now needs-review. */
  changed: number;
  /** Translated rows whose source changed only in whitespace: status kept, flagged. */
  whitespaceOnly: number;
  /** Rows carried to a renamed key: needs-review, flag key-renamed. */
  renamed: number;
  /** New keys: untranslated. */
  added: number;
  /** Removed keys with a translation or note: moved to work/_obsolete/. */
  removed: number;
  /** Removed keys with nothing to keep (untranslated): dropped. */
  removedEmpty: number;
  /** Untranslated rows whose source text changed (nothing to review). */
  changedUntranslated: number;
  /** Rows written to work/_obsolete/ by this run (removed + base keys without a source key). */
  obsoleteRows: number;
}

export interface UpdateReport extends UpdateCounts {
  filesAdded: string[];
  filesRemoved: string[];
}

export interface ImportReport extends UpdateCounts {
  base: string;
  /** The version the base was joined to; undefined means the current source. */
  fromVersion: string | undefined;
  status: Status;
  /** Base rows with text joined to a source key of that version. */
  imported: number;
  /** Base rows with an empty text (§3: no translation). */
  baseEmpty: number;
  /** Base rows with text whose key is in no source file of that version: to work/_obsolete/. */
  baseKeysWithoutSource: number;
  /**
   * Base rows of scripts whose key is an order (`Check#4`, `LIST[3]`) and whose code is not in the
   * source version (luapair.ts). Not imported; they stay untranslated.
   */
  misaligned: number;
}


const zero = (): UpdateCounts => ({
  unchanged: 0, changed: 0, whitespaceOnly: 0, renamed: 0, added: 0, removed: 0, removedEmpty: 0, changedUntranslated: 0, obsoleteRows: 0,
});

/** Whitespace for the whitespace-only rule: \s covers space, tab, CR, LF, NBSP and Unicode spaces. */
const normalizeSpace = (s: string) => s.replace(/\s+/gu, ' ').trim();

/**
 * True when the texts differ only in whitespace runs and leading or trailing whitespace.
 * The literal two-character `\n` of game text is markup, not whitespace (DECISIONS M2).
 */
export function isWhitespaceOnly(before: string, after: string): boolean {
  return before !== after && normalizeSpace(before) === normalizeSpace(after);
}

/** Key parts as a multiset signature. Whitespace around the key (a stray CR) is ignored. */
const signature = (key: string) => key.trim().split('_').sort().join('\u0000');

/**
 * §10 step 4: old keys matched to new keys whose `_`-separated parts are the same multiset,
 * where exactly one old and exactly one new key have that signature.
 */
export function matchRenames(oldKeys: readonly string[], newKeys: readonly string[]): Map<string, string> {
  const count = (keys: readonly string[]) => {
    const m = new Map<string, string[]>();
    for (const k of keys) {
      const s = signature(k);
      const list = m.get(s);
      if (list) list.push(k);
      else m.set(s, [k]);
    }
    return m;
  };
  const olds = count(oldKeys);
  const news = count(newKeys);
  const out = new Map<string, string>();
  for (const k of oldKeys) {
    const s = signature(k);
    const o = olds.get(s)!;
    const n = news.get(s);
    if (o.length === 1 && n?.length === 1) out.set(k, n[0]!);
  }
  return out;
}

const blank = (key: string): WorkRow => ({
  key, target: '', status: 'untranslated', origin: '', sourceHash: '', note: '', prevSource: '', flags: [],
});
const hasWork = (w: WorkRow | undefined) => w !== undefined && (w.target !== '' || w.note !== '');
const withoutRename = (flags: string[]) => flags.filter((f) => !f.startsWith('key-renamed:'));

export interface SourceText {
  /** Ordered rows of each file: key and text. */
  files: Map<string, { key: string; text: string }[]>;
}

export interface Plan {
  work: Map<string, WorkRow[]>;
  obsolete: Map<string, WorkRow[]>;
  counts: UpdateCounts;
}

/** The core of §10: old source + work state → new work rows, obsolete rows and counts. */
export function planUpdate(
  oldText: Map<string, Map<string, string>>,
  state: Map<string, Map<string, WorkRow>>,
  next: Map<string, { key: string; text: string }[]>,
  counts: UpdateCounts = zero(),
): Plan {
  const work = new Map<string, WorkRow[]>();
  const obsolete = new Map<string, WorkRow[]>();
  const toObsolete = (file: string, w: WorkRow) => {
    const list = obsolete.get(file) ?? [];
    list.push(w);
    obsolete.set(file, list);
    counts.obsoleteRows++;
  };
  const files = new Set([...oldText.keys(), ...next.keys(), ...state.keys()]);
  for (const file of files) {
    const o = oldText.get(file) ?? new Map<string, string>();
    const s = state.get(file) ?? new Map<string, WorkRow>();
    const n = next.get(file);
    if (!n) {
      for (const key of o.keys()) {
        if (hasWork(s.get(key))) {
          counts.removed++;
          toObsolete(file, s.get(key)!);
        } else counts.removedEmpty++;
      }
      for (const [key, w] of s) if (!o.has(key)) toObsolete(file, w); // stale rows of a removed file
      continue;
    }
    const newKeys = new Set(n.map((r) => r.key));
    const removedKeys = [...o.keys()].filter((k) => !newKeys.has(k));
    const addedKeys = n.map((r) => r.key).filter((k) => !o.has(k));
    const renamedFrom = new Map([...matchRenames(removedKeys, addedKeys)].map(([a, b]) => [b, a]));
    const carried = new Set<string>();
    const rows: WorkRow[] = [];
    for (const { key, text } of n) {
      const oldKey = o.has(key) ? key : renamedFrom.get(key);
      const w = oldKey !== undefined ? s.get(oldKey) : s.get(key);
      if (oldKey === undefined) {
        // A new key. If a stale work row has this key (it left the source earlier and came back),
        // its work is kept and sent to review.
        if (hasWork(w)) {
          rows.push({ ...w!, status: w!.target ? 'needs-review' : w!.status, sourceHash: w!.target ? sourceHash(text) : '' });
          carried.add(key);
          counts.changed++;
        } else {
          rows.push(blank(key));
          counts.added++;
        }
        continue;
      }
      const before = o.get(oldKey)!;
      if (oldKey !== key) {
        carried.add(oldKey);
        if (hasWork(w)) {
          counts.renamed++;
          const target = w!.target !== '';
          rows.push({
            ...w!,
            key,
            status: target ? 'needs-review' : w!.status,
            sourceHash: target ? sourceHash(text) : w!.sourceHash,
            prevSource: w!.prevSource || (before !== text ? before : ''),
            flags: [...withoutRename(w!.flags), `key-renamed:${oldKey}`],
          });
        } else {
          rows.push(blank(key));
          counts.added++;
        }
        continue;
      }
      // Same key in both versions.
      const row = w ?? blank(key);
      const changedSource = row.sourceHash !== '' ? row.sourceHash !== sourceHash(text) : before !== text;
      if (!changedSource) {
        counts.unchanged++;
        rows.push(row);
      } else if (row.target === '') {
        counts.changedUntranslated++;
        rows.push(row);
      } else {
        const ws = isWhitespaceOnly(before, text);
        if (ws) counts.whitespaceOnly++;
        else counts.changed++;
        if (row.prevSource !== '') {
          // Still in review: keep the text the target was made for; review again unless the
          // pending change itself is only whitespace.
          const stillWs = isWhitespaceOnly(row.prevSource, text);
          rows.push({
            ...row,
            status: stillWs ? row.status : 'needs-review',
            sourceHash: sourceHash(text),
            flags: stillWs ? row.flags : row.flags.filter((f) => f !== 'source-whitespace'),
          });
        } else if (ws) {
          rows.push({ ...row, sourceHash: sourceHash(text), prevSource: before, flags: [...row.flags, 'source-whitespace'] });
        } else {
          rows.push({ ...row, status: 'needs-review', sourceHash: sourceHash(text), prevSource: before });
        }
      }
    }
    for (const key of removedKeys) {
      if (carried.has(key)) continue;
      if (hasWork(s.get(key))) {
        counts.removed++;
        toObsolete(file, s.get(key)!);
      } else counts.removedEmpty++;
    }
    // Stale rows (already not in the old source) that did not come back.
    for (const [key, w] of s) if (!o.has(key) && !newKeys.has(key)) toObsolete(file, w);
    work.set(file, rows);
  }
  return { work, obsolete, counts };
}

function workRow(u: Unit): WorkRow {
  return {
    key: u.key, target: u.target, status: u.status, origin: u.origin, sourceHash: u.sourceHash, note: u.note,
    prevSource: u.prevSource, flags: [...u.flags],
  };
}

/** One text file of a version, with the script it came from. */
interface VersionFile {
  rows: { key: string; text: string }[];
  script: LuaEnvelope | undefined;
}

async function filesOf(fs: ReadFs, config: ProjectConfig, dir: string): Promise<{ files: Map<string, VersionFile>; read: Awaited<ReturnType<typeof readFolder>>['read'] }> {
  const { read } = await readFolder(fs, config, dir);
  return {
    read,
    files: new Map(read.map((f) => [f.path, { rows: f.rows.map((r) => ({ key: r.key, text: r.text })), script: isScript(f) ? (f.envelope as LuaEnvelope) : undefined }])),
  };
}

/**
 * The key in `next` of each key of `old`, for one file. Only order keys of scripts move; one whose
 * line is gone gets a key that `next` does not have, so its work goes to work/_obsolete/.
 */
function movedKeys(old: VersionFile | undefined, next: LuaEnvelope | undefined): (key: string) => string {
  if (!old?.script || !next) return (key) => key;
  const pairs = pairLua(next, old.script, true);
  const taken = new Set(next.spans.map((s) => s.key));
  return (key) => (isOrderKey(key) ? (pairs.get(key) ?? (taken.has(key) ? `${key} (old)` : key)) : key);
}

const asMap = (rows: { key: string; text: string }[]) => new Map(rows.map((r) => [r.key, r.text]));

async function writeResult(fs: ProjectFs, project: Project, plan: Plan, removedSourceFiles: string[]) {
  const { config } = project;
  for (const [file, rows] of plan.work) {
    // Writing a file of only untouched untranslated rows is not needed when it never had one.
    await fs.write(workFilePath(config, file), writeWorkFile(rows));
  }
  for (const file of removedSourceFiles) await fs.remove(workFilePath(config, file));
  for (const [file, rows] of plan.obsolete) {
    const path = obsoleteFilePath(file);
    let existing: WorkRow[] = [];
    try {
      existing = readWorkFile(await fs.read(path));
    } catch {
      /* no obsolete file yet */
    }
    const merged = new Map(existing.map((r) => [r.key, r]));
    for (const r of rows) merged.set(r.key, r);
    await fs.write(path, writeWorkFile([...merged.values()]));
  }
}

/** The files a first import fills: nothing translated, no note or flag, no obsolete row (see firstImport). */
export function filesForFirstImport(project: Pick<Project, 'files'>): string[] {
  return project.files
    .filter((f) => f.obsoleteWork.length === 0 && f.units.every((u) => u.status === 'untranslated' && u.flags.length === 0 && u.note === ''))
    .map((f) => f.path);
}

/**
 * §10 "First import of an existing translation". Joins the base to its `made_from` version (or
 * the current source), then runs the update flow to the current source.
 *
 * It fills only files that have nothing yet: no translated row, no note or flag, no obsolete row.
 * On a new project that is every file. Later it is the files added since, such as the Lua scripts
 * once the lua adapter reads them (M6), while files already worked on are never touched. It
 * refuses when no file is left to fill.
 */
export async function firstImport(
  fs: ProjectFs,
  project: Project,
  baseName: string,
  options: { status?: 'inherited' | 'reviewed' } = {},
): Promise<{ project: Project; report: ImportReport }> {
  const { config } = project;
  const base = config.bases.find((b) => b.name === baseName);
  if (!base) throw new CoreError('import.noBase', { base: baseName }, `no base named "${baseName}" in project.yaml`);
  const eligible = new Set(filesForFirstImport(project));
  const whole = eligible.size === project.files.length;
  if (eligible.size === 0) {
    const translated = project.files.reduce((n, f) => n + f.units.filter((u) => u.status !== 'untranslated').length, 0);
    throw new CoreError('import.notEmpty', { count: translated }, `every file already has translations (${translated} rows); the first import fills only files that have none`);
  }
  /** On a new project every base file takes part (base files with no source go to obsolete); later only new files. */
  const takesPart = (file: string) => whole || eligible.has(file);

  const version = base.madeFrom === undefined ? undefined : config.versions.find((v) => v.id === base.madeFrom);
  const fromDir = version ? version.sources[config.languages.source] : sourceDir(config);
  if (!fromDir) throw new CoreError('import.noVersionSource', { version: base.madeFrom ?? '', lang: config.languages.source }, `version "${base.madeFrom}" has no "${config.languages.source}" source folder`);
  const status: Status = options.status ?? 'inherited';

  const from = (await filesOf(fs, config, fromDir)).files;
  const baseTexts = (await filesOf(fs, config, base.folder)).files;
  const counts = zero();
  const report = { base: base.name, fromVersion: version?.id, status, imported: 0, baseEmpty: 0, baseKeysWithoutSource: 0, misaligned: 0 };

  // Join the base to the version it was made from.
  const state = new Map<string, Map<string, WorkRow>>();
  const obsoleteBase = new Map<string, WorkRow[]>();
  const origin = `base:${base.name}` as const;
  for (const [file, { rows: baseRows, script }] of baseTexts) {
    if (!takesPart(file)) continue;
    const src = from.get(file);
    const srcMap = src ? asMap(src.rows) : new Map<string, string>();
    const pairs = src?.script && script ? pairLua(src.script, script) : undefined;
    const rows: typeof baseRows = [];
    const s = new Map<string, WorkRow>();
    const baseOnly: string[] = [];
    for (const { key: baseKey, text } of baseRows) {
      const key = pairs && isOrderKey(baseKey) ? pairs.get(baseKey) : baseKey;
      if (key === undefined) {
        if (text !== '') report.misaligned++;
        continue;
      }
      rows.push({ key, text });
      if (text === '') {
        if (srcMap.has(key)) report.baseEmpty++;
        continue;
      }
      if (srcMap.has(key)) {
        s.set(key, { ...blank(key), target: text, status, origin, sourceHash: sourceHash(srcMap.get(key)!) });
        report.imported++;
      } else baseOnly.push(key);
    }
    const baseKeys = new Set(rows.map((r) => r.key));
    const srcOnly = [...srcMap.keys()].filter((k) => !baseKeys.has(k));
    const renames = matchRenames(baseOnly, srcOnly);
    const baseMap = asMap(rows);
    for (const key of baseOnly) {
      const to = renames.get(key);
      if (to !== undefined) {
        s.set(to, {
          ...blank(to), target: baseMap.get(key)!, status: 'needs-review', origin, sourceHash: sourceHash(srcMap.get(to)!), flags: [`key-renamed:${key}`],
        });
        counts.renamed++;
      } else {
        report.baseKeysWithoutSource++;
        const list = obsoleteBase.get(file) ?? [];
        list.push({ ...blank(key), target: baseMap.get(key)!, status, origin });
        obsoleteBase.set(file, list);
      }
    }
    if (s.size > 0) state.set(file, s);
  }

  // Then update from that version to the current source (§10 step 3), or take the join as is.
  const current = new Map(project.files.filter((f) => eligible.has(f.path)).map((f) => [f.path, f.units.map((u) => ({ key: u.key, text: u.source }))]));
  let plan: Plan;
  if (version) {
    const scripts = new Map(project.files.filter(isScript).map((f) => [f.path, f.envelope as LuaEnvelope]));
    const oldText = new Map<string, Map<string, string>>();
    for (const [f, old] of from) {
      if (!takesPart(f)) continue;
      const move = movedKeys(old, scripts.get(f));
      oldText.set(f, asMap(old.rows.map((r) => ({ key: move(r.key), text: r.text }))));
      const s = state.get(f);
      if (s) state.set(f, new Map([...s].map(([key, w]) => [move(key), { ...w, key: move(key) }])));
    }
    plan = planUpdate(oldText, state, current, counts);
  } else {
    const work = new Map<string, WorkRow[]>();
    for (const [file, rows] of current) {
      const s = state.get(file);
      work.set(file, rows.map(({ key }) => s?.get(key) ?? blank(key)));
      for (const { key } of rows) if (!s?.has(key)) counts.added++;
    }
    plan = { work, obsolete: new Map(), counts };
  }
  for (const [file, rows] of obsoleteBase) {
    const list = plan.obsolete.get(file) ?? [];
    plan.obsolete.set(file, [...list, ...rows]);
    counts.obsoleteRows += rows.length;
  }

  await writeResult(fs, project, plan, []);
  return { project: await loadProject(fs), report: { ...counts, ...report } };
}

/**
 * §10 "Update flow": compares the project with a new source version (`next`, a folder in the same
 * layout as sources/<lang>/), writes the work files, then replaces sources/<lang>/ wholesale.
 * The replaced source is not archived (prevSource carries what the review needs).
 */
export async function updateSource(fs: ProjectFs, project: Project, next: ReadFs): Promise<{ project: Project; report: UpdateReport }> {
  const { config } = project;
  const old = (await filesOf(fs, config, sourceDir(config))).files;
  const incomingFiles = await filesOf(next, config, '');
  const { kinds } = scriptStrings(incomingFiles.read);
  const oldText = new Map<string, Map<string, string>>();
  const state = new Map<string, Map<string, WorkRow>>();
  for (const f of project.files) {
    const move = movedKeys(old.get(f.path), incomingFiles.files.get(f.path)?.script);
    oldText.set(f.path, new Map(f.units.map((u) => [move(u.key), u.source])));
    state.set(f.path, new Map([...f.units.map(workRow), ...f.obsoleteWork, ...f.hiddenWork].map((w) => [move(w.key), { ...w, key: move(w.key) }])));
  }
  // New strings that a script does not show are not rows to translate, so they are not counted.
  const nextText = new Map<string, { key: string; text: string }[]>();
  for (const [path, f] of incomingFiles.files) {
    const kind = kinds.get(path);
    const [before, work] = [oldText.get(path), state.get(path)];
    const rows = kind ? f.rows.filter((r) => kind.get(r.key) === 'shown' || before?.has(r.key) || work?.has(r.key)) : f.rows;
    if (!kind || rows.length > 0 || before) nextText.set(path, rows);
  }
  const plan = planUpdate(oldText, state, nextText);
  const filesAdded = [...nextText.keys()].filter((f) => !oldText.has(f)).sort();
  const filesRemoved = [...oldText.keys()].filter((f) => !nextText.has(f)).sort();

  // Work files first: if the run stops before sources/ is replaced, the load-time check sees the
  // hash mismatch on the old source and sends those rows to review, so nothing is lost silently.
  await writeResult(fs, project, plan, filesRemoved);
  const dir = sourceDir(config);
  const incoming = await next.list('');
  for (const p of incoming) await fs.write(joinPath(dir, p), await next.read(p));
  const keep = new Set(incoming);
  for (const p of await fs.list(dir)) if (!keep.has(p)) await fs.remove(joinPath(dir, p));

  return { project: await loadProject(fs), report: { ...plan.counts, filesAdded, filesRemoved } };
}
