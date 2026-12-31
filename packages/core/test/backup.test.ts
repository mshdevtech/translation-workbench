// Backups (§8): whole projects saved and put back, byte for byte.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  type BackupInfo,
  type BackupOptions,
  compareBackup,
  createBackup,
  editTarget,
  listBackups,
  loadProject,
  originalsId,
  type Project,
  removeBackups,
  restoreBackup,
  saveWorkFile,
  staleBackups,
} from '../src/index.ts';
import { crc32, readZip, writeZip } from '../src/zip.ts';
import { MemFs } from './fs-helpers.ts';

const YAML = 'game: test\nlanguages:\n  source: en\n  reference: [{ id: ru, lang: ru }]\n  target: uk\nfolders:\n  - { path: text, adapter: tw-loc-tsv }\n';
const loc = (name: string, rows: Record<string, string>) =>
  ['key\ttext\ttooltip', `#Loc;1;text/${name}.loc\t\t`, ...Object.entries(rows).map(([k, v]) => `${k}\t${v}\ttrue`), ''].join('\n');

async function setup() {
  const mem = new MemFs({
    'project.yaml': YAML,
    'glossary.tsv': 'source\ttarget\tnote\nSword\tМеч\t\n',
    'sources/en/text/a.loc.tsv': loc('a', { a_1: 'Sword', a_2: 'Shield' }),
    'sources/en/text/b.loc.tsv': loc('b', { b_1: 'Bow' }),
    'work/_obsolete/uk/old.work.tsv': 'kept as it is',
    'refs/ru/text/a.loc.tsv': loc('a', { a_1: 'Меч', a_2: 'Щит' }),
    '.cache/state.json': '{"packs":{"x":1}}\n',
  });
  const project = await loadProject(mem);
  await translate(mem, project, 'a_1', 'Меч');
  await translate(mem, project, 'b_1', 'Лук');
  return { mem, project };
}

async function translate(mem: MemFs, project: Project, key: string, text: string) {
  const file = project.files.find((f) => f.units.some((u) => u.key === key))!;
  const unit = file.units.find((u) => u.key === key)!;
  Object.assign(unit, editTarget(unit, text));
  await saveWorkFile(mem, project.config, file);
}

const snapshot = (mem: MemFs) => Object.fromEntries([...mem.files].filter(([p]) => !p.startsWith('backups/')).map(([p]) => [p, mem.text(p)]));
const at = (day: number, hour = 12, minute = 0) => new Date(2026, 11, day, hour, minute);
const make = async (mem: MemFs, project: Project, o: Partial<BackupOptions> = {}) => (await createBackup(mem, project.config, { reason: 'manual', now: at(1), ...o }))!;

describe('zip', () => {
  const entries = [
    { path: 'work/uk/назва.tsv', bytes: new TextEncoder().encode('текст '.repeat(500)) },
    { path: 'empty', bytes: new Uint8Array() },
  ];

  it('gives the same files back', async () => {
    expect(await readZip(await writeZip(entries, at(1)))).toEqual(entries);
  });

  it('is a zip that another program unpacks', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-zip-'));
    try {
      fs.writeFileSync(path.join(dir, 'a.zip'), await writeZip([{ path: 'dir/one.txt', bytes: new TextEncoder().encode('hello') }], at(1)));
      const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'unzip';
      execFileSync(tar, process.platform === 'win32' ? ['-xf', 'a.zip'] : ['-q', 'a.zip'], { cwd: dir });
      expect(fs.readFileSync(path.join(dir, 'dir/one.txt'), 'utf8')).toBe('hello');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses a damaged archive', async () => {
    const zip = await writeZip(entries, at(1));
    const packed = deflateRawSync(entries[0]!.bytes);
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    const bad = zip.slice();
    bad[60 + Math.floor(packed.length / 2)]! ^= 0xff;
    await expect(readZip(bad)).rejects.toMatchObject({ code: 'backup.damaged' });
    await expect(readZip(zip.slice(0, zip.length - 40))).rejects.toMatchObject({ code: 'backup.damaged' });
  });
});

describe('backups', () => {
  it('puts the whole project back, byte for byte', async () => {
    const { mem, project } = await setup();
    const before = snapshot(mem);
    const backup = await make(mem, project, { name: ' before ' });
    expect(backup).toMatchObject({ id: '2026-12-01-120000', reason: 'manual', name: 'before' });

    await translate(mem, project, 'a_1', 'Шабля');
    await translate(mem, project, 'a_2', 'Щит');
    await mem.write('work/uk/text/new.work.tsv', new TextEncoder().encode('x'));
    await mem.remove('glossary.tsv');
    await mem.remove('work/_obsolete/uk/old.work.tsv');
    await restoreBackup(mem, backup, backup.originals);
    expect(snapshot(mem)).toEqual(before);
  });

  it('says what restoring would change', async () => {
    const { mem, project } = await setup();
    const backup = await make(mem, project);
    expect(await compareBackup(mem, project.config, backup, backup.originals)).toEqual({ texts: 0, marks: 0, files: 0, glossary: false, originals: false, examples: [] });
    await translate(mem, project, 'a_1', 'Шабля');
    const unit = project.files.flatMap((f) => f.units).find((u) => u.key === 'b_1')!;
    unit.note = 'check';
    await saveWorkFile(mem, project.config, project.files.find((f) => f.units.includes(unit))!);
    await mem.write('glossary.tsv', new TextEncoder().encode('source\ttarget\tnote\n'));
    expect(await compareBackup(mem, project.config, backup, backup.originals)).toEqual({
      texts: 1, marks: 1, files: 2, glossary: true, originals: false,
      examples: [{ file: 'text/a.work.tsv', key: 'a_1', now: 'Шабля', then: 'Меч' }],
    });
  });

  it('brings the older game texts back with work from before an update', async () => {
    const { mem, project } = await setup();
    const before = snapshot(mem);
    const old = await make(mem, project);
    await mem.write('sources/en/text/a.loc.tsv', new TextEncoder().encode(loc('a', { a_1: 'Long sword' })));
    await mem.write('sources/en/text/c.loc.tsv', new TextEncoder().encode(loc('c', { c_1: 'New' })));
    await mem.write('.cache/state.json', new TextEncoder().encode('{"packs":{"x":2}}\n'));
    const now = await originalsId(mem, project.config);
    expect(now).not.toBe(old.originals);
    expect((await compareBackup(mem, project.config, old, now)).originals).toBe(true);
    const r = await restoreBackup(mem, old, now);
    // The app decides what of the state to take back.
    expect(new TextDecoder().decode(r.state)).toBe(before['.cache/state.json']);
    expect(snapshot(mem)).toEqual({ ...before, '.cache/state.json': '{"packs":{"x":2}}\n' });
  });

  it('writes nothing when an archive is damaged or missing', async () => {
    const { mem, project } = await setup();
    const backup = await make(mem, project);
    await translate(mem, project, 'a_1', 'Шабля');
    const now = snapshot(mem);
    const zip = mem.files.get(`backups/${backup.id}.zip`)!;
    const bad = zip.slice();
    // The packed text follows the file's name.
    const name = 'work/uk/text/a.work.tsv';
    bad[Buffer.from(zip).indexOf(name) + name.length + 5]! ^= 0xff;
    mem.files.set(`backups/${backup.id}.zip`, bad);
    await expect(restoreBackup(mem, backup, backup.originals)).rejects.toMatchObject({ code: 'backup.damaged' });
    mem.files.set(`backups/${backup.id}.zip`, zip);
    await mem.remove(`backups/originals-${backup.originals}.zip`);
    await expect(restoreBackup(mem, backup, 'other')).rejects.toMatchObject({ code: 'backup.noOriginals' });
    expect(snapshot(mem)).toEqual(now);
  });

  it('makes an automatic one only when the work changed, and a manual one always', async () => {
    const { mem, project } = await setup();
    await make(mem, project, { reason: 'open' });
    expect(await createBackup(mem, project.config, { reason: 'timer', now: at(1, 13) })).toBeUndefined();
    await make(mem, project, { now: at(1, 13) });
    await translate(mem, project, 'a_2', 'Щит');
    await make(mem, project, { reason: 'timer', now: at(1, 14) });
    expect((await listBackups(mem)).map((b) => b.reason)).toEqual(['timer', 'manual', 'open']);
    expect((await mem.list('backups')).filter((f) => f.startsWith('originals-'))).toHaveLength(1);
  });

  it('takes files that are not saved yet as they were before the change', async () => {
    const { mem, project } = await setup();
    const p = 'work/uk/text/a.work.tsv';
    const was = mem.files.get(p)!;
    await translate(mem, project, 'a_1', 'Шабля');
    const backup = await make(mem, project, { files: new Map([[p, was]]) });
    await restoreBackup(mem, backup, backup.originals);
    expect(mem.files.get(p)).toEqual(was);
  });

  it('two in the same second get names of their own, and a lost note is read from the archive', async () => {
    const { mem, project } = await setup();
    await make(mem, project, { name: 'one' });
    await make(mem, project, { name: 'two' });
    for (const f of await mem.list('backups')) if (f.endsWith('.json')) await mem.remove(`backups/${f}`);
    expect((await listBackups(mem)).map((b) => [b.id, b.name])).toEqual([['2026-12-01-120000-2', 'two'], ['2026-12-01-120000', 'one']]);
  });

  it('keeps the newest 20 and the last of each day; never removes a manual one', () => {
    const info = (d: Date, reason: BackupInfo['reason'] = 'timer'): BackupInfo => {
      const p = (n: number) => String(n).padStart(2, '0');
      return { id: `2026-12-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}00`, at: d.getTime(), reason, name: '', rows: 0, digest: '', originals: '', size: 0 };
    };
    const today = Array.from({ length: 25 }, (_, i) => info(at(29, 8, i)));
    const list = [...today, info(at(28, 9)), info(at(28, 18)), info(at(27, 9), 'manual')];
    expect(staleBackups(list, at(29, 20)).map((b) => b.id)).toEqual([...today.slice(0, 5).reverse().map((b) => b.id), info(at(28, 9)).id]);
    expect(staleBackups(list, new Date(2027, 2, 1)).map((b) => b.id)).toContain(info(at(28, 18)).id);
  });

  it('removes game texts only when no backup needs them', async () => {
    const { mem, project } = await setup();
    const one = await make(mem, project);
    await mem.write('sources/en/text/b.loc.tsv', new TextEncoder().encode(loc('b', { b_1: 'Long bow' })));
    const two = await make(mem, project, { now: at(2) });
    await removeBackups(mem, [one]);
    expect(await mem.list('backups')).toEqual([`${two.id}.json`, `${two.id}.zip`, `originals-${two.originals}.zip`]);
  });
});
