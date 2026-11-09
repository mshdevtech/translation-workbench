import { fileProgress, type ProjectFile } from '@tw/core';
import { useMemo, useState } from 'react';
import { Tip, useI18n } from '../i18n/index.tsx';
import { useStore } from '../store.ts';

/** "text/db/names.loc.tsv" → "names", with the folder shown dimmed when it is not text/db. */
export function shortName(path: string): { name: string; dir: string } {
  const m = /^(.*\/)?([^/]+?)(\.loc\.tsv|\.[^./]+)?$/.exec(path);
  const dir = (m?.[1] ?? '').replace(/\/$/, '');
  return { name: m?.[2] ?? path, dir: dir === 'text/db' ? '' : dir };
}

export function Progress({ done, total }: { done: number; total: number }) {
  const pct = total === 0 ? 0 : (100 * done) / total;
  return (
    <div className="h-1 w-full overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
    </div>
  );
}

export function FileList({ files }: { files: ProjectFile[] }) {
  const { t, n } = useI18n();
  const selected = useStore((s) => s.selected);
  const select = useStore((s) => s.select);
  const dirty = useStore((s) => s.dirty);
  useStore((s) => s.version); // re-render progress after edits
  const [filter, setFilter] = useState('');

  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return f ? files.filter((x) => x.path.toLowerCase().includes(f)) : files;
  }, [files, filter]);

  return (
    <aside className="flex h-full min-h-0 w-72 shrink-0 flex-col border-r border-slate-200 bg-slate-50">
      <div className="border-b border-slate-200 p-2">
        <Tip text={t('help.files.filter')} block>
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={t('files.filterPlaceholder', { count: files.length })}
            aria-label={t('files.filterLabel')}
            className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
          />
        </Tip>
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto py-1" aria-label={t('files.listLabel')}>
        {shown.map((f) => {
          const { total, translated } = fileProgress(f);
          const review = f.units.filter((u) => u.status === 'needs-review').length;
          const { name, dir } = shortName(f.path);
          const active = f.path === selected;
          return (
            <li key={f.path}>
              <Tip text={t('help.files.item', { path: f.path, translated, total, review })} block>
                <button
                  type="button"
                  onClick={() => select(f.path)}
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
                    <span className="flex shrink-0 items-center gap-1.5 font-mono text-[11px] tabular-nums text-slate-500">
                      {review > 0 && <span className="rounded-full bg-rose-100 px-1.5 text-rose-700">{n(review)}</span>}
                      {n(translated)}/{n(total)}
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
