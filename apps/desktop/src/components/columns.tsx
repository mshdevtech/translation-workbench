// One column configuration for every grid of rows (M7 item 2): the file grid, the Global queue's
// row list and the QA view. Reference and base columns come from project.yaml, so every grid shows
// the same languages. Hidden columns are remembered per project and per view, and can be changed
// from the Columns button or by right-clicking a column header.
import { editTarget, FIXABLE_RULES, fixRule, hasAcceptedIssues, type ProjectConfig, qaKey, setStatus, type Status, type Unit } from '@tw/core';
import type { ColDef } from 'ag-grid-community';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type Params, Tip, useI18n } from '../i18n/index.tsx';
import { shownStatus } from '../logic/files.ts';
import { placeMenu } from '../logic/placement.ts';
import { isStringList, loadPref, savePref } from '../logic/prefs.ts';
import { type GridView, useUi, type WrapPref } from '../ui.ts';
import { useStore } from '../store.ts';
import { type ColumnTips, gridColumns } from '../tooltip.tsx';
import { DraftCell, FullText, GlossaryList, glossaryHits, marksOf, QaCell, RefCell, SourceCell, StatusCell, TargetCell, TextCell } from './cells.tsx';
import { renamedFrom } from './DiffPanel.tsx';
import { TargetEditor } from './TargetEditor.tsx';
import { isFuzzyFlag } from './filters.ts';
import { shortName } from './FileList.tsx';
import type { Coverage } from '../logic/coverage.ts';

type T = (key: string, params?: Params) => string;
export type ColumnView = GridView;

const MANUAL_STATUSES: Status[] = ['edited', 'reviewed', 'needs-review'];

function changeLabel(t: T, u: Unit): string {
  const fz = u.flags.find(isFuzzyFlag);
  if (fz) {
    const label = fz.includes(':') ? t('change.fuzzyPct', { pct: Math.floor(Number(fz.slice(6)) * 100) }) : t('change.fuzzy');
    return u.flags.includes('numbers-differ') ? `${label} #` : label;
  }
  if (u.flags.includes('choose')) return t('change.choose');
  if (u.flags.includes('keep-as-is') && shownStatus(u) !== 'kept') return t('change.keep');
  if (renamedFrom(u) !== undefined) return t('change.renamed');
  if (u.flags.includes('source-whitespace')) return t('change.whitespace');
  if (u.flags.includes('source-changed')) return t('change.outside');
  if (u.prevSource !== '') return t('change.changed');
  if (hasAcceptedIssues(u)) return t('change.qaOk');
  return '';
}

/** The Quality cell's tooltip (M7 item 6, M8 item 9): rule, severity, what is wrong, and the safe fix if there is one. */
export function QaTipBody({ unit }: { unit: Unit }) {
  const { t, m } = useI18n();
  const issues = useStore((s) => s.qa?.issues.get(qaKey(unit.file, unit.key)));
  const ctx = useStore((s) => s.qa?.ctx);
  if (!issues || issues.length === 0) return null;
  let fixes = 0;
  return (
    <div className="space-y-2">
      {issues.map((i, k) => {
        const fixed = ctx && FIXABLE_RULES.has(i.rule) ? fixRule(unit, i.rule, ctx) : undefined;
        if (fixed !== undefined) fixes++;
        return (
          <div key={k}>
            <p className="flex items-center gap-1.5 font-medium">
              <span className={`rounded px-1.5 text-[11px] ${i.severity === 'error' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800'}`}>{t(`qa.severity.${i.severity}`)}</span>
              {t(`qa.rule.${i.rule}`)}
            </p>
            <p className="mt-0.5">{m({ code: `qa.${i.rule}`, params: i.params })}</p>
            <p className="mt-0.5 text-slate-500">{t(`help.qa.rule.${i.rule}`)}</p>
            {fixed !== undefined && <p className="mt-0.5 text-emerald-700">{t('qa.tip.fix', { text: fixed })}</p>}
          </div>
        );
      })}
      {fixes > 0 && <p className="border-t border-slate-100 pt-1.5 text-slate-500">{t('qa.tip.rightClick')}</p>}
    </div>
  );
}

function FileCell({ data, context }: { data?: Unit; context?: { onOpen?: (file: string, key: string) => void; t: T } }) {
  if (!data) return null;
  if (!context?.onOpen) return <span className="text-xs text-slate-600">{shortName(data.file).name}</span>;
  return (
    <Tip text={context.t('help.queue.open', { file: data.file })}>
      <button type="button" className="text-xs text-blue-700 underline" onClick={() => context.onOpen!(data.file, data.key)}>
        {shortName(data.file).name}
      </button>
    </Tip>
  );
}

export interface ColumnOptions {
  config: ProjectConfig;
  /** Show the file column (grids over many files). */
  withFile: boolean;
  /** Show the DeepL drafts column. */
  hasDrafts: boolean;
  /** Rows with reference text per reference, shown in the reference headers (M8 item 8). */
  coverage?: Coverage[] | undefined;
}

export type UnitCol = ColDef<Unit> & { tips?: ColumnTips<Unit> };

/** The columns of a grid of rows; every grid builds them here. */
export function useUnitColumns(o: ColumnOptions): UnitCol[] {
  const { t, n } = useI18n();
  const qaOf = useStore((s) => s.qaOf);
  const { config, withFile, hasDrafts, coverage } = o;
  return useMemo(() => {
    const textCol = (id: string, header: string, help: string, get: (u: Unit) => string | undefined, renderer = TextCell): UnitCol => ({
      colId: id,
      headerName: header,
      headerTooltip: help,
      valueGetter: (p) => (p.data ? (get(p.data) ?? '') : ''),
      cellRenderer: renderer,
      tips: { cell: (u, cut) => (cut && get(u) ? { content: <FullText text={get(u)!} /> } : undefined) },
      flex: 1,
      minWidth: 160,
    });
    return [
      ...(withFile
        ? [
            {
              colId: 'file',
              headerName: t('queue.col.file'),
              headerTooltip: t('help.queue.col.file'),
              field: 'file',
              cellRenderer: FileCell,
              width: 170,
              tips: { cell: (u, cut) => (cut ? { content: u.file } : undefined) },
            } satisfies UnitCol,
          ]
        : []),
      {
        colId: 'key',
        field: 'key',
        headerName: t('grid.col.key'),
        headerTooltip: t('help.grid.col.key'),
        width: 150,
        cellClass: 'font-mono text-[11px] text-slate-500',
        tips: { cell: (u, cut) => (cut ? { content: <span className="font-mono text-xs">{u.key}</span> } : undefined) },
      },
      {
        ...textCol('source', t('grid.col.source', { lang: config.languages.source }), t('help.grid.col.source'), (u) => u.source, SourceCell),
        tips: {
          cell: (u, cut) => {
            const hits = glossaryHits(useStore.getState().qa?.ctx.glossary, u).source;
            if (!cut && hits.length === 0) return undefined;
            return { content: <>{cut && <FullText text={u.source} marks={marksOf(u).source} />}<GlossaryList hits={hits} /></> };
          },
        },
      },
      ...config.languages.reference.map((r) => {
        const cov = coverage?.find((c) => c.id === r.id);
        const header = t('grid.col.ref', { id: r.id, lang: r.lang });
        const col = textCol(
          `ref:${r.id}`,
          cov ? t('grid.col.refCoverage', { name: header, rows: n(cov.rows), total: n(cov.total) }) : header,
          cov && cov.rows === 0 ? `${t('help.grid.col.ref', { id: r.id })} ${t('coverage.none', { id: r.id })}` : t('help.grid.col.ref', { id: r.id }),
          (u) => u.refs[r.id],
          RefCell,
        );
        return {
          ...col,
          tips: {
            cell: (u, cut) => {
              const text = u.refs[r.id] ?? '';
              const hits = useStore.getState().qa?.ctx.glossary.refHits(r.id, text) ?? [];
              if (text === '' || (!cut && hits.length === 0)) return undefined;
              return { content: <>{cut && <FullText text={text} />}<GlossaryList hits={hits} /></> };
            },
          },
        } satisfies UnitCol;
      }),
      ...config.bases.map((b) => textCol(`base:${b.name}`, t('grid.col.base', { name: b.name }), t('help.grid.col.base', { name: b.name }), (u) => u.bases[b.name])),
      ...(hasDrafts ? [textCol('mt:deepl', t('grid.col.deepl'), t('help.grid.col.deepl'), (u) => u.mt.deepl, DraftCell)] : []),
      {
        colId: 'target',
        field: 'target',
        headerName: t('grid.col.target', { lang: config.languages.target }),
        headerTooltip: t('help.grid.col.target'),
        editable: true,
        cellRenderer: TargetCell,
        cellClass: 'cursor-text',
        cellEditor: TargetEditor,
        cellEditorPopup: true,
        cellEditorPopupPosition: 'under',
        // Enter belongs to the editor (save, or a new line with Shift), not to the grid; so do Tab and Escape in its glossary form and conversation.
        suppressKeyboardEvent: (p) => p.editing && (p.event.key === 'Enter' || ((p.event.key === 'Tab' || p.event.key === 'Escape') && !!(p.event.target as HTMLElement).closest('[data-own-keys]'))),
        // Every change is one undoable step (M8 item 6).
        valueSetter: (p) => {
          const next = editTarget(p.data, String(p.newValue ?? ''));
          if (next === p.data) return false;
          useStore.getState().changeRows('edit', [{ file: p.data.file, unit: p.data, next }]);
          return true;
        },
        tips: { cell: (u, cut) => (cut ? { content: u.target ? <FullText text={u.target} marks={marksOf(u).target} /> : <FullText text={u.source} ghost /> } : undefined) },
        flex: 1.4,
        minWidth: 200,
      },
      {
        colId: 'status',
        field: 'status',
        headerName: t('grid.col.status'),
        headerTooltip: t('help.grid.col.status'),
        width: 128,
        cellRenderer: StatusCell,
        tips: { cell: (u) => ({ content: t(`help.status.${shownStatus(u)}`), variant: 'help' }) },
        editable: (p) => !!p.data && p.data.target !== '' && shownStatus(p.data) !== 'kept',
        getQuickFilterText: (p) => (p.data ? t(`status.${shownStatus(p.data)}`) : ''),
        cellEditor: 'agSelectCellEditor',
        cellEditorParams: (p: { data?: Unit }) => ({
          values: [...new Set([p.data?.status, ...MANUAL_STATUSES].filter((s): s is Status => s !== undefined && s !== 'untranslated'))],
          formatValue: (v: Status) => t(`status.${v}`),
        }),
        valueFormatter: (p) => (p.value ? t(`status.${p.value as Status}`) : ''),
        valueSetter: (p) => {
          if (p.newValue === 'reviewed') return useStore.getState().review('status', [p.data]) > 0;
          const next = setStatus(p.data, p.newValue as Status);
          if (next === p.data) return false;
          useStore.getState().changeRows('status', [{ file: p.data.file, unit: p.data, next }]);
          return true;
        },
      },
      {
        colId: 'qa',
        headerName: t('grid.col.qa'),
        headerTooltip: t('help.grid.col.qa'),
        width: 80,
        valueGetter: (p) => (p.data ? qaOf(p.data.file, p.data.key).length : 0),
        cellRenderer: QaCell,
        tips: { cell: (u) => (qaOf(u.file, u.key).length > 0 ? { content: <QaTipBody unit={u} />, variant: 'rich' } : undefined) },
        filter: false,
      },
      {
        colId: 'change',
        headerName: t('grid.col.change'),
        headerTooltip: t('help.grid.col.change'),
        width: 118,
        valueGetter: (p) => (p.data ? changeLabel(t, p.data) : ''),
        tips: {
          cell: (u) => {
            const was = renamedFrom(u);
            if (was !== undefined) return { content: t('grid.wasKey', { key: was }) };
            return u.prevSource ? { content: <FullText text={u.prevSource} /> } : undefined;
          },
        },
        cellClass: 'text-xs text-slate-600',
      },
    ];
  }, [t, n, qaOf, config, withFile, hasDrafts, coverage]);
}

/** The name of a column in the Columns menu. */
export function columnName(t: T, id: string): string {
  if (id.startsWith('ref:')) return t('grid.toggle.ref', { id: id.slice(4) });
  if (id.startsWith('base:')) return t('grid.toggle.base', { name: id.slice(5) });
  if (id === 'mt:deepl') return t('grid.toggle.deepl');
  return t(`grid.toggle.${id}`);
}

/** Columns that cannot be hidden: the text being translated. */
const ALWAYS = new Set(['target']);
const LEGACY_HIDDEN = 'tw.hiddenColumns';

function legacyHidden(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(LEGACY_HIDDEN) ?? '[]');
    return isStringList(v) ? v : [];
  } catch {
    return [];
  }
}

/** Hidden columns of one view, remembered per project (the project's folder path). */
export function useHiddenColumns(project: string, view: ColumnView, byDefault: string[] = []) {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set(loadPref(project, `columns.${view}`, view === 'translate' ? legacyHidden() : byDefault, isStringList)));
  const toggle = (id: string) => {
    if (ALWAYS.has(id)) return;
    const next = new Set(hidden);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setHidden(next);
    savePref(project, `columns.${view}`, [...next]);
  };
  return { hidden, toggle };
}

/** Columns whose text can wrap (not the status chip or the Quality counts). */
const NO_WRAP = new Set(['status', 'qa', 'finding']);
export const canWrap = (id: string) => !NO_WRAP.has(id);

/** The columns for AG Grid: hidden ones marked, wrapped ones with automatic row height (M8 item 4). */
export function withLayout(cols: UnitCol[], hidden: ReadonlySet<string>, wrap: WrapPref): ColDef<Unit>[] {
  return gridColumns(
    cols.map((c) => {
      const id = c.colId!;
      const wrapped = canWrap(id) && (wrap.all || wrap.cols.includes(id));
      // AG Grid measures automatic heights only for the rows it renders, so large files stay fast.
      return { ...c, hide: hidden.has(id), wrapText: wrapped, autoHeight: wrapped };
    }),
  );
}

/** Checkboxes for showing, hiding and wrapping columns, at a button or where a header was right-clicked. */
export function ColumnsMenu({
  columns,
  hidden,
  onToggle,
  view,
  at,
  onClose,
}: {
  columns: ColDef<Unit>[];
  hidden: ReadonlySet<string>;
  onToggle: (id: string) => void;
  view: GridView;
  at: { x: number; y: number };
  onClose: () => void;
}) {
  const { t } = useI18n();
  const wrap = useUi((s) => s.wrap[view]);
  const setWrapAll = useUi((s) => s.setWrapAll);
  const toggleWrap = useUi((s) => s.toggleWrapColumn);
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | undefined>();
  useLayoutEffect(() => {
    if (box.current) setPos(placeMenu(at, { width: box.current.offsetWidth, height: box.current.offsetHeight }, { width: window.innerWidth, height: window.innerHeight }));
  }, [at]);
  useEffect(() => {
    const onDown = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && onClose();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    box.current?.querySelector('input')?.focus();
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  return (
    <div
      ref={box}
      role="dialog"
      aria-label={t('columns.title')}
      style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden' }}
      className="fixed z-50 max-h-[calc(100vh-16px)] w-72 overflow-y-auto rounded-lg bg-white p-2 text-sm shadow-lg ring-1 ring-slate-200"
    >
      <Tip text={t('help.columns.wrapAll')} block>
        <label className="mb-1 flex items-center gap-2 rounded border-b border-slate-100 px-1 pb-1.5">
          <input type="checkbox" checked={wrap.all} onChange={(e) => setWrapAll(view, e.target.checked)} />
          {t('columns.wrapAll')}
        </label>
      </Tip>
      <div className="flex items-center px-1 pb-1 text-[11px] font-medium uppercase tracking-wide text-slate-500">
        <span className="flex-1">{t('columns.title')}</span>
        <span>{t('columns.wrap')}</span>
      </div>
      {columns.map((c) => {
        const id = c.colId!;
        return (
          <div key={id} className="flex items-center gap-2">
            <Tip text={ALWAYS.has(id) ? t('help.columns.always') : t('help.grid.toggleColumn', { name: columnName(t, id) })} block>
              <label className={`flex flex-1 items-center gap-2 rounded px-1 py-0.5 ${ALWAYS.has(id) ? 'text-slate-400' : 'hover:bg-slate-50'}`}>
                <input type="checkbox" checked={!hidden.has(id)} disabled={ALWAYS.has(id)} onChange={() => onToggle(id)} />
                {id === 'target' ? t('grid.toggle.target') : columnName(t, id)}
              </label>
            </Tip>
            {canWrap(id) && (
              <Tip text={t('help.columns.wrap', { name: columnName(t, id) })}>
                <input
                  type="checkbox"
                  aria-label={t('columns.wrapColumn', { name: columnName(t, id) })}
                  checked={wrap.all || wrap.cols.includes(id)}
                  disabled={wrap.all}
                  onChange={() => toggleWrap(view, id)}
                  className="mr-2"
                />
              </Tip>
            )}
          </div>
        );
      })}
      <p className="px-1 pt-1 text-[11px] text-slate-500">{t('columns.note')}</p>
    </div>
  );
}

/** The Columns button of a grid's toolbar; the same menu opens on a header right-click. It says how many columns are hidden. */
export function ColumnsButton({ onOpen, hidden = 0 }: { onOpen: (at: { x: number; y: number }) => void; hidden?: number }) {
  const { t } = useI18n();
  return (
    <Tip text={t('help.columns.button')} quiet={hidden === 0}>
      <button
        type="button"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          onOpen({ x: r.left, y: r.bottom + 4 });
        }}
        className="rounded-md bg-white px-2 py-1 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50"
      >
        {hidden > 0 ? t('columns.buttonHidden', { count: hidden }) : t('columns.button')}
      </button>
    </Tip>
  );
}
