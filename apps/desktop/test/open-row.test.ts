import type { ProjectFile } from '@tw/core';
import { expect, it } from 'vitest';
import { current } from '../src/logic/history.ts';
import { useUi } from '../src/ui.ts';

const file = (path: string) => ({ path, units: [], adapter: { id: path.endsWith('.lua') ? 'lua' : 'loc' } }) as unknown as ProjectFile;

it('opening a row shows its file, whatever the file list showed before', () => {
  useUi.setState({ kind: 'text', rowFilter: 'untranslated', fileSearch: 'units' });
  useUi.getState().openRow(file('campaigns/main/lists.lua'), 'A.b');
  expect(useUi.getState()).toMatchObject({ kind: 'lua', rowFilter: 'all', fileSearch: '', jump: { key: 'A.b' } });
  expect(current(useUi.getState().history).view).toBe('translate');
  useUi.getState().openRow(file('text/db/units.loc.tsv'), 'c');
  expect(useUi.getState().kind).toBe('text');
});
