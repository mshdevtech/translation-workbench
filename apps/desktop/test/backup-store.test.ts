// The store makes backups in turn with the saves: what a backup holds is the project before the change.
import { type BackupInfo, editTarget, setKeepAsIs } from '@tw/core';
import { beforeEach, expect, it, vi } from 'vitest';
import { MemFs } from '../../../packages/core/test/fs-helpers.ts';

const disk = vi.hoisted(() => ({ fs: undefined as unknown }));
vi.mock('../src/backend.ts', () => ({ backend: { open: async (root: string) => ({ root, fs: disk.fs }) } }));
const { BULK_ROWS, useStore } = await import('../src/store.ts');

const ROWS = BULK_ROWS + 5;
const loc = ['key\ttext\ttooltip', '#Loc;1;text/a.loc\t\t', ...Array.from({ length: ROWS }, (_, i) => `k_${String(i).padStart(3, '0')}\tText ${i}\ttrue`), ''].join('\n');
const YAML = 'game: test\nlanguages:\n  source: en\n  reference: []\n  target: uk\nfolders:\n  - { path: text, adapter: tw-loc-tsv }\n';
let fs: MemFs;
const s = () => useStore.getState();
const units = () => s().project!.files[0]!.units;
const edit = (n: number, text: string) => s().changeRows('edit', units().slice(0, n).map((unit) => ({ file: unit.file, unit, next: editTarget(unit, text) })));
const reasons = () => s().backups!.map((b: BackupInfo) => b.reason);

beforeEach(async () => {
  await s().close();
  fs = new MemFs({ 'project.yaml': YAML, 'sources/en/text/a.loc.tsv': loc });
  disk.fs = fs;
  await s().open('C:/p');
  await s().flush();
});

it('opening makes a backup, and a big change makes one of the project before it, unsaved edits included', async () => {
  expect(reasons()).toEqual(['open']);
  edit(1, 'first');
  edit(ROWS, 'wrong');
  await s().flush();
  expect(fs.text('work/uk/text/a.work.tsv')).toContain('wrong');
  expect(reasons()).toEqual(['bulk', 'open']);
  expect(s().backups![0]!.rows).toBe(ROWS);

  const diff = await s().compareBackup(s().backups![0]!);
  expect(diff).toMatchObject({ texts: ROWS, originals: false });
  await s().restore(s().backups![0]!);
  expect(units().filter((u) => u.target !== '').map((u) => u.target)).toEqual(['first']);
  expect(s().undoStack).toEqual([]);

  // Restoring can be taken back too.
  expect(reasons()).toEqual(['restore', 'bulk', 'open']);
  await s().restore(s().backups![0]!);
  expect(units().every((u) => u.target === 'wrong')).toBe(true);
});

it('a small change makes none, and neither does anything when they are off', async () => {
  edit(3, 'x');
  await s().flush();
  s().setAutoBackup(false);
  edit(ROWS, 'y');
  await s().guard('replace', 9);
  expect(reasons()).toEqual(['open']);
  await s().backupNow('manual', 'mine');
  expect(s().backups![0]).toMatchObject({ reason: 'manual', name: 'mine' });
  s().setAutoBackup(true);
});

it('a failed backup stops an action that waits for it, and is shown after one that does not', async () => {
  const write = fs.write.bind(fs);
  fs.write = async (p, b) => {
    if (p.startsWith('backups/')) throw new Error('disk full');
    await write(p, b);
  };
  edit(1, 'x');
  await expect(s().guard('replace')).rejects.toMatchObject({ code: 'backup.guard', params: { detail: 'disk full' } });
  s().changeRows('keep', units().map((unit) => ({ file: unit.file, unit, next: setKeepAsIs(unit, true) })));
  await s().flush();
  expect(s().backupError).toMatchObject({ code: 'backup.failed' });
  expect(s().save).toBe('saved');
});
