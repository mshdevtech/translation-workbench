// Backups of the whole project (§8): a zip per backup in backups/, which any program opens.
//
// A backup holds what a person can lose: the work files, project.yaml, the glossary and the style
// file. The game texts it belongs to (originals, references, bases, older versions) change only when
// the mod is updated, so they are kept once per version, in an archive of their own that backups
// share. A backup from before an update can then be restored whole: work never lands on other originals.
import { type ProjectConfig, refDir, sourceDir, workDir } from './config.ts';
import { joinPath, type ProjectFs, type ReadFs } from './fs.ts';
import { GLOSSARY_FILE } from './glossary.ts';
import { CoreError } from './messages.ts';
import { STYLE_FILE } from './style.ts';
import { readWorkFile, type WorkRow } from './workfile.ts';
import { readZip, writeZip, type ZipEntry } from './zip.ts';

export const BACKUP_FOLDER = 'backups';
/** The work files of the language, and `_obsolete/` beside them: rows an update took out. */
const WORK_FOLDER = 'work';
const CONFIG_FILE = 'project.yaml';
const STATE_FILE = '.cache/state.json';
const MANIFEST = 'backup.json';

/** Why a backup was made. The app never removes one the user asked for: `manual`, or `reset` (all work was deleted then). */
export const BACKUP_REASONS = ['manual', 'open', 'timer', 'bulk', 'fix', 'replace', 'prepare', 'import', 'update', 'connect', 'carry', 'reset', 'restore'] as const;
export type BackupReason = (typeof BACKUP_REASONS)[number];

export interface BackupInfo {
  /** The file name without its extension: the local date and time, so names sort by age. */
  id: string;
  /** Milliseconds since the epoch. */
  at: number;
  reason: BackupReason;
  /** The user's name for it. */
  name: string;
  /** Rows the action was about to change, when known. */
  rows: number;
  /** Tells whether anything changed since: two backups of the same work have the same one. */
  digest: string;
  /** The game texts this work belongs to: the archive `originals-<this>.zip`. */
  originals: string;
  size: number;
}

export interface BackupOptions {
  reason: BackupReason;
  now: Date;
  name?: string;
  rows?: number;
  /** Files as they must be saved, for changes that are not on the disk yet. */
  files?: ReadonlyMap<string, Uint8Array>;
  /** The id of the current game texts, when known (from an earlier `originalsId`). */
  originals?: string;
}

const zipPath = (id: string) => `${BACKUP_FOLDER}/${id}.zip`;
const infoPath = (id: string) => `${BACKUP_FOLDER}/${id}.json`;
const originalsPath = (id: string) => `${BACKUP_FOLDER}/originals-${id}.zip`;
const BACKUP_ID = /^\d{4}-\d{2}-\d{2}-\d{6}(-\d+)?$/;

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const sha = async (bytes: Uint8Array) => hex(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>));

/** One id for a set of files: their paths and contents. */
async function digestOf(entries: readonly ZipEntry[]): Promise<string> {
  const lines = await Promise.all(entries.map(async (e) => `${e.path}\t${await sha(e.bytes)}`));
  return (await sha(new TextEncoder().encode(lines.sort().join('\n')))).slice(0, 16);
}

async function readAll(fs: ReadFs, paths: readonly string[]): Promise<ZipEntry[]> {
  const out: ZipEntry[] = [];
  for (let i = 0; i < paths.length; i += 16) out.push(...(await Promise.all(paths.slice(i, i + 16).map(async (path) => ({ path, bytes: await fs.read(path) })))));
  return out;
}

async function filesIn(fs: ReadFs, dirs: readonly string[]): Promise<string[]> {
  const out = new Set<string>();
  for (const dir of dirs) for (const rel of await fs.list(dir)) out.add(joinPath(dir, rel));
  return [...out].sort();
}

function originalDirs(c: ProjectConfig): string[] {
  const versions = c.versions.flatMap((v) => [...Object.values(v.sources), ...Object.values(v.refs)]);
  return [...new Set([sourceDir(c), ...c.languages.reference.map((r) => refDir(r.id)), ...c.bases.map((b) => b.folder), ...versions])];
}

/** The id of the project's game texts. Reads all of them, so it is worth remembering until they change. */
export async function originalsId(fs: ReadFs, config: ProjectConfig): Promise<string> {
  return digestOf(await readAll(fs, await filesIn(fs, originalDirs(config))));
}

const present = async (fs: ReadFs, paths: readonly string[]) => {
  const root = new Set(await fs.list(''));
  return paths.filter((p) => root.has(p));
};

function idFor(d: Date, taken: ReadonlySet<string>): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const id = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  let out = id;
  for (let n = 2; taken.has(out); n++) out = `${id}-${n}`;
  return out;
}

/**
 * Makes a backup. An automatic one is skipped when the newest backup already holds the same work;
 * undefined then.
 */
export async function createBackup(fs: ProjectFs, config: ProjectConfig, o: BackupOptions): Promise<BackupInfo | undefined> {
  const paths = new Set(await filesIn(fs, [WORK_FOLDER]));
  for (const p of o.files?.keys() ?? []) paths.add(p);
  for (const p of await present(fs, [CONFIG_FILE, GLOSSARY_FILE, STYLE_FILE])) paths.add(p);
  const onDisk = await readAll(fs, [...paths].filter((p) => !o.files?.has(p)));
  const entries = [...onDisk, ...[...(o.files ?? [])].map(([path, bytes]) => ({ path, bytes }))].sort((a, b) => (a.path < b.path ? -1 : 1));
  const digest = await digestOf(entries);
  const originals = o.originals ?? (await originalsId(fs, config));
  const have = await fs.list(BACKUP_FOLDER);
  if (o.reason !== 'manual') {
    const last = (await listBackups(fs))[0];
    if (last?.digest === digest && last.originals === originals) return undefined;
  }
  if (!have.includes(`originals-${originals}.zip`)) {
    const dirs = originalDirs(config);
    const texts = await readAll(fs, await filesIn(fs, dirs));
    await fs.write(originalsPath(originals), await writeZip([manifest({ dirs }), ...texts], o.now));
  }
  const id = idFor(o.now, new Set(have.map((f) => f.replace(/\.\w+$/, ''))));
  const info: BackupInfo = { id, at: o.now.getTime(), reason: o.reason, name: o.name?.trim() ?? '', rows: o.rows ?? 0, digest, originals, size: 0 };
  const state = await readAll(fs, await present(fs, [STATE_FILE]));
  const zip = await writeZip([manifest(info), ...entries, ...state], o.now);
  info.size = zip.length;
  await fs.write(zipPath(id), zip);
  await fs.write(infoPath(id), manifest(info).bytes);
  return info;
}

const manifest = (v: object): ZipEntry => ({ path: MANIFEST, bytes: new TextEncoder().encode(`${JSON.stringify(v, null, 2)}\n`) });

function parseInfo(bytes: Uint8Array, id: string): BackupInfo | undefined {
  try {
    const v = JSON.parse(new TextDecoder().decode(bytes)) as Partial<BackupInfo>;
    if (typeof v.at !== 'number' || typeof v.digest !== 'string' || typeof v.originals !== 'string') return undefined;
    const reason = BACKUP_REASONS.find((r) => r === v.reason) ?? 'manual';
    const num = (x: unknown) => (typeof x === 'number' ? x : 0);
    return { id, at: v.at, reason, name: typeof v.name === 'string' ? v.name : '', rows: num(v.rows), digest: v.digest, originals: v.originals, size: num(v.size) };
  } catch {
    return undefined;
  }
}

/** The backups of the project, newest first. A damaged one is left out. */
export async function listBackups(fs: ReadFs): Promise<BackupInfo[]> {
  const files = new Set(await fs.list(BACKUP_FOLDER));
  const ids = [...files].filter((f) => f.endsWith('.zip')).map((f) => f.slice(0, -4)).filter((id) => BACKUP_ID.test(id));
  const found = await Promise.all(
    ids.map(async (id) => {
      const beside = files.has(`${id}.json`) ? parseInfo(await fs.read(infoPath(id)), id) : undefined;
      if (beside) return beside;
      // The note beside the archive is lost: the archive has its own.
      try {
        const zip = await fs.read(zipPath(id));
        const own = (await readZip(zip, (p) => p === MANIFEST))[0];
        const info = own && parseInfo(own.bytes, id);
        return info && { ...info, size: zip.length };
      } catch {
        return undefined;
      }
    }),
  );
  return found.filter((b) => b !== undefined).sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1));
}

export interface BackupDiff {
  /** Rows whose translation differs from the backup. */
  texts: number;
  /** Rows where only the status, a note or a mark differs. */
  marks: number;
  files: number;
  glossary: boolean;
  /** The game texts differ: the mod was updated since. */
  originals: boolean;
  examples: { file: string; key: string; now: string; then: string }[];
}

const same = (a: Uint8Array | undefined, b: Uint8Array | undefined) => a !== undefined && b !== undefined && a.length === b.length && a.every((x, i) => x === b[i]);
const EXAMPLES = 5;

/** What restoring the backup would change. `originals`: the id of the current game texts. */
export async function compareBackup(fs: ReadFs, config: ProjectConfig, info: BackupInfo, originals: string): Promise<BackupDiff> {
  const dir = `${workDir(config)}/`;
  const then = new Map((await readZip(await fs.read(zipPath(info.id)))).map((e) => [e.path, e.bytes]));
  const now = new Map((await readAll(fs, [...(await filesIn(fs, [workDir(config)])), ...(await present(fs, [GLOSSARY_FILE]))])).map((e) => [e.path, e.bytes]));
  const diff: BackupDiff = { texts: 0, marks: 0, files: 0, glossary: !same(now.get(GLOSSARY_FILE), then.get(GLOSSARY_FILE)) && (now.has(GLOSSARY_FILE) || then.has(GLOSSARY_FILE)), originals: info.originals !== originals, examples: [] };
  for (const path of new Set([...now.keys(), ...then.keys()])) {
    if (!path.startsWith(dir) || same(now.get(path), then.get(path))) continue;
    const rows = (b: Uint8Array | undefined) => new Map<string, WorkRow>(b ? readWorkFile(b).map((r) => [r.key, r]) : []);
    const a = rows(now.get(path));
    const b = rows(then.get(path));
    const before = diff.texts + diff.marks;
    for (const key of new Set([...a.keys(), ...b.keys()])) {
      const [x, y] = [a.get(key), b.get(key)];
      const [xt, yt] = [x?.target ?? '', y?.target ?? ''];
      if (xt !== yt) {
        diff.texts++;
        if (diff.examples.length < EXAMPLES) diff.examples.push({ file: path.slice(dir.length), key, now: xt, then: yt });
      } else if ((x?.status ?? 'untranslated') !== (y?.status ?? 'untranslated') || (x?.note ?? '') !== (y?.note ?? '') || (x?.flags ?? []).join(' ') !== (y?.flags ?? []).join(' ')) diff.marks++;
    }
    if (diff.texts + diff.marks > before) diff.files++;
  }
  return diff;
}

const inside = (path: string, dirs: readonly string[]) => dirs.some((d) => path.startsWith(`${d}/`)) && !path.split('/').includes('..');

/**
 * Puts the project back as it was in the backup. Both archives are read and checked in full before
 * the first file is written. `state` is the project state the backup has, when the game texts were
 * put back too: which version of the mod the project has is then the older one again.
 */
export async function restoreBackup(fs: ProjectFs, info: BackupInfo, originals: string): Promise<{ written: number; removed: number; state?: Uint8Array }> {
  const entries = await readZip(await fs.read(zipPath(info.id)));
  if (!entries.some((e) => e.path === MANIFEST)) throw new CoreError('backup.damaged', { detail: MANIFEST }, 'no manifest');
  const dirs = [WORK_FOLDER];
  const single = [GLOSSARY_FILE, STYLE_FILE, CONFIG_FILE];
  const put = entries.filter((e) => single.includes(e.path) || inside(e.path, dirs));
  const older = info.originals !== originals;
  if (older) {
    if (!(await fs.list(BACKUP_FOLDER)).includes(`originals-${info.originals}.zip`)) throw new CoreError('backup.noOriginals', {}, `originals-${info.originals}.zip is missing`);
    const texts = await readZip(await fs.read(originalsPath(info.originals)));
    const listed = texts.find((e) => e.path === MANIFEST);
    const from = listed && (JSON.parse(new TextDecoder().decode(listed.bytes)) as { dirs?: unknown }).dirs;
    if (!Array.isArray(from) || !from.every((d): d is string => typeof d === 'string' && d !== '' && !d.startsWith('.'))) throw new CoreError('backup.damaged', { detail: MANIFEST }, 'no folders');
    dirs.push(...from);
    put.push(...texts.filter((e) => inside(e.path, from)));
  }
  const have = new Set([...(await filesIn(fs, dirs)), ...(await present(fs, single))]);
  let written = 0;
  for (const e of put) {
    if (have.has(e.path) && same(await fs.read(e.path), e.bytes)) continue;
    await fs.write(e.path, e.bytes);
    written++;
  }
  const keep = new Set([...put.map((e) => e.path), CONFIG_FILE]);
  const extra = [...have].filter((p) => !keep.has(p));
  for (const p of extra) await fs.remove(p);
  const state = older ? entries.find((e) => e.path === STATE_FILE)?.bytes : undefined;
  return { written, removed: extra.length, ...(state && { state }) };
}

export const KEEP_LAST = 20;
export const KEEP_DAYS = 30;

/** Automatic backups that can go: all but the newest 20 and the last one of each day for 30 days. */
export function staleBackups(backups: readonly BackupInfo[], now: Date): BackupInfo[] {
  const days = new Set<string>();
  const since = now.getTime() - KEEP_DAYS * 86_400_000;
  return backups
    .filter((b) => b.reason !== 'manual' && b.reason !== 'reset')
    .sort((a, b) => b.at - a.at)
    .filter((b, i) => {
      const day = b.id.slice(0, 10);
      const lastOfDay = !days.has(day);
      days.add(day);
      return i >= KEEP_LAST && !(lastOfDay && b.at >= since);
    });
}

/** Removes backups, then the game texts that no backup needs any more. */
export async function removeBackups(fs: ProjectFs, remove: readonly BackupInfo[]): Promise<void> {
  for (const b of remove) {
    await fs.remove(zipPath(b.id));
    await fs.remove(infoPath(b.id));
  }
  const files = await fs.list(BACKUP_FOLDER);
  const left = await listBackups(fs);
  // A backup that cannot be read may still need its texts.
  if (left.length < files.filter((f) => f.endsWith('.zip') && BACKUP_ID.test(f.slice(0, -4))).length) return;
  const needed = new Set(left.map((b) => originalsPath(b.originals)));
  for (const f of files) if (/^originals-[0-9a-f]+\.zip$/.test(f) && !needed.has(`${BACKUP_FOLDER}/${f}`)) await fs.remove(`${BACKUP_FOLDER}/${f}`);
}
