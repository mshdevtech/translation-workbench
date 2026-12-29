// Interface state of an open project (M7): which view is shown, Back/Forward between views, and
// the file list's choices. The project data lives in store.ts; this is only where the user is.
import type { ProjectFile } from '@tw/core';
import { create } from 'zustand';
import { defaultKind, FILE_FILTERS, FILE_KINDS, type FileFilter, type FileKind, kindOf } from './logic/files.ts';
import { back, current, forward, type History, push, replace, startHistory } from './logic/history.ts';
import { clampWidth, type Panel, PANELS } from './logic/layout.ts';
import { isBool, isNumber, isStringList, loadPref, oneOf, savePref } from './logic/prefs.ts';

/** Grids whose columns and wrapping are remembered separately. */
export type GridView = 'translate' | 'queue' | 'qa' | 'consistency';
export const GRID_VIEWS: GridView[] = ['translate', 'queue', 'qa', 'consistency'];
/** Wrap text (M8 item 4): every column, or the listed ones. */
export interface WrapPref {
  all: boolean;
  cols: string[];
}
const isWrap = (v: unknown): v is WrapPref => typeof v === 'object' && v !== null && isBool((v as WrapPref).all) && isStringList((v as WrapPref).cols);
const NO_WRAP: WrapPref = { all: false, cols: [] };

/** The main views (§8 "Navigation and layout"). */
export const VIEWS = ['home', 'translate', 'queue', 'qa', 'consistency', 'glossary', 'prepare', 'deepl', 'replace', 'mods', 'export', 'backups', 'settings'] as const;
export type View = (typeof VIEWS)[number];

/** The menus of the menu bar, in order. */
export const MENUS = ['file', 'edit', 'translate', 'check', 'view', 'tools', 'help'] as const;
export type MenuId = (typeof MENUS)[number];

/** Where the user is: a view, and the row filter inside the Global queue or QA view. */
export interface Place {
  view: View;
  filter?: string | undefined;
}
const samePlace = (a: Place, b: Place) => a.view === b.view && (a.filter ?? '') === (b.filter ?? '');

interface UiState {
  project: string;
  history: History<Place>;
  kind: FileKind;
  fileFilter: FileFilter;
  /** The row filter of the open file. It follows the file filter "to translate". */
  rowFilter: string;
  showEmpty: boolean;
  fileSearch: string;
  /** A row to scroll to in the Translate view (opened from another view); a new nonce jumps again. */
  jump?: { key: string; nonce: number } | undefined;
  /** Panels over the views. */
  importOpen: boolean;
  reportOpen: boolean;
  /** The getting-started guide (Help menu, F1). */
  guideOpen: boolean;
  /** File → New project… closes the project and opens the start screen's form. */
  startNew: boolean;
  setGuideOpen(open: boolean): void;
  setStartNew(on: boolean): void;
  init(project: string, files: readonly ProjectFile[]): void;
  go(view: View, filter?: string): void;
  /** Changes the filter of the current view without a new Back step. */
  setFilter(filter: string): void;
  back(): void;
  forward(): void;
  setKind(kind: FileKind): void;
  setFileFilter(filter: FileFilter): void;
  setRowFilter(filter: string): void;
  setShowEmpty(on: boolean): void;
  setFileSearch(s: string): void;
  /** Opens the row's file at the row, whatever the file list and the row filter showed before. */
  openRow(file: ProjectFile, key: string): void;
  setImportOpen(open: boolean): void;
  setReportOpen(open: boolean): void;
  /** All rows: grouped by identical original instead of one list; remembered per project. */
  queueGrouped: boolean;
  setQueueGrouped(on: boolean): void;
  /** Wrap text per grid view, remembered per project. */
  wrap: Record<GridView, WrapPref>;
  setWrapAll(view: GridView, on: boolean): void;
  toggleWrapColumn(view: GridView, col: string): void;
  /** Widths of the resizable panels (M8 item 11), remembered per project. */
  widths: Record<Panel, number>;
  setWidth(panel: Panel, width: number, save?: boolean): void;
}

export const useUi = create<UiState>((set, get) => ({
  project: '',
  history: startHistory<Place>({ view: 'home' }),
  kind: 'text',
  fileFilter: 'needs-work',
  rowFilter: 'all',
  showEmpty: false,
  fileSearch: '',
  importOpen: false,
  reportOpen: false,
  guideOpen: false,
  startNew: false,
  queueGrouped: false,
  wrap: { translate: NO_WRAP, queue: NO_WRAP, qa: NO_WRAP, consistency: NO_WRAP },
  widths: { nav: PANELS.nav.initial, files: PANELS.files.initial, members: PANELS.members.initial },
  setGuideOpen: (guideOpen) => set({ guideOpen }),
  setStartNew: (startNew) => set({ startNew }),
  init(project, files) {
    const fileFilter = loadPref(project, 'files.filter', 'needs-work', oneOf(FILE_FILTERS));
    set({
      project,
      history: startHistory<Place>({ view: 'home' }),
      kind: loadPref(project, 'files.kind', defaultKind(files), oneOf(FILE_KINDS)),
      fileFilter,
      rowFilter: fileFilter === 'untranslated' ? 'untranslated' : 'all',
      showEmpty: loadPref(project, 'files.showEmpty', false, isBool),
      fileSearch: '',
      jump: undefined,
      importOpen: false,
      reportOpen: false,
      queueGrouped: loadPref(project, 'queue.grouped', false, isBool),
      wrap: Object.fromEntries(GRID_VIEWS.map((v) => [v, loadPref(project, `wrap.${v}`, NO_WRAP, isWrap)])) as Record<GridView, WrapPref>,
      widths: {
        nav: clampWidth('nav', loadPref(project, 'width.nav', PANELS.nav.initial, isNumber)),
        files: clampWidth('files', loadPref(project, 'width.files', PANELS.files.initial, isNumber)),
        members: clampWidth('members', loadPref(project, 'width.members', PANELS.members.initial, isNumber)),
      },
    });
  },
  setQueueGrouped(queueGrouped) {
    savePref(get().project, 'queue.grouped', queueGrouped);
    set({ queueGrouped });
  },
  setWrapAll(view, on) {
    const next = { ...get().wrap[view], all: on };
    savePref(get().project, `wrap.${view}`, next);
    set({ wrap: { ...get().wrap, [view]: next } });
  },
  toggleWrapColumn(view, col) {
    const cur = get().wrap[view];
    const next = { ...cur, cols: cur.cols.includes(col) ? cur.cols.filter((c) => c !== col) : [...cur.cols, col] };
    savePref(get().project, `wrap.${view}`, next);
    set({ wrap: { ...get().wrap, [view]: next } });
  },
  setWidth(panel, width, save = true) {
    const w = clampWidth(panel, width);
    if (save) savePref(get().project, `width.${panel}`, w);
    set({ widths: { ...get().widths, [panel]: w } });
  },
  go(view, filter) {
    const at = current(get().history);
    set({ history: push(get().history, { view, filter: filter ?? (at.view === view ? at.filter : undefined) }, samePlace) });
  },
  setFilter(filter) {
    set({ history: replace(get().history, { ...current(get().history), filter }) });
  },
  back: () => set({ history: back(get().history) }),
  forward: () => set({ history: forward(get().history) }),
  setKind(kind) {
    savePref(get().project, 'files.kind', kind);
    set({ kind });
  },
  setFileFilter(fileFilter) {
    savePref(get().project, 'files.filter', fileFilter);
    // Files to translate open with only the rows to translate; leaving that filter shows all rows again.
    const { rowFilter } = get();
    set({ fileFilter, rowFilter: fileFilter === 'untranslated' ? 'untranslated' : rowFilter === 'untranslated' ? 'all' : rowFilter });
  },
  setRowFilter: (rowFilter) => set({ rowFilter }),
  setShowEmpty(showEmpty) {
    savePref(get().project, 'files.showEmpty', showEmpty);
    set({ showEmpty });
  },
  setFileSearch: (fileSearch) => set({ fileSearch }),
  openRow(file, key) {
    // The list of the other kind would open a file of its own instead.
    set({ jump: { key, nonce: Date.now() }, kind: kindOf(file), rowFilter: 'all', fileSearch: '' });
    get().go('translate');
  },
  setImportOpen: (importOpen) => set({ importOpen }),
  setReportOpen: (reportOpen) => set({ reportOpen }),
}));

export const usePlace = () => useUi((s) => current(s.history));
