// The file list of the Translate view (§8 "Navigation and layout", M7 items 3 and 8): the files of
// one kind (text tables or Lua scripts), by default only those that need work, with search,
// a filter, and done/total per file. Files with no text rows (0/0) only show when asked for.
import type { ProjectFile } from '@tw/core';
import { useEffect, useMemo, useRef } from 'react';
import { PanelHelp, Tip, useI18n } from '../i18n/index.tsx';
import { FILE_FILTERS, FILE_KINDS, type FileFilter, fileStats, fileToTranslate, filterFiles, kindCounts, kindOf, progressOf } from '../logic/files.ts';
import { useStore } from '../store.ts';
import { useUi } from '../ui.ts';

/** "text/db/names.loc.tsv" → "names", with the folder shown dimmed when it is not text/db. */
export function shortName(path: string): { name: string; dir: string } {
  const m = /^(.*\/)?([^/]+?)(\.loc\.tsv|\.[^./]+)?$/.exec(path);
  const dir = (m?.[1] ?? '').replace(/\/$/, '');
  return { name: m?.[2] ?? path, dir: dir === 'text/db' ? '' : dir };
}

export function Progress({ done, total }: { done: number; total: number }) {
  const pct = total === 0 ? 100 : (100 * done) / total;
  return (
    <div className="h-1 w-full overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
    </div>
  );
}

/** Text tables | Lua scripts, with the number of files that hold text (item 8). */
export function KindSwitch({ files }: { files: readonly ProjectFile[] }) {
  const { t, n } = useI18n();
  const kind = useUi((s) => s.kind);
  const setKind = useUi((s) => s.setKind);
  const counts = useMemo(() => kindCounts(files), [files]);
  return (
    <div role="radiogroup" aria-label={t('files.kindLabel')} className="flex rounded-md bg-slate-200/70 p-0.5 text-xs">
      {FILE_KINDS.map((k) => (
        <Tip key={k} text={t(`help.files.kind.${k}`)} block>
          <button
            type="button"
            role="radio"
            aria-checked={kind === k}
            disabled={counts[k] === 0 && kind !== k}
            onClick={() => setKind(k)}
            className={`w-full rounded px-2 py-1 font-medium disabled:opacity-40 ${kind === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
          >
            {t(`files.kind.${k}`)} <span className="tabular-nums text-slate-500">{n(counts[k])}</span>
          </button>
        </Tip>
      ))}
    </div>
  );
}

export function FileList({ files }: { files: ProjectFile[] }) {
  const { t, n } = useI18n();
  const width = useUi((s) => s.widths.files);
  const selected = useStore((s) => s.selected);
  const select = useStore((s) => s.select);
  const dirty = useStore((s) => s.dirty);
  const qaOf = useStore((s) => s.qaOf);
  const qa = useStore((s) => s.qa);
  const version = useStore((s) => s.version); // re-count after edits
  const { kind, fileFilter, showEmpty, fileSearch, setFileFilter, setShowEmpty, setFileSearch, setRowFilter } = useUi();

  const stats = useMemo(() => {
    const cache = new Map(files.map((f) => [f, fileStats(f, (u) => qaOf(f.path, u.key))]));
    return (f: ProjectFile) => cache.get(f)!;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files, version, qa, qaOf]);
  const ofKind = useMemo(() => files.filter((f) => kindOf(f) === kind && f.units.length > 0), [files, kind]);
  const shown = useMemo(() => filterFiles(files, { kind, filter: fileFilter, showEmpty, search: fileSearch }, stats), [files, kind, fileFilter, showEmpty, fileSearch, stats]);

  // The open file stays in the list even when the filter leaves it out (a row opened from another view).
  const listed = useMemo(() => {
    const kept = new Set(shown);
    return ofKind.some((f) => f.path === selected && !kept.has(f)) ? files.filter((f) => kept.has(f) || f.path === selected) : shown;
  }, [files, ofKind, shown, selected]);
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => void listRef.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' }), [selected]);

  const perFilter = useMemo(
    () => Object.fromEntries(FILE_FILTERS.map((filter) => [filter, filterFiles(files, { kind, filter, showEmpty: false, search: '' }, stats).length])) as Record<FileFilter, number>,
    [files, kind, stats],
  );

  // Switching the kind opens a file of that kind (the grid always shows the chosen file).
  useEffect(() => {
    const cur = files.find((f) => f.path === selected);
    if (cur && kindOf(cur) === kind) return;
    const first = shown[0] ?? ofKind[0];
    if (first) select(first.path);
    if (fileFilter === 'untranslated') setRowFilter(shown[0] ? 'untranslated' : 'all');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);

  return (
    <aside style={{ width }} className="flex h-full min-h-0 shrink-0 flex-col border-r border-slate-200 bg-slate-50" aria-label={t('files.title')}>
      <div className="space-y-2 border-b border-slate-200 p-2">
        <div className="flex items-center gap-1.5">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-600">{t('files.title')}</h2>
          <PanelHelp text={t('help.files.panel')} label={t('common.whatIsThis')} />
        </div>
        <KindSwitch files={files} />
        <Tip text={t('help.files.filter')} block>
          <input
            value={fileSearch}
            onChange={(e) => setFileSearch(e.target.value)}
            placeholder={t('files.filterPlaceholder', { count: ofKind.length })}
            aria-label={t('files.filterLabel')}
            className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
          />
        </Tip>
        <div className="flex items-center gap-2">
          <Tip text={t(`help.files.show.${fileFilter}`)} block>
            <select
              value={fileFilter}
              onChange={(e) => {
                const next = e.target.value as FileFilter;
                setFileFilter(next);
                const open = next === 'untranslated' ? fileToTranslate(files, kind, selected) : undefined;
                if (open !== undefined && open !== selected) select(open);
              }}
              aria-label={t('files.showLabel')}
              className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            >
              {FILE_FILTERS.map((f) => (
                <option key={f} value={f}>
                  {t('grid.filterOption', { name: t(`files.show.${f}`), count: n(perFilter[f]) })}
                </option>
              ))}
            </select>
          </Tip>
          {fileFilter === 'all' && (
            <Tip text={t('help.files.showEmpty')} align="end">
              <label className="flex shrink-0 items-center gap-1 text-[11px] text-slate-600">
                <input type="checkbox" checked={showEmpty} onChange={(e) => setShowEmpty(e.target.checked)} />
                {t('files.showEmpty')}
              </label>
            </Tip>
          )}
        </div>
        <p className="text-[11px] text-slate-500" role="status">
          {t('files.showing', { shown: n(shown.length), total: n(ofKind.length) })}
        </p>
      </div>
      {shown.length === 0 && <p className="p-3 text-xs text-slate-500">{fileFilter === 'untranslated' ? t('files.noneUntranslated') : fileFilter === 'needs-work' ? t('files.noneNeedWork') : t('files.none')}</p>}
      <ul ref={listRef} className="min-h-0 flex-1 overflow-y-auto py-1" aria-label={t('files.listLabel')}>
        {listed.map((f) => {
          const { total, translated, kept } = progressOf(f);
          const st = stats(f);
          const { name, dir } = shortName(f.path);
          const active = f.path === selected;
          return (
            <li key={f.path}>
              <Tip text={t('help.files.item', { path: f.path, translated, total, kept, review: st.review, flagged: st.flagged, untranslated: st.untranslated })} block whenTruncated>
                <button
                  type="button"
                  onClick={() => {
                    select(f.path);
                    if (fileFilter === 'untranslated') setRowFilter('untranslated');
                  }}
                  aria-current={active ? 'true' : undefined}
                  className={`block w-full px-3 py-1.5 text-left ${active ? 'bg-blue-50' : 'hover:bg-slate-100'}`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className={`truncate text-[13px] ${active ? 'font-medium text-blue-800' : 'text-slate-800'}`}>
                      {dir && <span className="text-slate-400">{dir}/</span>}
                      {name}
                      {dirty.has(f.path) && (
                        <span className="ml-1 text-amber-500" aria-label={t('files.unsaved')}>
                          •
                        </span>
                      )}
                    </span>
                    <span className="flex shrink-0 items-center gap-1 font-mono text-[11px] tabular-nums text-slate-500">
                      {st.untranslated > 0 && (
                        <span className="rounded-full bg-slate-200 px-1.5 text-slate-700" aria-label={t('files.untranslatedCount', { count: st.untranslated })}>
                          {n(st.untranslated)}
                        </span>
                      )}
                      {st.review > 0 && (
                        <span className="rounded-full bg-rose-100 px-1.5 text-rose-700" aria-label={t('files.reviewCount', { count: st.review })}>
                          {n(st.review)}
                        </span>
                      )}
                      {st.flagged > 0 && (
                        <span className="rounded-full bg-amber-100 px-1.5 text-amber-800" aria-label={t('files.flaggedCount', { count: st.flagged })}>
                          {n(st.flagged)}
                        </span>
                      )}
                      {n(translated)}/{n(total)}
                      {kept > 0 && (
                        <span className="rounded-full bg-white px-1.5 text-slate-500 ring-1 ring-inset ring-slate-300" aria-label={t('header.kept', { count: kept })}>
                          {t('files.kept', { count: kept })}
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="mt-1">
                    <Progress done={translated} total={total} />
                  </div>
                </button>
              </Tip>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
