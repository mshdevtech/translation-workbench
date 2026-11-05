// Find and replace across the project (§8, M2c). Core does the matching, applying, logging and
// undo; this panel collects the pairs and scope, shows the preview, and calls core.
import {
  applyReplace,
  type ApplyResult,
  findHits,
  type Hit,
  parsePairs,
  type Project,
  readReplaceLog,
  type ReplaceLogEntry,
  type ReplaceOptions,
  type ReplaceScope,
  STATUSES,
  type Status,
  undoReplace,
} from '@tw/core';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useStore } from '../store.ts';
import { GameText } from './cells.tsx';
import { shortName } from './FileList.tsx';

const SHOWN = 400;
const SEARCHABLE: Status[] = STATUSES.filter((s) => s !== 'untranslated');

export function ReplacePanel({ project, currentFile, onClose }: { project: Project; currentFile: string | undefined; onClose: () => void }) {
  const { fs, flush, reload } = useStore();
  const [pairsText, setPairsText] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [where, setWhere] = useState<'all' | 'file' | 'path'>('all');
  const [pathFilter, setPathFilter] = useState('');
  const [statuses, setStatuses] = useState<Set<Status>>(new Set(SEARCHABLE));
  const [hits, setHits] = useState<Hit[] | undefined>();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ApplyResult | undefined>();
  const [history, setHistory] = useState<ReplaceLogEntry[]>([]);
  const [undoNote, setUndoNote] = useState<string | undefined>();

  const refreshHistory = useCallback(async () => {
    if (fs) setHistory((await readReplaceLog(fs)).reverse().slice(0, 10));
  }, [fs]);
  useEffect(() => void refreshHistory(), [refreshHistory]);

  const scope = useMemo((): ReplaceScope => {
    const s: ReplaceScope = {};
    if (where === 'file' && currentFile) s.files = [currentFile];
    if (where === 'path') s.files = project.files.map((f) => f.path).filter((p) => p.toLowerCase().includes(pathFilter.trim().toLowerCase()));
    if (statuses.size < SEARCHABLE.length) s.statuses = [...statuses];
    return s;
  }, [where, currentFile, pathFilter, statuses, project]);
  const options: ReplaceOptions = { matchCase };

  const preview = async () => {
    setError(undefined);
    setResult(undefined);
    setUndoNote(undefined);
    try {
      const pairs = parsePairs(pairsText);
      if (pairs.length === 0) throw new Error('Write at least one pair, such as "вождь = ватажок".');
      await flush();
      const found = findHits(useStore.getState().project ?? project, pairs, options, scope);
      setHits(found);
      setSelected(new Set(found.map((h) => h.id)));
      setShowAll(false);
    } catch (e) {
      setError((e as Error).message);
      setHits(undefined);
    }
  };

  const apply = async () => {
    if (!fs || !hits) return;
    setBusy(true);
    try {
      const pairs = parsePairs(pairsText);
      const chosen = hits.filter((h) => selected.has(h.id));
      const r = await applyReplace(fs, useStore.getState().project ?? project, chosen, { pairs, options, scope });
      setResult(r);
      setHits(undefined);
      await reload();
      await refreshHistory();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const undo = async (id: string) => {
    if (!fs) return;
    setBusy(true);
    try {
      await flush();
      const u = await undoReplace(fs, useStore.getState().project ?? project, id);
      await reload();
      await refreshHistory();
      setResult(undefined);
      setUndoNote(
        `Undone: ${u.restoredFiles} work files restored byte for byte` +
          (u.revertedRows ? `, ${u.revertedRows} rows reverted one by one` : '') +
          (u.conflicts.length ? `; ${u.conflicts.length} rows edited after the replace were kept (${u.conflicts.map((c) => c.key).slice(0, 3).join(', ')}${u.conflicts.length > 3 ? '…' : ''})` : '') +
          '.',
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  const files = hits ? new Set(hits.map((h) => h.file)).size : 0;
  const shown = hits ? (showAll ? hits : hits.slice(0, SHOWN)) : [];

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-2">
        <h2 className="text-sm font-semibold text-slate-900">Find and replace in targets</h2>
        <button type="button" onClick={onClose} className="ml-auto text-sm text-slate-600 underline">
          Back to the grid
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 text-sm">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <label className="block">
            <span className="text-xs font-medium text-slate-700">Pairs, one per line: every word form you want replaced</span>
            <textarea
              value={pairsText}
              onChange={(e) => setPairsText(e.target.value)}
              rows={7}
              spellCheck={false}
              placeholder={'вождь = ватажок\nвождя = ватажка\nвождю = ватажку'}
              aria-label="Replacement pairs"
              className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-[13px] outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
            <span className="text-[11px] text-slate-500">
              Whole words only. The case of each hit is kept (вождь → ватажок, Вождь → Ватажок, ВОЖДЬ → ВАТАЖОК). Keys and markup are never changed.
            </span>
          </label>
          <div className="space-y-3">
            <fieldset>
              <legend className="text-xs font-medium text-slate-700">Search in</legend>
              <div className="mt-1 flex flex-wrap items-center gap-3 text-xs">
                <label className="flex items-center gap-1.5">
                  <input type="radio" name="where" checked={where === 'all'} onChange={() => setWhere('all')} /> All files
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="radio" name="where" checked={where === 'file'} onChange={() => setWhere('file')} disabled={!currentFile} /> This file
                  {currentFile && <span className="text-slate-500">({shortName(currentFile).name})</span>}
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="radio" name="where" checked={where === 'path'} onChange={() => setWhere('path')} /> Files whose path contains
                </label>
                <input
                  value={pathFilter}
                  onChange={(e) => {
                    setPathFilter(e.target.value);
                    setWhere('path');
                  }}
                  aria-label="Path filter"
                  placeholder="e.g. mkscript"
                  className="w-36 rounded-md border border-slate-300 px-2 py-0.5 text-xs"
                />
              </div>
            </fieldset>
            <fieldset>
              <legend className="text-xs font-medium text-slate-700">Rows with status</legend>
              <div className="mt-1 flex flex-wrap gap-3 text-xs">
                {SEARCHABLE.map((s) => (
                  <label key={s} className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={statuses.has(s)}
                      onChange={() => {
                        const next = new Set(statuses);
                        if (next.has(s)) next.delete(s);
                        else next.add(s);
                        setStatuses(next);
                      }}
                    />
                    {s}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="flex items-center gap-1.5 text-xs">
              <input type="checkbox" checked={matchCase} onChange={(e) => setMatchCase(e.target.checked)} />
              Match case exactly (and insert the replacement as typed)
            </label>
            <div className="flex gap-2">
              <button type="button" onClick={() => void preview()} className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white shadow-sm hover:bg-blue-700">
                Preview
              </button>
            </div>
          </div>
        </div>

        {error && (
          <p role="alert" className="mt-3 rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-800 ring-1 ring-rose-200">
            {error}
          </p>
        )}
        {result && (
          <div role="status" className="mt-3 flex flex-wrap items-center gap-3 rounded-md bg-emerald-50 px-3 py-2 text-xs text-emerald-900 ring-1 ring-emerald-200">
            <span>
              Replaced {result.applied} hits in {result.rows} rows of {result.files} files. Changed rows are flagged <code>bulk-replace</code>; reviewed rows are now edited.
              {result.skipped.length > 0 && ` ${result.skipped.length} rows changed since the preview and were skipped.`}
            </span>
            <button type="button" disabled={busy} onClick={() => void undo(result.id)} className="rounded-md bg-white px-2 py-0.5 font-medium ring-1 ring-emerald-300">
              Undo
            </button>
          </div>
        )}
        {undoNote && (
          <p role="status" className="mt-3 rounded-md bg-sky-50 px-3 py-2 text-xs text-sky-900 ring-1 ring-sky-200">
            {undoNote}
          </p>
        )}

        {hits && (
          <section className="mt-4" aria-label="Preview">
            <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 pb-2">
              <p className="text-sm text-slate-800">
                <b>{hits.length}</b> hits in {files} files · <b>{selected.size}</b> selected
              </p>
              <button type="button" className="text-xs underline" onClick={() => setSelected(new Set(hits.map((h) => h.id)))}>
                Select all
              </button>
              <button type="button" className="text-xs underline" onClick={() => setSelected(new Set())}>
                Select none
              </button>
              <button
                type="button"
                disabled={busy || selected.size === 0}
                onClick={() => void apply()}
                className="ml-auto rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
              >
                {busy ? 'Applying…' : `Apply ${selected.size} replacements`}
              </button>
            </div>
            {hits.length === 0 ? (
              <p className="py-3 text-sm text-slate-500">No hits.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {shown.map((h) => (
                  <li key={h.id}>
                    <label className="flex cursor-pointer items-start gap-2 py-1.5">
                      <input type="checkbox" className="mt-1" checked={selected.has(h.id)} onChange={() => toggle(h.id)} />
                      <span className="w-48 shrink-0 truncate font-mono text-[11px] text-slate-500" title={`${h.file} · ${h.key}`}>
                        {shortName(h.file).name} · {h.key}
                      </span>
                      <span className="min-w-0 flex-1 text-[13px] leading-relaxed">
                        <GameText text={h.before} className="text-slate-600" />
                        <del className="mx-px rounded-sm bg-rose-100 text-rose-800">{h.match}</del>
                        <ins className="mx-px rounded-sm bg-emerald-100 text-emerald-800 no-underline">{h.replacement}</ins>
                        <GameText text={h.after} className="text-slate-600" />
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            {!showAll && hits.length > SHOWN && (
              <button type="button" className="mt-2 text-xs underline" onClick={() => setShowAll(true)}>
                Show all {hits.length} hits (the selection already covers them)
              </button>
            )}
          </section>
        )}

        {history.length > 0 && (
          <section className="mt-6" aria-label="Replace history">
            <h3 className="text-xs font-medium uppercase tracking-wide text-slate-500">History (.cache/replace/log.jsonl)</h3>
            <ul className="mt-1 divide-y divide-slate-100 text-xs">
              {history.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center gap-3 py-1.5">
                  <span className="text-slate-500">{new Date(e.at).toLocaleString()}</span>
                  <span className="min-w-0 flex-1 truncate">
                    {e.pairs.map((p) => `${p.find} → ${p.replace}`).join(', ')}: {e.applied} hits, {e.rows} rows
                  </span>
                  {e.undone ? (
                    <span className="text-slate-400">undone</span>
                  ) : (
                    <button type="button" disabled={busy} onClick={() => void undo(e.id)} className="rounded bg-white px-2 py-0.5 ring-1 ring-slate-300">
                      Undo
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
