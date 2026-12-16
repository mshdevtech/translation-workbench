import { describe, expect, it } from 'vitest';
import { type ChecklistFacts, checklist, filesBaseCanFill, STEPS } from '../src/logic/checklist.ts';

const fresh: ChecklistFacts = {
  files: 352,
  skippedFiles: 0,
  bases: 1,
  filesForFirstImport: 352,
  prepared: false,
  toReview: 0,
  untranslated: 96_000,
  qaReady: true,
  qaErrors: 0,
  exported: false,
  changedSinceExport: false,
};
const states = (f: ChecklistFacts) => Object.fromEntries(checklist(f).map((s) => [s.id, s.state]));

describe('project checklist (M7 item 4)', () => {
  it('lists the seven steps in order', () => {
    expect(checklist(fresh).map((s) => s.id)).toEqual([...STEPS]);
  });

  it('a new project: sources done, everything else to do', () => {
    expect(states(fresh)).toEqual({ sources: 'done', base: 'todo', prepare: 'todo', review: 'todo', translate: 'todo', qa: 'done', export: 'todo' });
  });

  it('after the first import, with suggestions and QA errors waiting', () => {
    const f = { ...fresh, filesForFirstImport: 0, prepared: true, toReview: 659, untranslated: 3_211, qaErrors: 131 };
    expect(states(f)).toEqual({ sources: 'done', base: 'done', prepare: 'done', review: 'attention', translate: 'todo', qa: 'attention', export: 'todo' });
    const steps = checklist(f);
    expect(steps.find((s) => s.id === 'review')!.count).toBe(659);
    expect(steps.find((s) => s.id === 'qa')!.count).toBe(131);
  });

  it('flags files added since the first import, and source files no adapter reads', () => {
    expect(checklist({ ...fresh, filesForFirstImport: 156 }).find((s) => s.id === 'base')).toEqual({ id: 'base', state: 'attention', count: 156 });
    expect(checklist({ ...fresh, skippedFiles: 156 }).find((s) => s.id === 'sources')).toEqual({ id: 'sources', state: 'attention', count: 156 });
  });

  it('skips the base step in a project without a base', () => {
    expect(states({ ...fresh, bases: 0, filesForFirstImport: 0 }).base).toBe('skip');
  });

  it('everything done; export needs attention again after a change', () => {
    const done = { ...fresh, filesForFirstImport: 0, prepared: true, untranslated: 0, exported: true };
    expect(Object.values(states(done)).every((s) => s === 'done')).toBe(true);
    expect(states({ ...done, changedSinceExport: true }).export).toBe('attention');
  });

  it('QA waits until it has run', () => {
    expect(states({ ...fresh, qaReady: false }).qa).toBe('todo');
  });
});

describe('files the first import can still fill', () => {
  const unit = (status: string, bases: Record<string, string> = {}) => ({ status, flags: [], note: '', bases });
  const file = (path: string, units: object[]) => ({ path, units, obsoleteWork: [] });
  it('leaves out empty files and files the base has no text for', () => {
    const files = [
      file('done.loc.tsv', [unit('inherited', { uk: 'Так' })]),
      file('new.lua', [unit('untranslated', { uk: 'Привіт' }), unit('untranslated')]),
      file('empty.lua', []),
      file('nobase.lua', [unit('untranslated'), unit('untranslated', { uk: '' })]),
    ];
    expect(filesBaseCanFill({ files } as never)).toEqual(['new.lua']);
  });
});
