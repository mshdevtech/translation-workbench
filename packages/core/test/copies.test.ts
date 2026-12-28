import { describe, expect, it } from 'vitest';
import { buildTm } from '../src/tm.ts';
import { planAutoprepare } from '../src/autoprepare.ts';
import { isLongCopy, longCopies } from '../src/copies.ts';
import type { Unit } from '../src/model.ts';
import { editTarget, setKeepAsIs } from '../src/project.ts';

const LONG = 'These spearmen guarded the walls of the city for many years.';
let n = 0;
const unit = (source: string, target: string, extra: Partial<Unit> = {}): Unit => ({
  key: `k${n++}`, file: 'a', source, refs: {}, bases: {}, mt: {}, target, status: target === '' ? 'untranslated' : 'inherited', origin: target === '' ? '' : 'base:old', sourceHash: '', prevSource: '', flags: [], note: '', extra: {}, ...extra,
});
const project = (units: Unit[]) =>
  ({ files: [{ path: 'a', units }], config: { bases: [{ name: 'old', tm: true }], tmSettings: { overlapBatch: 0.5, suggest: 0.7, propose: 0.9 } } }) as never;

describe('long copies of the original', () => {
  it('are sentences equal to the original, not names, translations or markup', () => {
    expect(isLongCopy(LONG, `${LONG} `)).toBe(true);
    expect(isLongCopy(LONG, '')).toBe(false);
    expect(isLongCopy(LONG, 'Ці списники роками охороняли мури міста.')).toBe(false);
    expect(isLongCopy('Holy Roman Empire', 'Holy Roman Empire')).toBe(false);
  });
  it('leave the list once the user decided', () => {
    const u = unit(LONG, LONG);
    expect(longCopies(project([u]))).toEqual([u]);
    expect(longCopies(project([setKeepAsIs(u, true)]))).toEqual([]);
    expect(longCopies(project([{ ...u, flags: ['qa-ok:same-as-source:12345678'] }]))).toEqual([]);
    expect(longCopies(project([editTarget(u, '')]))).toEqual([]);
  });
  it('are not filled in again by autoprepare, from the old translation or from another row', () => {
    const cleared = unit(LONG, '', { bases: { old: LONG } });
    const p = project([cleared, unit(LONG, LONG), unit('Paris', '', { bases: { old: 'Paris' } })]);
    expect(buildTm(p).exact(LONG)).toBeUndefined();
    const filled = [...planAutoprepare(p).changes.values()].flat();
    expect(filled.map((u) => u.target)).toEqual(['Paris']);
  });
});
