// App state (Zustand). Core owns the data rules; this file only sequences loading, autosave
// and export. Units are replaced in place in `file.units`, so the grid's row objects stay in sync.
import {
  type BackupDiff,
  type BackupInfo,
  type BackupReason,
  compareBackup,
  createBackup,
  listBackups,
  originalsId,
  removeBackups,
  restoreBackup,
  staleBackups,
  toWorkRows,
  workFilePath,
  writeWorkFile,
  acceptRow,
  acceptUnchangedRename,
  applyAutoprepare,
  type AutopreparePlan,
  acceptDraft,
  attachDrafts,
  buildMod,
  type BuildSummary,
  type CarryReport,
  carryWork,
  buildTm,
  editGlossary,
  GLOSSARY_FILE,
  type GlossaryEdit,
  parseGlossary,
  similarRows,
  type SimilarRow,
  sourceIndex,
  type SourceIndex,
  connectPacks,
  type ConnectReport,
  createModProject,
  type InstalledMod,
  type Reference,
  type ModProjectOptions,
  planModProject,
  updateFromPacks,
  packPlace,
  type PacksConfig,
  copyTranslatable,
  detectFolders,
  NEW_PROJECT_FILES,
  type NewProjectOptions,
  newProjectYaml,
  validateNewProject,
  checkProject,
  type DeeplPlan,
  type DeeplRunOptions,
  type DeeplRunResult,
  loadDeeplCache,
  planDeepl,
  planText,
  runDeepl,
  runText,
  checkUnit,
  planAutoprepare,
  projectQaContext,
  reviewRow,
  type QaContext,
  type QaIssue,
  qaKey,
  type QaSummary,
  summarize,
  setKeepAsIs,
  editTarget,
  type PlannedFix,
  type Tm,
  exportProject,
  type ExportSummary,
  firstImport,
  type ImportReport,
  isUnchangedRename,
  loadProject,
  type Project,
  CoreError,
  type CoreMessage,
  messageOf,
  ProjectConfigError,
  type ProjectFs,
  saveWorkFile,
  type Unit,
  type UpdateReport,
  updateSource,
} from '@tw/core';
import { create } from 'zustand';
import type { StepId } from './logic/checklist.ts';
import { isBool, isNumber, loadPref, savePref } from './logic/prefs.ts';
import { modAdvice, packStates, takenDates } from './logic/mods.ts';
import { allInstalled } from './mods.ts';
import { EMPTY_STATE, parseState, type ProjectState, serializeState, STATE_PATH, type StepMark } from './logic/projectState.ts';
import { popStep, pushStep, type UndoStep } from './logic/undo.ts';
import { backend, type InstallResult } from './backend.ts';

export type SaveState = 'saved' | 'pending' | 'saving' | 'error';

/** What a step of changes did, for the Edit menu's Undo label. */
export type ChangeKind = 'edit' | 'status' | 'paste' | 'fix' | 'draft' | 'reset' | 'accept' | 'keep' | 'suggestion' | 'mt' | 'qaOk' | 'similar' | 'ai';
/** Changes that are offered to the other rows with the same original. */
const FOLLOWED: ReadonlySet<ChangeKind> = new Set<ChangeKind>(['edit', 'status', 'paste', 'fix', 'draft', 'accept', 'keep', 'suggestion', 'mt']);

/** Rows with the same original as the last change, which could get the same (§8 "Group edit"). */
export interface SimilarOffer {
  project: Project;
  kind: ChangeKind;
  /** `was` and `status`: the row when it was offered; one changed since then is left alone. */
  rows: (SimilarRow & { was: string; status: Unit['status'] })[];
}
export interface RowBefore {
  file: string;
  unit: Unit;
  before: Unit;
}

export interface NewProjectInput {
  folder: string;
  options: Omit<NewProjectOptions, 'folders'>;
  sourceDir: string;
  refs: { id: string; lang: string; dir: string }[];
  baseDir?: string | undefined;
  versionDir?: string | undefined;
}

export interface NewProjectProgress {
  /** source, reference, base or version */
  step: string;
  done: number;
  total: number;
}

/** QA results (§9): computed on load and after edits, never stored in work files. */
export interface QaState {
  project: Project;
  ctx: QaContext;
  /** Issues by qaKey(file, key). */
  issues: Map<string, QaIssue[]>;
  summary: QaSummary;
}

function computeQa(project: Project): QaState {
  const ctx = projectQaContext(project);
  const { issues, summary } = checkProject(project, ctx);
  return { project, ctx, issues, summary };
}

/** Rechecks one file after an edit; returns a new state object so the UI re-renders. */
function recheckFile(qa: QaState, path: string): QaState {
  const file = qa.project.files.find((f) => f.path === path);
  if (!file) return qa;
  for (const u of file.units) {
    const list = checkUnit(u, qa.ctx);
    const k = qaKey(path, u.key);
    if (list.length > 0) qa.issues.set(k, list);
    else qa.issues.delete(k);
  }
  // Texts a script searches for: the game rows that must hold them may be in other files.
  if (file.sought.size > 0) {
    for (const [k, row] of qa.ctx.links ?? []) {
      if (!row.texts.some((x) => x.file === path)) continue;
      const list = checkUnit(row.unit, qa.ctx);
      if (list.length > 0) qa.issues.set(k, list);
      else qa.issues.delete(k);
    }
  }
  return { ...qa, summary: summarize(qa.issues.values()) };
}

const NO_ISSUES: QaIssue[] = [];

/** The rows of an offer that nothing has changed since. */
export const openOffer = (o: SimilarOffer) => o.rows.filter((r) => r.unit.target === r.was && r.unit.status === r.status);

let sources: { project: Project; index: SourceIndex } | undefined;
/** What the rows with the same original could take over from the rows just changed. */
function offerSimilar({ project, qa }: { project?: Project | undefined; qa?: QaState | undefined }, kind: ChangeKind, changed: readonly RowBefore[]): SimilarOffer | undefined {
  // A bulk fix already went through every row the user wanted.
  if (!project || !qa || !FOLLOWED.has(kind) || (kind === 'fix' && changed.length > 1)) return undefined;
  if (sources?.project !== project) sources = { project, index: sourceIndex(project) };
  const leaders = changed.filter((c) => kind !== 'keep' || c.unit.target === '').map((c) => ({ unit: c.unit, before: c.before.target }));
  const rows = similarRows(sources.index, leaders, qa.ctx).map((r) => ({ ...r, was: r.unit.target, status: r.unit.status }));
  // After a bulk action only what is safe to follow is worth a question.
  return rows.length > 0 && (changed.length === 1 || rows.some((r) => r.chosen)) ? { project, kind, rows } : undefined;
}

/** §7 step 7: DeepL drafts live in `mt.deepl`, rebuilt from the cache after every load. */
/**
 * Reads .cache/state.json. A project opened before M8 has no file yet: the times it remembered in
 * this app's storage move into the project then.
 */
async function loadState(fs: ProjectFs, root: string): Promise<ProjectState> {
  let text: string | undefined;
  try {
    text = new TextDecoder().decode(await fs.read(STATE_PATH));
  } catch {
    text = undefined;
  }
  if (text !== undefined) return parseState(text);
  const preparedAt = loadPref(root, 'prepared.at', 0, isNumber) || undefined;
  const exportedAt = loadPref(root, 'exported.at', 0, isNumber) || undefined;
  return { preparedAt, exportedAt, marks: {} };
}

async function withDrafts(fs: ProjectFs, project: Project): Promise<Project> {
  try {
    attachDrafts(project, await loadDeeplCache(fs));
  } catch {
    /* an unreadable cache only means no drafts are shown */
  }
  return project;
}

interface State {
  phase: 'start' | 'loading' | 'ready' | 'error';
  root?: string | undefined;
  fs?: ProjectFs | undefined;
  project?: Project | undefined;
  loadMs?: number | undefined;
  errors: CoreMessage[];
  selected?: string | undefined;
  dirty: Set<string>;
  save: SaveState;
  saveError?: CoreMessage | undefined;
  /** Bumped on every edit, so progress counts re-render. */
  version: number;
  exporting: boolean;
  exported?: (ExportSummary & { at: Date }) | undefined;
  exportError?: CoreMessage | undefined;
  /** First import or source update in progress, and the report of the last one (§10). */
  running?: 'import' | 'update' | undefined;
  lastRun?: { kind: 'import'; report: ImportReport } | { kind: 'update'; report: UpdateReport; from: string; referenceOnly?: boolean } | undefined;
  runError?: CoreMessage | undefined;
  qa?: QaState | undefined;
  /** The QA issues of one row (empty for a clean or untranslated row). */
  qaOf(file: string, key: string): QaIssue[];

  runImport(base: string, reviewed: boolean): Promise<void>;
  runUpdate(): Promise<void>;
  dismissRun(): void;
  /**
   * Accepts rows and autosaves their files; returns how many changed. `review` is the Accept rule
   * (a person reviewed them: `reviewed`); `unchanged-rename` is the rename shortcut, which restores
   * the status the origin implies (`inherited` for a base), because nobody reviewed those rows.
   */
  acceptMany(rows: { file: string; unit: Unit }[], mode?: 'review' | 'unchanged-rename'): number;
  /** Replaces the project with a fresh load from disk (after a replace or an undo). */
  reload(): Promise<void>;
  /** The project's TM (§6), built on first use and rebuilt after a reload or a run. */
  getTm(): Tm;
  /** Autoprepare (§6): plan (no writes), then apply. */
  prepared?: AutopreparePlan | undefined;
  planPrepare(): void;
  applyPrepare(): Promise<{ files: number; rows: number } | undefined>;
  /** DeepL (§7): a dry run (no cost), and a run of a confirmed plan. Drafts go to mt.deepl. */
  planDeepl(options: DeeplRunOptions): Promise<DeeplPlan>;
  runDeepl(plan: DeeplPlan): Promise<DeeplRunResult>;
  /** One text for the editor: a dry run (`lang` is its language, or AUTO_LANG), then the run. No row changes. */
  planText(text: string, lang: string): Promise<DeeplPlan>;
  runText(plan: DeeplPlan): Promise<{ text: string | undefined; result: DeeplRunResult }>;
  /** Takes the DeepL drafts of these rows into their targets (status mt, origin deepl). */
  acceptDrafts(rows: { file: string; unit: Unit }[]): number;
  /** Marks rows keep-as-is (skipped by autoprepare) or clears the mark. */
  keepMany(rows: { file: string; unit: Unit }[], keep: boolean): number;
  /**
   * Safe QA fixes (M7 item 7), applied as one step: each row gets the fixed target (status edited,
   * as any edit). One Undo puts the whole step back.
   */
  applyFixes(fixes: PlannedFix[]): number;
  /**
   * Every change to rows is one undoable step (M8 item 6): an edit, a paste, a fix, a draft taken,
   * a reset, a bulk action. `next` is computed by core; rows whose `next` is the same object stay as
   * they are. Returns how many rows changed.
   */
  changeRows(kind: ChangeKind, changes: readonly { file: string; unit: Unit; next: Unit }[]): number;
  /** Marks rows reviewed and accepts their warnings; errors stay (§9). */
  review(kind: ChangeKind, rows: readonly Unit[]): number;
  undoStack: UndoStep<RowBefore>[];
  /** Undoes the last step; returns how many rows went back. */
  undo(): number;
  /** The last fix or "same rows" step, while it is the last step (for the notice with Undo). */
  lastFix?: { count: number; kind: 'fix' | 'similar' | 'keep' | 'ai' } | undefined;
  similar?: SimilarOffer | undefined;
  /** Gives rows of the offer (default: those offered ticked) the same translation and status, as one undoable step. */
  applySimilar(units?: ReadonlySet<Unit>): number;
  dismissSimilar(): void;
  /** Changes glossary.tsv and checks the project again. Throws when the change is refused. */
  editGlossary(edit: GlossaryEdit): Promise<void>;
  /** Progress the project remembers in .cache/state.json (M8 item 12). */
  projectState: ProjectState;
  /** Marks a checklist step done or skipped by hand, or clears the mark. */
  markStep(step: StepId, mark: StepMark | undefined): Promise<void>;
  saveState(next: ProjectState): Promise<void>;
  /** Remembers an autoprepare run that had nothing to fill. */
  recordPrepared(): Promise<void>;
  /** When a row was last changed in this session (for the checklist's export step). */
  editedAt?: number | undefined;
  /** Saves and closes the project; back to the start screen. */
  close(): Promise<void>;

  open(path: string): Promise<void>;
  /**
   * New project (§8 setup): checks the form, creates the folder, copies in the files an adapter
   * reads, writes project.yaml and the other project files, then opens the project. Returns the
   * form's problems instead when there are any (nothing is created then).
   */
  createNew(input: NewProjectInput, progress: (p: NewProjectProgress) => void): Promise<CoreMessage[]>;
  /** New project from installed mods (M9 step 3); returns the problems, like createNew. */
  createFromMods(folder: string, options: ModProjectOptions): Promise<CoreMessage[]>;
  pickAndOpen(): Promise<void>;
  select(path: string): void;
  changed(path: string): void;
  flush(): Promise<void>;
  runExport(): Promise<void>;
  /** Mods in, mod out (M9): connect the project to its packs, and build the translation mod. */
  modBusy?: 'connect' | 'build' | 'install' | 'update' | 'carry' | undefined;
  connected?: ConnectReport | undefined;
  built?: (BuildSummary & { at: Date }) | undefined;
  modError?: CoreMessage | undefined;
  runConnect(packs: PacksConfig, references: readonly Reference[]): Promise<boolean>;
  runBuild(): Promise<void>;
  installedMod?: (InstallResult & { at: Date }) | undefined;
  /** Builds the mod and puts it into the game at `place` (`data:<game folder>/<name>.pack`). */
  runInstall(place: string): Promise<void>;
  /** Installed mods with their dates, once a project with packs is open. */
  installed?: InstalledMod[] | undefined;
  updateError?: CoreMessage | undefined;
  /** Takes the installed version of the original and the references into the project (§10). */
  runModUpdate(): Promise<void>;
  carried?: CarryReport | undefined;
  carryError?: CoreMessage | undefined;
  /** Takes the work done in another project folder of the same mod. */
  runCarry(folder: string): Promise<void>;

  /** Backups (§8), newest first; undefined until they are listed. */
  backups?: BackupInfo[] | undefined;
  backupBusy?: 'backup' | 'restore' | undefined;
  /** An automatic backup that failed: the user is told, or they would count on it. */
  backupError?: CoreMessage | undefined;
  autoBackup: boolean;
  setAutoBackup(on: boolean): void;
  loadBackups(): Promise<void>;
  /** A backup the user asked for (or a reset's): made even when automatic ones are off. */
  backupNow(reason: 'manual' | 'reset', name?: string): Promise<void>;
  /** Saves the project, then backs it up before an action that changes many rows or files. Throws when that fails, so the action does not start. */
  guard(reason: BackupReason, rows?: number): Promise<void>;
  compareBackup(info: BackupInfo): Promise<BackupDiff>;
  /** Puts the project back as it was, after a backup of how it is now. */
  restore(info: BackupInfo): Promise<void>;
  deleteBackup(info: BackupInfo): Promise<void>;
  dismissBackupError(): void;
}

const AUTOSAVE_MS = 600;
let tmCache: { project: Project; tm: Tm } | undefined;
const RECENT_KEY = 'tw.recentProject';
let timer: ReturnType<typeof setTimeout> | undefined;
let saving: Promise<void> = Promise.resolve();

/** Runs after every save asked for so far, and before any asked for later. */
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const done = saving.then(job);
  saving = done.then(() => undefined, () => undefined);
  return done;
}

/** A change of this many rows at once is backed up first. */
export const BULK_ROWS = 50;
const BACKUP_EVERY_MS = 30 * 60_000;
let backupTimer: ReturnType<typeof setInterval> | undefined;
/** When the last timed or opening backup looked at the project. */
let backedUpAt = 0;
/** The id of the open project's game texts: reading them all takes a second, and only an update changes them. */
let originals: { root: string; id: string } | undefined;

export function recentProject(): string | null {
  try {
    return localStorage.getItem(RECENT_KEY);
  } catch {
    return null;
  }
}

/** Errors as codes for the UI to translate (M3b); project.yaml problems are listed one by one. */
function messages(e: unknown): CoreMessage[] {
  if (e instanceof ProjectConfigError) return e.issues;
  return [messageOf(e)];
}

export const useStore = create<State>((set, get) => {
  /** One backup of the open project, in turn with the saves. Old automatic ones go after it. */
  function backUp(o: { reason: BackupReason; rows?: number; name?: string; files?: ReadonlyMap<string, Uint8Array> }): Promise<void> {
    const { root } = get();
    return inTurn(async () => {
      const { project, fs } = get();
      if (!project || !fs || root === undefined || get().root !== root) return;
      if (originals?.root !== root) originals = { root, id: await originalsId(fs, project.config) };
      const now = new Date();
      await createBackup(fs, project.config, { ...o, now, originals: originals.id });
      let backups = await listBackups(fs);
      // The one being restored must not go first.
      const stale = o.reason === 'restore' ? [] : staleBackups(backups, now);
      if (stale.length > 0) {
        await removeBackups(fs, stale);
        backups = await listBackups(fs);
      }
      if (get().root === root) set({ backups, backupError: undefined });
    });
  }

  const failed = (e: unknown) => {
    const { code, params } = messageOf(e);
    return new CoreError('backup.failed', { detail: String(params.detail ?? (e instanceof Error ? e.message : code)) }, String(e));
  };

  /** An automatic backup nobody waits for; a failure is shown, not thrown. */
  function backUpAside(o: Parameters<typeof backUp>[0]): void {
    if (!get().autoBackup) return;
    backUp(o).catch((e: unknown) => set({ backupError: messageOf(failed(e)) }));
  }

  function backUpOnTime(): void {
    const { editedAt, running, modBusy, backupBusy } = get();
    if ((editedAt ?? 0) <= backedUpAt || running || modBusy || backupBusy) return;
    backedUpAt = Date.now();
    void get().flush().then(() => backUpAside({ reason: 'timer' }));
  }

  return {
  autoBackup: true,
  phase: 'start',
  errors: [],
  dirty: new Set(),
  save: 'saved',
  version: 0,
  exporting: false,
  undoStack: [],
  projectState: EMPTY_STATE,

  qaOf(file, key) {
    return get().qa?.issues.get(qaKey(file, key)) ?? NO_ISSUES;
  },

  async createFromMods(folder, options) {
    const openPack = (place: string) => backend.openPack(place);
    try {
      const plan = await planModProject(options, openPack);
      if (plan.problems.length > 0) return plan.problems;
      const { fs } = await backend.createProject(folder);
      const { report } = await createModProject(fs, plan.options, options.packs, openPack);
      const installed = await allInstalled();
      await get().open(folder);
      if (get().phase !== 'ready') return [];
      set({ connected: report, installed });
      await get().saveState({ ...get().projectState, packs: takenDates(options.packs, installed) });
      return [];
    } catch (e) {
      return messages(e);
    }
  },

  async open(path) {
    // The shell has one open project: what is still being written belongs to the last one.
    await get().flush();
    clearInterval(backupTimer);
    tmCache = undefined;
    originals = undefined;
    set({ phase: 'loading', errors: [], project: undefined, selected: undefined, exported: undefined, prepared: undefined, connected: undefined, built: undefined, modError: undefined, updateError: undefined, installed: undefined, backups: undefined, backupError: undefined });
    try {
      const { root, fs } = await backend.open(path);
      const t0 = performance.now();
      const project = await withDrafts(fs, await loadProject(fs));
      const loadMs = Math.round(performance.now() - t0);
      try {
        localStorage.setItem(RECENT_KEY, path);
      } catch {
        /* storage unavailable: nothing to remember */
      }
      const projectState = await loadState(fs, root);
      set({ phase: 'ready', root, fs, project, projectState, qa: computeQa(project), loadMs, undoStack: [], lastFix: undefined, selected: project.files[0]?.path, dirty: new Set(), save: 'saved' });
      set({ autoBackup: loadPref(root, 'backups.auto', true, isBool) });
      backedUpAt = Date.now();
      backUpAside({ reason: 'open' });
      backupTimer = setInterval(backUpOnTime, BACKUP_EVERY_MS);
      // In the background: the project is usable before Steam's files are read.
      if (project.config.packs) void allInstalled().then((installed) => get().fs === fs && set({ installed }));
    } catch (e) {
      set({ phase: 'error', errors: messages(e) });
    }
  },

  async createNew(input, progress) {
    const { options } = input;
    // Everything that can be checked is checked before the folder is made.
    let source;
    try {
      source = await backend.openNewSource(input.sourceDir);
    } catch (e) {
      return [{ code: 'newProject.sourceFolder', params: { path: input.sourceDir, detail: messageOf(e).params.detail ?? '' } }];
    }
    const folders = detectFolders(await source.fs.list(''));
    const full: NewProjectOptions = { ...options, folders };
    const problems = validateNewProject(full);
    if (input.versionDir && !options.base?.madeFrom) problems.push({ code: 'newProject.versionId', params: {} });
    if (problems.length > 0) return problems;
    let created;
    try {
      created = await backend.createProject(input.folder);
    } catch (e) {
      return messages(e);
    }
    const { fs } = created;
    const copy = async (dir: string, from: Awaited<ReturnType<typeof backend.openNewSource>>, step: string) => {
      await copyTranslatable(from.fs, fs, dir, (done, total) => progress({ step, done, total }));
    };
    try {
      await copy(`sources/${options.source}`, source, 'source');
      for (const r of input.refs) await copy(`refs/${r.id}`, await backend.openNewSource(r.dir), 'reference');
      if (input.baseDir && options.base) await copy(`bases/${options.base.name}`, await backend.openNewSource(input.baseDir), 'base');
      if (input.versionDir && options.base?.madeFrom) {
        await copy(`versions/${options.base.madeFrom}/sources/${options.source}`, await backend.openNewSource(input.versionDir), 'version');
      }
      const enc = new TextEncoder();
      for (const [path, text] of Object.entries(NEW_PROJECT_FILES)) await fs.write(path, enc.encode(text));
      await fs.write('project.yaml', enc.encode(newProjectYaml(full)));
    } catch (e) {
      return messages(e);
    }
    await get().open(input.folder);
    return [];
  },

  async pickAndOpen() {
    const path = await backend.pick();
    if (path) await get().open(path);
  },

  select(path) {
    void get().flush();
    set({ selected: path });
  },

  changed(path) {
    const dirty = new Set(get().dirty).add(path);
    const qa = get().qa;
    set({ dirty, save: 'pending', version: get().version + 1, qa: qa ? recheckFile(qa, path) : qa, editedAt: Date.now() });
    clearTimeout(timer);
    timer = setTimeout(() => void get().flush(), AUTOSAVE_MS);
  },

  /** Writes the work file of every file edited since the last save. */
  async flush() {
    clearTimeout(timer);
    const run = async () => {
      const { project, fs, dirty } = get();
      if (!project || !fs || dirty.size === 0) return;
      const paths = [...dirty];
      set({ dirty: new Set(), save: 'saving' });
      try {
        for (const p of paths) {
          const file = project.files.find((f) => f.path === p);
          if (file) await saveWorkFile(fs, project.config, file);
        }
        set({ save: get().dirty.size > 0 ? 'pending' : 'saved', saveError: undefined });
      } catch (e) {
        set({ dirty: new Set([...get().dirty, ...paths]), save: 'error', saveError: messages(e)[0] });
      }
    };
    saving = saving.then(run, run);
    await saving;
  },

  async runImport(base, reviewed) {
    const { project, fs } = get();
    if (!project || !fs) return;
    set({ running: 'import', runError: undefined });
    try {
      await get().guard('import');
      const r = await firstImport(fs, project, base, { status: reviewed ? 'reviewed' : 'inherited' });
      await withDrafts(fs, r.project);
      set({ project: r.project, qa: computeQa(r.project), lastRun: { kind: 'import', report: r.report }, version: get().version + 1, undoStack: [], lastFix: undefined });
    } catch (e) {
      set({ runError: messages(e)[0] });
    } finally {
      set({ running: undefined });
    }
  },

  async runUpdate() {
    const { project, fs } = get();
    if (!project || !fs) return;
    set({ runError: undefined });
    try {
      const picked = await backend.pickNewSource();
      if (!picked) return;
      set({ running: 'update' });
      await get().guard('update');
      const next = await backend.openNewSource(picked);
      const r = await updateSource(fs, project, next.fs);
      originals = undefined;
      await withDrafts(fs, r.project);
      set({ project: r.project, qa: computeQa(r.project), lastRun: { kind: 'update', report: r.report, from: next.root }, version: get().version + 1, undoStack: [], lastFix: undefined });
    } catch (e) {
      set({ runError: messages(e)[0] });
    } finally {
      set({ running: undefined });
    }
  },

  dismissRun() {
    set({ lastRun: undefined, runError: undefined });
  },

  acceptMany(rows, mode = 'review') {
    if (mode !== 'unchanged-rename') return get().review('accept', rows.map((r) => r.unit));
    const changes = rows.filter(({ unit }) => isUnchangedRename(unit)).map(({ file, unit }) => ({ file, unit, next: acceptUnchangedRename(unit) }));
    return get().changeRows('accept', changes);
  },

  review(kind, rows) {
    const ctx = get().qa?.ctx;
    return get().changeRows(kind, rows.map((unit) => ({ file: unit.file, unit, next: ctx ? reviewRow(unit, ctx) : acceptRow(unit) })));
  },

  changeRows(kind, changes) {
    const many = changes.filter((c) => c.next !== c.unit);
    if (get().autoBackup && (many.length >= BULK_ROWS || (kind === 'fix' && many.length > 1))) {
      // The change is made at once and saved later, so the files it touches are taken as they are now.
      const { project, dirty } = get();
      const paths = new Set([...dirty, ...many.map((c) => c.file)]);
      try {
        const files = new Map((project?.files ?? []).filter((f) => paths.has(f.path)).map((f) => [workFilePath(project!.config, f.path), writeWorkFile(toWorkRows(f))]));
        backUpAside({ reason: kind === 'fix' ? 'fix' : 'bulk', rows: many.length, files });
      } catch (e) {
        set({ backupError: messageOf(failed(e)) });
      }
    }
    const touched = new Set<string>();
    const rows: RowBefore[] = [];
    for (const { file, unit, next } of changes) {
      if (next === unit) continue;
      rows.push({ file, unit, before: { ...unit, flags: [...unit.flags] } });
      Object.assign(unit, next);
      touched.add(file);
    }
    if (rows.length === 0) return 0;
    // A translation taken out by one click says so, with Undo beside it.
    const removed = kind === 'keep' ? rows.filter((r) => r.unit.target === '' && r.before.target.trim() !== '' && r.before.target.trim() !== r.unit.source.trim()).length : 0;
    set({
      undoStack: pushStep(get().undoStack, { label: kind, rows }),
      lastFix: kind === 'fix' || kind === 'similar' || kind === 'ai' ? { count: rows.length, kind } : removed > 0 ? { count: removed, kind: 'keep' } : undefined,
      similar: offerSimilar(get(), kind, rows),
    });
    for (const f of touched) get().changed(f);
    return rows.length;
  },

  applySimilar(units) {
    const { similar, project } = get();
    if (!similar || similar.project !== project) return 0;
    const rows = openOffer(similar).filter((r) => (units ? units.has(r.unit) : r.chosen));
    if (rows.length === 0) return 0;
    set({ similar: undefined });
    return get().changeRows('similar', rows.map((r) => ({ file: r.unit.file, unit: r.unit, next: r.next })));
  },

  dismissSimilar: () => set({ similar: undefined }),

  async editGlossary(edit) {
    const { project, fs, qa } = get();
    if (!project || !fs) throw new CoreError('ui.noProject', {}, 'no project is open');
    let text = '';
    if ((await fs.list('')).includes(GLOSSARY_FILE)) text = new TextDecoder().decode(await fs.read(GLOSSARY_FILE));
    // The lines on screen must be the lines in the file, or a change could land on another term.
    const current = parseGlossary(text);
    if (JSON.stringify(current) !== JSON.stringify(project.glossary)) {
      project.glossary = current;
      set({ version: get().version + 1, qa: qa ? computeQa(project) : qa });
      if ('remove' in edit || edit.line !== undefined) throw new CoreError('ui.glossaryChanged', {}, 'glossary.tsv was changed outside the app');
    }
    const next = editGlossary(text, edit);
    await fs.write(GLOSSARY_FILE, new TextEncoder().encode(next));
    project.glossary = parseGlossary(next);
    set({ version: get().version + 1, qa: qa ? computeQa(project) : qa });
  },

  undo() {
    const { step, rest } = popStep(get().undoStack);
    if (!step) return 0;
    const touched = new Set<string>();
    for (const r of [...step.rows].reverse()) {
      Object.assign(r.unit, r.before);
      touched.add(r.file);
    }
    set({ undoStack: rest, lastFix: undefined, similar: undefined });
    for (const p of touched) get().changed(p);
    return step.rows.length;
  },

  async reload() {
    const { fs } = get();
    if (!fs) return;
    await get().flush();
    const project = await withDrafts(fs, await loadProject(fs));
    tmCache = undefined;
    set({ project, qa: computeQa(project), version: get().version + 1, prepared: undefined, undoStack: [], lastFix: undefined });
  },

  getTm() {
    const { project } = get();
    if (!project) throw new CoreError('ui.noProject', {}, 'no project is open');
    if (!tmCache || tmCache.project !== project) tmCache = { project, tm: buildTm(project) };
    return tmCache.tm;
  },

  planPrepare() {
    const { project } = get();
    if (!project) return;
    tmCache = undefined; // edits since the last build feed the TM too
    set({ prepared: planAutoprepare(project, { tm: get().getTm() }) });
  },

  async applyPrepare() {
    const { project, fs, prepared } = get();
    if (!project || !fs || !prepared) return undefined;
    await get().guard('prepare');
    const r = await applyAutoprepare(fs, project, prepared);
    tmCache = undefined;
    set({ version: get().version + 1, qa: computeQa(project) });
    // Recorded on every run, also when there was nothing to fill (M8 item 12).
    await get().saveState({ ...get().projectState, preparedAt: Date.now() });
    return r;
  },

  async planDeepl(options) {
    const { project, fs } = get();
    if (!project || !fs) throw new CoreError('ui.noProject', {}, 'no project is open');
    tmCache = undefined; // rows filled since the last build must not be sent
    return planDeepl(fs, project, backend.deepl, options, { tm: get().getTm() });
  },

  async runDeepl(plan) {
    const { project, fs } = get();
    if (!project || !fs) throw new CoreError('ui.noProject', {}, 'no project is open');
    await get().flush();
    const r = await runDeepl(fs, project, plan, backend.deepl);
    set({ version: get().version + 1 });
    return r;
  },

  async planText(text, lang) {
    const { project, fs } = get();
    if (!project || !fs) throw new CoreError('ui.noProject', {}, 'no project is open');
    return planText(fs, project, backend.deepl, text, lang);
  },

  async runText(plan) {
    const { project, fs } = get();
    if (!project || !fs) throw new CoreError('ui.noProject', {}, 'no project is open');
    return runText(fs, project, plan, backend.deepl);
  },

  acceptDrafts(rows) {
    return get().changeRows('draft', rows.map(({ file, unit }) => ({ file, unit, next: acceptDraft(unit) })));
  },

  keepMany(rows, keep) {
    return get().changeRows('keep', rows.map(({ file, unit }) => ({ file, unit, next: setKeepAsIs(unit, keep) })));
  },

  applyFixes(fixes) {
    // A row edited since the preview is left alone.
    return get().changeRows('fix', fixes.filter((f) => f.unit.target === f.before).map((f) => ({ file: f.file, unit: f.unit, next: editTarget(f.unit, f.after) })));
  },

  async markStep(step, mark) {
    const marks = { ...get().projectState.marks };
    if (mark) marks[step] = mark;
    else delete marks[step];
    await get().saveState({ ...get().projectState, marks });
  },

  async recordPrepared() {
    await get().saveState({ ...get().projectState, preparedAt: Date.now() });
  },

  async saveState(next) {
    set({ projectState: next });
    const fs = get().fs;
    if (fs) await fs.write(STATE_PATH, new TextEncoder().encode(serializeState(next)));
  },

  async close() {
    clearInterval(backupTimer);
    await get().flush();
    set({
      phase: 'start', project: undefined, qa: undefined, fs: undefined, root: undefined, selected: undefined, dirty: new Set(), save: 'saved',
      exported: undefined, exportError: undefined, lastRun: undefined, lastFix: undefined, undoStack: [], runError: undefined, errors: [], prepared: undefined,
      connected: undefined, built: undefined, installedMod: undefined, modError: undefined, updateError: undefined, installed: undefined, backups: undefined, backupError: undefined,
    });
  },

  async runExport() {
    const { project, fs } = get();
    if (!project || !fs) return;
    set({ exporting: true, exportError: undefined });
    try {
      await get().flush();
      const summary = await exportProject(fs, project);
      set({ exported: { ...summary, at: new Date() } });
      await get().saveState({ ...get().projectState, exportedAt: Date.now() });
    } catch (e) {
      set({ exportError: messages(e)[0] });
    } finally {
      set({ exporting: false });
    }
  },

  async runConnect(packs, references) {
    const { project, fs } = get();
    if (!project || !fs || get().modBusy) return false;
    set({ modBusy: 'connect', modError: undefined, connected: undefined, built: undefined });
    try {
      await get().guard('connect');
      const places: PacksConfig = { source: packs.source.map(packPlace), references: packs.references };
      if (packs.target !== undefined) places.target = packPlace(packs.target);
      const r = await connectPacks(fs, project, places, (place) => backend.openPack(place), references);
      originals = undefined;
      await withDrafts(fs, r.project);
      set({ project: r.project, qa: computeQa(r.project), connected: r.report, version: get().version + 1, undoStack: [], lastFix: undefined });
      // A project whose files differ from the installed mod does not have that version yet.
      const installed = await allInstalled();
      const dates = takenDates(places, installed);
      if (r.report.changed.length + r.report.extra.length > 0) for (const p of places.source) if (p in dates) dates[p] = 0;
      set({ installed });
      await get().saveState({ ...get().projectState, packs: dates });
      return true;
    } catch (e) {
      set({ modError: messages(e)[0] });
      return false;
    } finally {
      set({ modBusy: undefined });
    }
  },

  async runBuild() {
    const { project, fs } = get();
    if (!project || !fs || get().modBusy) return;
    set({ modBusy: 'build', modError: undefined, installedMod: undefined });
    try {
      await get().flush();
      const summary = await buildMod(fs, project, Math.floor(Date.now() / 1000));
      set({ built: { ...summary, at: new Date() } });
      await get().saveState({ ...get().projectState, exportedAt: Date.now() });
    } catch (e) {
      set({ modError: messages(e)[0], built: undefined });
    } finally {
      set({ modBusy: undefined });
    }
  },

  async runInstall(place) {
    const { project, fs } = get();
    if (!project || !fs || get().modBusy) return;
    set({ installedMod: undefined });
    await get().runBuild();
    const built = get().built;
    if (!built || get().modError) return;
    set({ modBusy: 'install' });
    try {
      const r = await backend.installMod(built.path, place, get().projectState.installed);
      set({ installedMod: { ...r, at: new Date() } });
      await get().saveState({ ...get().projectState, installed: { place, size: r.size, modified: r.modified } });
    } catch (e) {
      set({ modError: messages(e)[0] });
    } finally {
      set({ modBusy: undefined });
    }
  },

  async runModUpdate() {
    const { project, fs } = get();
    const packs = project?.config.packs;
    if (!project || !fs || !packs || get().modBusy || get().running) return;
    set({ modBusy: 'update', updateError: undefined });
    try {
      await get().guard('update');
      const r = await updateFromPacks(fs, project, (place) => backend.openPack(place));
      originals = undefined;
      await withDrafts(fs, r.project);
      const installed = await allInstalled();
      const states = packStates(packs, get().projectState.packs ?? {}, installed);
      const newer = states.filter((s) => s.newer);
      const from = (newer.length > 0 ? newer : states).map((s) => s.title).join(', ');
      const referenceOnly = modAdvice(states) === 'reference';
      set({ project: r.project, qa: computeQa(r.project), lastRun: { kind: 'update', report: r.report, from, referenceOnly }, installed, version: get().version + 1, undoStack: [], lastFix: undefined, connected: undefined, built: undefined });
      await get().saveState({ ...get().projectState, packs: takenDates(packs, installed) });
    } catch (e) {
      set({ updateError: messages(e)[0] });
    } finally {
      set({ modBusy: undefined });
    }
  },

  async runCarry(folder) {
    const { project, fs } = get();
    if (!project || !fs || get().modBusy || get().running) return;
    set({ modBusy: 'carry', carryError: undefined, carried: undefined });
    try {
      await get().guard('carry');
      const { fs: from } = await backend.openNewSource(folder);
      const r = await carryWork(fs, project, from);
      await withDrafts(fs, r.project);
      set({ project: r.project, qa: computeQa(r.project), carried: r.report, version: get().version + 1, undoStack: [], lastFix: undefined, built: undefined });
    } catch (e) {
      set({ carryError: messages(e)[0] });
    } finally {
      set({ modBusy: undefined });
    }
  },

  setAutoBackup(autoBackup) {
    savePref(get().root ?? '', 'backups.auto', autoBackup);
    set({ autoBackup, ...(!autoBackup && { backupError: undefined }) });
  },

  async loadBackups() {
    const { fs, root } = get();
    if (!fs) return;
    const backups = await listBackups(fs);
    if (get().root === root) set({ backups });
  },

  async backupNow(reason, name = '') {
    set({ backupBusy: 'backup' });
    try {
      await get().flush();
      await backUp({ reason, name });
    } catch (e) {
      throw failed(e);
    } finally {
      set({ backupBusy: undefined });
    }
  },

  async guard(reason, rows = 0) {
    await get().flush();
    if (!get().autoBackup) return;
    try {
      await backUp({ reason, rows });
    } catch (e) {
      const f = failed(e);
      throw new CoreError('backup.guard', { detail: f.params.detail ?? '' }, f.message);
    }
  },

  async compareBackup(info) {
    const { project, fs, root } = get();
    if (!project || !fs || root === undefined) throw new CoreError('ui.noProject', {}, 'no project is open');
    await get().flush();
    if (originals?.root !== root) originals = { root, id: await originalsId(fs, project.config) };
    return compareBackup(fs, project.config, info, originals.id);
  },

  async restore(info) {
    const { fs, project, root } = get();
    if (!fs || !project || root === undefined || get().modBusy || get().running) return;
    set({ backupBusy: 'restore' });
    try {
      await get().flush();
      await backUp({ reason: 'restore' }).catch((e: unknown) => {
        throw failed(e);
      });
      const r = await inTurn(async () => {
        const id = originals?.id ?? (await originalsId(fs, project.config));
        originals = undefined;
        return restoreBackup(fs, info, id);
      });
      if (r.state) {
        // The project has the older version of the mod again, so the update is offered again.
        const { packs } = parseState(new TextDecoder().decode(r.state));
        await get().saveState({ ...get().projectState, packs });
      }
      await get().reload();
      const files = get().project?.files ?? [];
      const selected = files.some((f) => f.path === get().selected) ? get().selected : files[0]?.path;
      set({ selected, similar: undefined, lastRun: undefined, connected: undefined, built: undefined, editedAt: Date.now() });
    } finally {
      set({ backupBusy: undefined });
    }
  },

  async deleteBackup(info) {
    const { fs } = get();
    if (!fs) return;
    await inTurn(() => removeBackups(fs, [info]));
    await get().loadBackups();
  },

  dismissBackupError: () => set({ backupError: undefined }),
};
});
