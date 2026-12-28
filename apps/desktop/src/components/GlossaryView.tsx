// The glossary (§8): the terms of glossary.tsv, which are added, changed and deleted here. Every
// change is written at once and the QA rule is counted again. A deleted term can be put back.
import { type CoreMessage, type GlossaryEntry, messageOf, type Project } from '@tw/core';
import type { ColDef } from 'ag-grid-community';
import { AgGridReact } from 'ag-grid-react';
import { useMemo, useRef, useState } from 'react';
import { PanelHelp, Rich, Tip, useI18n } from '../i18n/index.tsx';
import { useStore } from '../store.ts';
import { agLocaleText } from './agLocale.ts';
import { gridTheme } from './gridTheme.ts';

const FIELDS = ['source', 'target', 'note'] as const;
type Draft = Pick<GlossaryEntry, (typeof FIELDS)[number]>;
const EMPTY: Draft = { source: '', target: '', note: '' };

export function GlossaryView({ project }: { project: Project }) {
  const { t, m, lang } = useI18n();
  const edit = useStore((s) => s.editGlossary);
  useStore((s) => s.version);
  const localeText = useMemo(() => agLocaleText(t), [t]);
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [error, setError] = useState<CoreMessage | undefined>();
  const [deleted, setDeleted] = useState<Draft | undefined>();
  const first = useRef<HTMLInputElement>(null);
  // One change at a time: the next one needs the line numbers the last one left.
  const busy = useRef(false);
  const change = async (what: Parameters<typeof edit>[0]): Promise<boolean> => {
    if (busy.current) return false;
    busy.current = true;
    setError(undefined);
    try {
      await edit(what);
      return true;
    } catch (e) {
      setError(messageOf(e));
      return false;
    } finally {
      busy.current = false;
    }
  };
  const ready = draft.source.trim() !== '' && draft.target.trim() !== '';
  const add = async () => {
    if (!ready || !(await change({ entry: draft }))) return;
    setDraft(EMPTY);
    first.current?.focus();
  };
  const remove = useRef<(e: GlossaryEntry) => void>(() => {});
  remove.current = (e) => void change({ remove: e.line }).then((ok) => ok && setDeleted({ source: e.source, target: e.target, note: e.note }));

  const columns = useMemo(
    (): ColDef<GlossaryEntry>[] => [
      ...FIELDS.map(
        (field): ColDef<GlossaryEntry> => ({
          field,
          headerName: t(`glossaryView.col.${field}`),
          headerTooltip: t(`help.glossaryView.col.${field}`),
          flex: field === 'note' ? 2 : 1,
          editable: true,
          // The file decides: the cell shows the new text once it is written.
          valueSetter: (p) => {
            const value = String(p.newValue ?? '');
            if (value !== p.data[field]) void change({ line: p.data.line, entry: { source: p.data.source, target: p.data.target, note: p.data.note, [field]: value } });
            return false;
          },
        }),
      ),
      {
        colId: 'delete',
        headerName: t('glossaryView.delete'),
        headerTooltip: t('help.glossaryView.delete'),
        width: 110,
        flex: 0,
        sortable: false,
        filter: false,
        cellRenderer: DeleteCell,
        cellRendererParams: { onDelete: (e: GlossaryEntry) => remove.current(e) },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t],
  );

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-2">
        <h2 className="text-sm font-semibold text-slate-900">{t('glossaryView.title')}</h2>
        <PanelHelp text={t('help.glossaryView.panel')} label={t('common.whatIsThis')} />
        <Tip text={t('help.glossaryView.search')}>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('glossaryView.searchPlaceholder')}
            aria-label={t('glossaryView.searchLabel')}
            className="w-64 rounded-md border border-slate-300 px-2.5 py-1 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
          />
        </Tip>
        <span className="text-xs text-slate-500" role="status">
          {t('glossaryView.count', { count: project.glossary.length })}
        </span>
      </div>
      <form
        className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2"
        aria-label={t('glossaryView.addLabel')}
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        {FIELDS.map((field) => (
          <div key={field} className={field === 'note' ? 'min-w-40 flex-[2]' : 'min-w-40 flex-1'}>
            <Tip block text={t(`help.glossaryView.col.${field}`)}>
              <input
                ref={field === 'source' ? first : undefined}
                value={draft[field]}
                onChange={(e) => setDraft({ ...draft, [field]: e.target.value })}
                placeholder={t(`glossaryView.col.${field}`)}
                aria-label={t(`glossaryView.col.${field}`)}
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
            </Tip>
          </div>
        ))}
        <Tip text={t('help.glossaryView.add')} align="end">
          <button type="submit" disabled={!ready} className="rounded-md bg-blue-600 px-3 py-1 text-sm font-medium text-white shadow-sm hover:bg-blue-700 disabled:opacity-50">
            {t('glossaryView.add')}
          </button>
        </Tip>
      </form>
      {error && (
        <p role="alert" className="bg-rose-50 px-4 py-1.5 text-xs text-rose-800">
          {m(error)}
        </p>
      )}
      {deleted && (
        <p role="status" className="flex items-center gap-3 bg-emerald-50 px-4 py-1.5 text-xs text-emerald-900">
          {t('glossaryView.deleted', { term: deleted.source })}
          <Tip text={t('help.glossaryView.restore')}>
            <button type="button" className="font-medium underline" onClick={() => void change({ entry: deleted }).then((ok) => ok && setDeleted(undefined))}>
              {t('glossaryView.restore')}
            </button>
          </Tip>
        </p>
      )}
      {project.glossary.length === 0 ? (
        <p className="p-6 text-sm text-slate-600">
          <Rich text={t('glossaryView.empty')} />
        </p>
      ) : (
        <div className="min-h-0 flex-1">
          <AgGridReact<GlossaryEntry>
            key={`glossary-${lang}`}
            theme={gridTheme}
            localeText={localeText}
            rowData={project.glossary}
            getRowId={(p) => p.data.source.toLocaleLowerCase()}
            quickFilterText={search}
            defaultColDef={{ resizable: true, sortable: true, filter: true, flex: 1 }}
            columnDefs={columns}
            stopEditingWhenCellsLoseFocus
          />
        </div>
      )}
    </div>
  );
}

function DeleteCell({ data, onDelete }: { data?: GlossaryEntry; onDelete: (e: GlossaryEntry) => void }) {
  const { t } = useI18n();
  if (!data) return null;
  return (
    <Tip text={t('help.glossaryView.delete')} align="end">
      <button type="button" onClick={() => onDelete(data)} className="text-xs text-rose-700 underline">
        {t('glossaryView.delete')}
      </button>
    </Tip>
  );
}
