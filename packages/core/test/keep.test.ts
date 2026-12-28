import { describe, expect, it } from 'vitest';
import { progressCounts, rowState } from '../src/autoprepare.ts';
import { exportRows } from '../src/export.ts';
import type { Unit } from '../src/model.ts';
import { setKeepAsIs } from '../src/project.ts';
import { checkUnit, qaContext } from '../src/qa.ts';

const unit = (source: string, target = '', extra: Partial<Unit> = {}): Unit => ({
  key: source, file: 'a', source, refs: {}, bases: {}, mt: {}, target, status: target === '' ? 'untranslated' : 'edited', origin: '', sourceHash: '', prevSource: '', flags: [], note: '', extra: {}, ...extra,
});

describe('keep as is', () => {
  it('takes the translation out and marks the row, in one step', () => {
    const kept = setKeepAsIs(unit('Alfonso', 'Альфонсо', { flags: ['fuzzy:0.91', 'qa-ok:dash:0123456789abcdef'], prevSource: 'Alfons' }), true);
    expect(kept).toMatchObject({ target: '', status: 'untranslated', flags: ['keep-as-is'], prevSource: '' });
    expect(rowState(kept)).toBe('kept');
    expect(setKeepAsIs(kept, true)).toBe(kept);
    expect(rowState(setKeepAsIs(kept, false))).toBe('waiting');
  });
  it('a marked copy of the original is kept too, and waits again without the mark', () => {
    const old = unit('Alfonso', 'Alfonso', { status: 'inherited', flags: ['keep-as-is'] });
    expect(setKeepAsIs(old, true)).toBe(old);
    expect(rowState(old)).toBe('kept');
    expect(checkUnit(old, qaContext({ targetLang: 'uk' }))).toEqual([]);
    expect(rowState(setKeepAsIs(old, false))).toBe('waiting');
  });
  it('counts apart from translated and waiting rows', () => {
    const keep = { flags: ['keep-as-is'] };
    const rows = [unit('Gate', 'Брама'), unit('Town'), unit('Rex', '', keep), unit('Dux', 'Dux', keep), unit('PLACEHOLDER'), unit('PLACEHOLDER', 'PLACEHOLDER'), unit('Paris', 'Paris')];
    expect(progressCounts(rows)).toEqual({ translated: 2, waiting: 1, kept: 2, skipped: 2 });
  });
  it('exports the original whatever the rule for empty rows', () => {
    const file = { units: [setKeepAsIs(unit('Rex', 'Рекс'), true), unit('Town')], screen: [] } as never;
    expect(exportRows(file, { policy: 'keep-empty' }).rows.map((r) => r.text)).toEqual(['Rex', '']);
  });
});
