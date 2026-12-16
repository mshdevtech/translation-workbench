// One column configuration for every grid of rows (M7 item 2): the file grid, the Global queue's
// row list and the QA view. Reference and base columns come from project.yaml, so every grid shows
// the same languages. Hidden columns are remembered per project and per view, and can be changed
// from the Columns button or by right-clicking a column header.
import { editTarget, FIXABLE_RULES, fixRule, type ProjectConfig, qaKey, setStatus, type Status, type Unit } from '@tw/core';
import type { ColDef, ITooltipParams } from 'ag-grid-community';
import { useEffect, useMemo, useRef, useState } from 'react';
import { type Params, Tip, useI18n } from '../i18n/index.tsx';
import { isStringList, loadPref, savePref } from '../logic/prefs.ts';
import { useStore } from '../store.ts';
import { QaCell, SourceCell, StatusCell, TargetCell, TextCell } from './cells.tsx';
import { renamedFrom } from './DiffPanel.tsx';
import { isFuzzyFlag } from './filters.ts';
import { shortName } from './FileList.tsx';

type T = (key: string, params?: Params) => string;
export type ColumnView = 'translate' | 'queue' | 'qa';

const MANUAL_STATUSES: Status[] = ['edited', 'reviewed', 'needs-review'];

function changeLabel(t: T, u: Unit): string {
  const fz = u.flags.find(isFuzzyFlag);
  if (fz) {
    const label = fz.includes(':') ? t('change.fuzzyPct', { pct: Math.floor(Number(fz.slice(6)) * 100) }) : t('change.fuzzy');
    return u.flags.includes('numbers-differ') ? `${label} #` : label;
  }
  if (u.flags.includes('choose')) return t('change.choose');
  if (u.flags.includes('keep-as-is')) return t('change.keep');
  if (renamedFrom(u) !== undefined) return t('change.renamed');
  if (u.flags.includes('source-whitespace')) return t('change.whitespace');
  if (u.flags.includes('source-changed')) return t('change.outside');
  if (u.prevSource !== '') return t('change.changed');
  return '';
}

/** Hover on the Quality cell (item 6): rule, severity, what is wrong, and the fix when there is a safe one. */
export function QaTooltip(props: ITooltipParams<Unit>) {
  const { t, m } = useI18n();
  const unit = props.data;
  const issues = useStore((s) => (unit ? s.qa?.issues.get(qaKey(unit.file, unit.key)) : undefined));
  const ctx = useStore((s) => s.qa?.ctx);
  if (!unit || !issues || issues.length === 0) return null;
  let fixes = 0;
  return (
    <div role="tooltip" className="max-w-md space-y-2 rounded-md bg-white p-3 text-xs text-slate-800 shadow-lg ring-1 ring-slate-200">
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
  /** Called for every committed edit, with the row's file. */
  onEdit: (file: string) => void;
}

/** The columns of a grid of rows; every grid builds them here. */
export function useUnitColumns(o: ColumnOptions): ColDef<Unit>[] {
  const { t } = useI18n();
  const qaOf = useStore((s) => s.qaOf);
  const { config, withFile, hasDrafts, onEdit } = o;
  return useMemo(() => {
    const textCol = (id: string, header: string, help: string, get: (u: Unit) => string | undefined, renderer = TextCell): ColDef<Unit> => ({
      colId: id,
      headerName: header,
      headerTooltip: help,
      valueGetter: (p) => (p.data ? (get(p.data) ?? '') : ''),
      cellRenderer: renderer,
      tooltipValueGetter: (p) => p.value as string,
      flex: 1,
      minWidth: 160,
    });
    return [
      ...(withFile
        ? [{ colId: 'file', headerName: t('queue.col.file'), headerTooltip: t('help.queue.col.file'), field: 'file', cellRenderer: FileCell, width: 170 } satisfies ColDef<Unit>]
        : []),
      { colId: 'key', field: 'key', headerName: t('grid.col.key'), headerTooltip: t('help.grid.col.key'), width: 150, tooltipField: 'key', cellClass: 'font-mono text-[11px] text-slate-500' },
      textCol('source', t('grid.col.source', { lang: config.languages.source }), t('help.grid.col.source'), (u) => u.source, SourceCell),
      ...config.languages.reference.map((r) => textCol(`ref:${r.id}`, t('grid.col.ref', { id: r.id, lang: r.lang }), t('help.grid.col.ref', { id: r.id }), (u) => u.refs[r.id])),
      ...config.bases.map((b) => textCol(`base:${b.name}`, t('grid.col.base', { name: b.name }), t('help.grid.col.base', { name: b.name }), (u) => u.bases[b.name])),
      ...(hasDrafts ? [textCol('mt:deepl', t('grid.col.deepl'), t('help.grid.col.deepl'), (u) => u.mt.deepl)] : []),
      {
        colId: 'target',
        field: 'target',
        headerName: t('grid.col.target', { lang: config.languages.target }),
        headerTooltip: t('help.grid.col.target'),
        editable: true,
        cellRenderer: TargetCell,
        cellClass: 'cursor-text',
        cellEditor: 'agLargeTextCellEditor',
        cellEditorPopup: true,
        cellEditorParams: { maxLength: 100_000, rows: 6, cols: 60 },
        // Marked dirty from the value setter: it runs for every committed value, including a commit
        // during teardown, when AG Grid no longer sends cellValueChanged (found in the M2 check).
        valueSetter: (p) => {
          const next = editTarget(p.data, String(p.newValue ?? ''));
          if (next === p.data) return false;
          Object.assign(p.data, next);
          const file = p.data.file;
          queueMicrotask(() => onEdit(file));
          return true;
        },
        tooltipValueGetter: (p) => (p.value as string) || p.data?.source,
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
        editable: (p) => (p.data?.target ?? '') !== '',
        getQuickFilterText: (p) => t(`status.${p.value as Status}`),
        cellEditor: 'agSelectCellEditor',
        cellEditorParams: (p: { data?: Unit }) => ({
          values: [...new Set([p.data?.status, ...MANUAL_STATUSES].filter((s): s is Status => s !== undefined && s !== 'untranslated'))],
          formatValue: (v: Status) => t(`status.${v}`),
        }),
        valueSetter: (p) => {
          const next = setStatus(p.data, p.newValue as Status);
          if (next === p.data) return false;
          Object.assign(p.data, next);
          const file = p.data.file;
          queueMicrotask(() => onEdit(file));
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
        tooltipValueGetter: (p) => (p.data && qaOf(p.data.file, p.data.key).length > 0 ? 'qa' : undefined),
        tooltipComponent: QaTooltip,
        filter: false,
      },
      {
        colId: 'change',
        headerName: t('grid.col.change'),
        headerTooltip: t('help.grid.col.change'),
        width: 118,
        valueGetter: (p) => (p.data ? changeLabel(t, p.data) : ''),
        tooltipValueGetter: (p) => (p.data && renamedFrom(p.data) ? t('grid.wasKey', { key: renamedFrom(p.data)! }) : (p.data?.prevSource ?? '')),
        cellClass: 'text-xs text-slate-600',
      },
    ];
  }, [t, qaOf, config, withFile, hasDrafts, onEdit]);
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
export function useHiddenColumns(project: string, view: ColumnView) {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set(loadPref(project, `columns.${view}`, view === 'translate' ? legacyHidden() : [], isStringList)));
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

export const withHidden = (cols: ColDef<Unit>[], hidden: ReadonlySet<string>) => cols.map((c) => ({ ...c, hide: hidden.has(c.colId!) }));

/** Checkboxes for showing and hiding columns, at a button or where a header was right-clicked. */
export function ColumnsMenu({
  columns,
  hidden,
  onToggle,
  at,
  onClose,
}: {
  columns: ColDef<Unit>[];
  hidden: ReadonlySet<string>;
  onToggle: (id: string) => void;
  at: { x: number; y: number };
  onClose: () => void;
}) {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null);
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
  const left = Math.min(at.x, window.innerWidth - 240);
  return (
    <div
      ref={box}
      role="dialog"
      aria-label={t('columns.title')}
      style={{ left, top: at.y }}
      className="fixed z-50 w-56 rounded-lg bg-white p-2 text-sm shadow-lg ring-1 ring-slate-200"
    >
      <p className="px-1 pb-1 text-[11px] font-medium uppercase tracking-wide text-slate-500">{t('columns.title')}</p>
      {columns.map((c) => {
        const id = c.colId!;
        return (
          <Tip key={id} text={ALWAYS.has(id) ? t('help.columns.always') : t('help.grid.toggleColumn', { name: columnName(t, id) })} block>
            <label className={`flex items-center gap-2 rounded px-1 py-0.5 ${ALWAYS.has(id) ? 'text-slate-400' : 'hover:bg-slate-50'}`}>
              <input type="checkbox" checked={!hidden.has(id)} disabled={ALWAYS.has(id)} onChange={() => onToggle(id)} />
              {id === 'target' ? t('grid.toggle.target') : columnName(t, id)}
            </label>
          </Tip>
        );
      })}
      <p className="px-1 pt-1 text-[11px] text-slate-500">{t('columns.note')}</p>
    </div>
  );
}

/** The Columns button of a grid's toolbar; the same menu opens on a header right-click. */
export function ColumnsButton({ onOpen }: { onOpen: (at: { x: number; y: number }) => void }) {
  const { t } = useI18n();
  return (
    <Tip text={t('help.columns.button')}>
      <button
        type="button"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          onOpen({ x: r.left, y: r.bottom + 4 });
        }}
        className="rounded-md bg-white px-2 py-1 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50"
      >
        {t('columns.button')}
      </button>
    </Tip>
  );
}
