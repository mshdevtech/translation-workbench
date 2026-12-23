import { describe, expect, it } from 'vitest';
import { checklist, type ChecklistFacts } from '../src/logic/checklist.ts';
import { inRange, isMultiCell, rangeBounds, toTsv } from '../src/logic/copy.ts';
import { fileCoverage, projectCoverage } from '../src/logic/coverage.ts';
import { editorKey, fromEditor, toEditor } from '../src/logic/editor.ts';
import { rowFlagged } from '../src/logic/files.ts';
import { clampWidth, keyStep, PANELS } from '../src/logic/layout.ts';
import { GAP, MARGIN, placeMenu, placeSubmenu, placeTooltip } from '../src/logic/placement.ts';
import { parseState, serializeState, withMarks } from '../src/logic/projectState.ts';
import { backupFolder, isProtected, nameConfirmed, partOf, resetPlan } from '../src/logic/reset.ts';
import { popStep, pushStep, UNDO_LIMIT } from '../src/logic/undo.ts';
import { isNewer } from '../src/logic/version.ts';
import { insertSymbol, SYMBOLS } from '../src/components/TargetEditor.tsx';

const view = { width: 1000, height: 700 };
const overlaps = (a: { left: number; top: number; width: number; height: number }, b: { left: number; top: number; width: number; height: number }) =>
  a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;

describe('tooltip placement (items 2, 3)', () => {
  const tip = { width: 300, height: 80 };
  it('goes below the element with a gap, aligned to its start', () => {
    expect(placeTooltip({ left: 100, top: 100, width: 50, height: 20 }, tip, view)).toEqual({ left: 100, top: 120 + GAP, side: 'below' });
  });
  it('goes above near the bottom edge, and never covers the element', () => {
    const anchor = { left: 100, top: 650, width: 50, height: 20 };
    const p = placeTooltip(anchor, tip, view);
    expect(p.side).toBe('above');
    expect(overlaps({ ...p, ...tip }, anchor)).toBe(false);
  });
  it('shifts left near the right edge and stays inside the window', () => {
    const p = placeTooltip({ left: 950, top: 100, width: 40, height: 20 }, tip, view);
    expect(p.left + tip.width).toBeLessThanOrEqual(view.width - MARGIN);
    expect(p.left).toBeGreaterThanOrEqual(MARGIN);
  });
  it('goes to a side when neither above nor below fits', () => {
    const tall = { width: 200, height: 400 };
    const anchor = { left: 100, top: 300, width: 100, height: 100 };
    const p = placeTooltip(anchor, tall, view);
    expect(p.side).toBe('right');
    expect(overlaps({ ...p, ...tall }, anchor)).toBe(false);
    expect(p.top + tall.height).toBeLessThanOrEqual(view.height - MARGIN);
  });
  it('menus and submenus flip at the edges', () => {
    expect(placeMenu({ x: 990, y: 690 }, { width: 200, height: 300 }, view)).toEqual({ left: 790, top: 390 });
    expect(placeMenu({ x: 10, y: 10 }, { width: 200, height: 300 }, view)).toEqual({ left: 10, top: 10 });
    expect(placeSubmenu({ left: 800, top: 100, width: 150, height: 24 }, { width: 200, height: 100 }, view).left).toBe(600);
    expect(placeSubmenu({ left: 100, top: 100, width: 150, height: 24 }, { width: 200, height: 100 }, view).left).toBe(250);
  });
});

describe('copy as text and cell ranges (item 6)', () => {
  it('writes tab-separated lines; tabs and real line breaks inside cells become spaces', () => {
    expect(toTsv([['a', 'b\tc'], ['line\none', 'x\\ny']])).toBe('a\tb c\nline one\tx\\ny');
  });
  it('a range covers the rectangle between anchor and end, in either direction', () => {
    const cols = ['key', 'source', 'ref:ru', 'target'];
    const r = { anchor: { row: 5, col: 'target' }, end: { row: 3, col: 'source' } };
    expect(rangeBounds(r, cols)).toEqual({ rows: [3, 5], cols: ['source', 'ref:ru', 'target'] });
    expect(inRange(r, cols, 4, 'ref:ru')).toBe(true);
    expect(inRange(r, cols, 4, 'key')).toBe(false);
    expect(inRange(r, cols, 6, 'target')).toBe(false);
    expect(isMultiCell(r)).toBe(true);
    expect(isMultiCell({ anchor: { row: 1, col: 'a' }, end: { row: 1, col: 'a' } })).toBe(false);
  });
});

describe('cell editor (item 5)', () => {
  it('shows game line breaks as real ones, and leaves text with real breaks alone', () => {
    expect(toEditor('one\\ntwo')).toBe('one\ntwo');
    expect(toEditor('a\nb \\n')).toBe('a\nb \\n');
  });
  it('Enter saves, Ctrl+Enter saves as reviewed, Shift+Enter is a new line, Esc cancels', () => {
    const k = (key: string, mods: Partial<{ shiftKey: boolean; ctrlKey: boolean; altKey: boolean; metaKey: boolean; isComposing: boolean }> = {}) =>
      editorKey({ key, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, ...mods });
    expect(k('Enter')).toBe('save');
    expect(k('Enter', { shiftKey: true })).toBe('newline');
    expect(k('Enter', { ctrlKey: true })).toBe('review');
    expect(k('Enter', { altKey: true })).toBeUndefined();
    expect(k('Escape')).toBe('cancel');
    expect(k('Enter', { isComposing: true })).toBeUndefined();
    expect(k('a')).toBeUndefined();
  });
});

describe('editor symbols (M8 follow-up)', () => {
  it('inserts at the caret, replaces a selection, and wraps it with a pair', () => {
    expect(insertSymbol('ab', 1, 1, { text: '—' })).toEqual({ text: 'a—b', caret: 2, caretEnd: 2 });
    expect(insertSymbol('a-b', 1, 2, { text: '—' })).toEqual({ text: 'a—b', caret: 2, caretEnd: 2 });
    expect(insertSymbol('say hi', 4, 6, { text: '«', close: '»' })).toEqual({ text: 'say «hi»', caret: 5, caretEnd: 7 });
    expect(insertSymbol('', 0, 0, { text: '„', close: '“' })).toEqual({ text: '„“', caret: 1, caretEnd: 1 });
  });
  it('offers each symbol once, with an id for its label', () => {
    const ids = SYMBOLS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(SYMBOLS.find((s) => s.id === 'nbsp')?.text).toBe('\u00a0');
  });
});

describe('panel widths (item 11)', () => {
  it('keeps widths between the minimum and maximum', () => {
    expect(clampWidth('nav', 10)).toBe(PANELS.nav.min);
    expect(clampWidth('files', 9999)).toBe(PANELS.files.max);
    expect(clampWidth('files', 300.4)).toBe(300);
    expect(clampWidth('nav', Number.NaN)).toBe(PANELS.nav.initial);
    expect(keyStep('ArrowLeft', false)).toBe(-16);
    expect(keyStep('ArrowRight', true)).toBe(64);
    expect(keyStep('Enter', false)).toBe(0);
  });
});

describe('update check versions (item 1)', () => {
  it('compares versions', () => {
    expect(isNewer('v0.3.0', '0.2.0')).toBe(true);
    expect(isNewer('0.2.0', '0.2.0')).toBe(false);
    expect(isNewer('0.10.0', '0.9.9')).toBe(true);
    expect(isNewer('0.2.0', '0.2.0-beta.1')).toBe(true);
    expect(isNewer('0.1.9', '0.2.0')).toBe(false);
    expect(isNewer('nightly', '0.2.0')).toBe(false);
  });
});

describe('project state and checklist marks (item 12)', () => {
  it('reads what it wrote, and ignores anything it does not know', () => {
    const s = { preparedAt: 5, exportedAt: undefined, marks: { prepare: 'done' as const, export: 'skip' as const } };
    expect(parseState(serializeState(s))).toEqual(s);
    expect(parseState('{"marks":{"translate":"done","base":"maybe"},"preparedAt":"x"}')).toEqual({ preparedAt: undefined, exportedAt: undefined, marks: {} });
    expect(parseState('not json')).toEqual({ marks: {} });
    expect(parseState(undefined)).toEqual({ marks: {} });
  });
  it('a mark wins over the computed state, only on steps that can be marked', () => {
    const steps = [
      { id: 'review' as const, state: 'todo' as const, count: 0 },
      { id: 'translate' as const, state: 'todo' as const, count: 3 },
    ];
    expect(withMarks(steps, { review: 'done' }).map((s) => s.state)).toEqual(['done', 'todo']);
    expect(withMarks(steps, { review: 'skip' })[0]).toMatchObject({ state: 'skip', marked: 'skip' });
  });
  it('autoprepare that filled nothing still completes its step', () => {
    const facts: ChecklistFacts = {
      files: 3, skippedFiles: 0, bases: 0, filesForFirstImport: 0, prepared: true, toReview: 0, untranslated: 1947,
      qaReady: true, qaErrors: 0, exported: false, changedSinceExport: false,
    };
    const st = Object.fromEntries(checklist(facts).map((s) => [s.id, s.state]));
    expect(st.prepare).toBe('done');
    expect(st.review).toBe('done');
  });
  it('review is done when nothing waits and nothing is left to fill, even without an autoprepare run', () => {
    const facts: ChecklistFacts = {
      files: 3, skippedFiles: 0, bases: 0, filesForFirstImport: 0, prepared: false, toReview: 0, untranslated: 0,
      qaReady: true, qaErrors: 0, exported: false, changedSinceExport: false,
    };
    const st = Object.fromEntries(checklist(facts).map((s) => [s.id, s.state]));
    expect(st.review).toBe('done');
    expect(checklist({ ...facts, untranslated: 4 }).find((s) => s.id === 'review')?.state).toBe('todo');
  });
});

describe('reset project (item 13)', () => {
  const files = [
    'project.yaml', 'glossary.tsv', 'style.yaml', '.env', 'sources/en/text/a.loc.tsv', 'refs/ru/text/a.loc.tsv', 'bases/uk/a.loc.tsv',
    'versions/2025-08/sources/en/a.tsv', 'backups/work-x/uk/a.work.tsv', 'work/uk/a.work.tsv', 'work/_obsolete/a.work.tsv',
    '.cache/state.json', '.cache/deepl/cache.jsonl', '.cache/deepl/ledger.jsonl', '.cache/replace/log.jsonl',
  ];
  it('each part removes only its own files', () => {
    expect(resetPlan(files, new Set(['caches']))).toEqual(['.cache/replace/log.jsonl']);
    expect(resetPlan(files, new Set(['deepl']))).toEqual(['.cache/deepl/cache.jsonl', '.cache/deepl/ledger.jsonl']);
    expect(resetPlan(files, new Set(['state']))).toEqual(['.cache/state.json']);
    expect(resetPlan(files, new Set(['work']))).toEqual(['work/uk/a.work.tsv', 'work/_obsolete/a.work.tsv']);
  });
  it('never removes sources, references, bases, versions, project.yaml, the glossary or backups', () => {
    const all = resetPlan(files, new Set(['caches', 'deepl', 'state', 'work']));
    for (const p of files.filter(isProtected)) expect(all).not.toContain(p);
    expect(partOf('sources/en/.cache/x')).toBeUndefined();
    expect(all).toHaveLength(6);
  });
  it('names backups by time and checks the typed project name', () => {
    expect(backupFolder(new Date(2026, 11, 16, 14, 5, 9))).toBe('backups/work-2026-12-16-140509');
    expect(nameConfirmed(' MK1212 ', 'mk1212')).toBe(true);
    expect(nameConfirmed('mk', 'mk1212')).toBe(false);
    expect(nameConfirmed('', '')).toBe(false);
  });
});

describe('reference coverage (item 8)', () => {
  const unit = (refs: Record<string, string>) => ({ refs }) as never;
  it('counts rows with reference text per reference, in a file and in the project', () => {
    const a = { path: 'a', units: [unit({ ru: 'x', ru_origin: '' }), unit({ ru: 'y' })] };
    const b = { path: 'b', units: [unit({ ru_origin: 'z' })] };
    expect(fileCoverage(a, ['ru', 'ru_origin'])).toEqual([
      { id: 'ru', rows: 2, total: 2 },
      { id: 'ru_origin', rows: 0, total: 2 },
    ]);
    const config = { languages: { reference: [{ id: 'ru' }, { id: 'ru_origin' }] } };
    expect(projectCoverage({ files: [a, b], config } as never)).toEqual([
      { id: 'ru', rows: 2, total: 3 },
      { id: 'ru_origin', rows: 1, total: 3 },
    ]);
  });
});

describe('undo steps (item 6)', () => {
  it('pushes steps, pops the last one, and drops empty steps', () => {
    let s = pushStep([], { label: 'a', rows: [1] });
    s = pushStep(s, { label: 'empty', rows: [] });
    s = pushStep(s, { label: 'b', rows: [2, 3] });
    const { step, rest } = popStep(s);
    expect(step?.label).toBe('b');
    expect(rest.map((x) => x.label)).toEqual(['a']);
    let big: { label: string; rows: number[] }[] = [];
    for (let i = 0; i < UNDO_LIMIT + 5; i++) big = pushStep(big, { label: String(i), rows: [i] });
    expect(big).toHaveLength(UNDO_LIMIT);
    expect(big[0]!.label).toBe('5');
  });
});

describe('accepted QA findings and the editor text', () => {
  const row = (flags: string[]) => ({ flags }) as never;
  it('an accepted finding does not flag the row, other flags do', () => {
    expect(rowFlagged(row(['qa-ok:dash:0123456789abcdef', 'keep-as-is']), [])).toBe(false);
    expect(rowFlagged(row(['fuzzy:0.93']), [])).toBe(true);
  });
  it('gives DeepL the text as the game writes it', () => {
    expect(fromEditor('One\nTwo\r\nThree')).toBe('One\\nTwo\\nThree');
    expect(fromEditor(toEditor('One\\nTwo'))).toBe('One\\nTwo');
  });
});
