// Find and replace across the project (§8). Two ways to get the pairs:
//  - "Find word forms" (M2d): type one word, list every word in the target text that shares its
//    stem, tick the forms that belong, type a replacement for each (suggestions are offered);
//  - "Pairs" (M2c): type find = replace pairs by hand.
// Both go through the same preview, apply, log and undo in core. No language-specific rules.
import {
  applyReplace,
  type ApplyResult,
  defaultStemLength,
  discoverForms,
  findHits,
  type Hit,
  parsePairs,
  type Project,
  readReplaceLog,
  type ReplaceLogEntry,
  type ReplaceOptions,
  type ReplacePair,
  type ReplaceScope,
  STATUSES,
  type Status,
  suggestReplacement,
  undoReplace,
  type WordForm,
} from '@tw/core';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useStore } from '../store.ts';
import { GameText } from './cells.tsx';
import { shortName } from './FileList.tsx';

const SHOWN = 400;
const SEARCHABLE: Status[] = STATUSES.filter((s) => s !== 'untranslated');

interface FormRow {
  form: string;
  /** Undefined for a form added by hand (not found by the stem). */
  info?: WordForm;
  ticked: boolean;
  replacement: string;
}

const input = 'rounded-md border border-slate-300 px-2 py-1 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100';

export function ReplacePanel({ project, currentFile, onClose }: { project: Project; currentFile: string | undefined; onClose: () => void }) {
  const { fs, flush, reload } = useStore();
  const [mode, setMode] = useState<'forms' | 'pairs'>('forms');
  // Word forms (M2d)
  const [word, setWord] = useState('');
  const [stemLength, setStemLength] = useState<number | undefined>();
  const [replacementWord, setReplacementWord] = useState('');
  const [rows, setRows] = useState<FormRow[] | undefined>();
  const [stem, setStem] = useState('');
  const [manualFind, setManualFind] = useState('');
  const [manualReplace, setManualReplace] = useState('');
  // Pairs (M2c)
  const [pairsText, setPairsText] = useState('');
  // Shared
  const [matchCase, setMatchCase] = useState(false);
  const [where, setWhere] = useState<'all' | 'file' | 'path'>('all');
  const [pathFilter, setPathFilter] = useState('');
  const [statuses, setStatuses] = useState<Set<Status>>(new Set(SEARCHABLE));
  const [pairs, setPairs] = useState<ReplacePair[]>([]);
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
  const current = () => useStore.getState().project ?? project;

  const effectiveStem = stemLength ?? defaultStemLength(word.trim());

  const listForms = async () => {
    setError(undefined);
    setHits(undefined);
    const w = word.trim();
    if (w === '') return setError('Type a word first, for example "chief".');
    await flush();
    const d = discoverForms(current(), w, { stemLength: effectiveStem, scope });
    setStem(d.stem);
    const typed = w.toLocaleLowerCase();
    setRows(
      d.forms.map((info) => ({
        form: info.form,
        info,
        // Forms that start with the typed word are ticked to begin with; the user unticks false
        // positives (chiefdom for chief) and ticks shorter stem matches that belong.
        ticked: info.form.startsWith(typed),
        replacement: suggestReplacement(w, replacementWord.trim(), info.form),
      })),
    );
  };

  const fillSuggestions = () => {
    if (!rows) return;
    const w = word.trim();
    setRows(rows.map((r) => (r.replacement === '' ? { ...r, replacement: suggestReplacement(w, replacementWord.trim(), r.form) } : r)));
  };

  const addManual = () => {
    const f = manualFind.trim();
    if (f === '') return;
    if (rows?.some((r) => r.form === f.toLocaleLowerCase())) return setError(`"${f}" is already in the list.`);
    setRows([...(rows ?? []), { form: f, ticked: true, replacement: manualReplace.trim() }]);
    setManualFind('');
    setManualReplace('');
  };

  const pairsFromForms = (): ReplacePair[] => {
    const ticked = (rows ?? []).filter((r) => r.ticked);
    if (ticked.length === 0) throw new Error('Tick at least one form.');
    const missing = ticked.filter((r) => r.replacement.trim() === '');
    if (missing.length > 0) throw new Error(`Type a replacement for: ${missing.map((r) => r.form).join(', ')}.`);
    // parsePairs validates (markup in a find, duplicates); build the same text it reads.
    return parsePairs(ticked.map((r) => `${r.form} = ${r.replacement.trim()}`).join('\n'));
  };

  const preview = async () => {
    setError(undefined);
    setResult(undefined);
    setUndoNote(undefined);
    try {
      const p = mode === 'forms' ? pairsFromForms() : parsePairs(pairsText);
      if (p.length === 0) throw new Error('Write at least one pair, such as "chief = warlord".');
      await flush();
      const found = findHits(current(), p, options, scope);
      setPairs(p);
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
      const chosen = hits.filter((h) => selected.has(h.id));
      const r = await applyReplace(fs, current(), chosen, { pairs, options, scope });
      setResult(r);
      setHits(undefined);
      setRows(undefined);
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
      const u = await undoReplace(fs, current(), id);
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

  const toggleHit = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };
  const setRow = (i: number, patch: Partial<FormRow>) => setRows(rows!.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const files = hits ? new Set(hits.map((h) => h.file)).size : 0;
  const shown = hits ? (showAll ? hits : hits.slice(0, SHOWN)) : [];
  const tickedCount = rows?.filter((r) => r.ticked).length ?? 0;

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-2">
        <h2 className="text-sm font-semibold text-slate-900">Find and replace in targets</h2>
        <div role="tablist" aria-label="How to choose the words" className="flex rounded-md ring-1 ring-slate-300">
          {(
            [
              ['forms', 'Find word forms'],
              ['pairs', 'Pairs'],
            ] as const
          ).map(([m, label]) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => {
                setMode(m);
                setHits(undefined);
                setError(undefined);
              }}
              className={`px-2.5 py-1 text-xs font-medium first:rounded-l-md last:rounded-r-md ${mode === m ? 'bg-slate-800 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'}`}
            >
              {label}
            </button>
          ))}
        </div>
        <button type="button" onClick={onClose} className="ml-auto text-sm text-slate-600 underline">
          Back to the grid
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 text-sm">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          {mode === 'forms' ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-end gap-3">
                <label className="block">
                  <span className="text-xs font-medium text-slate-700">Word</span>
                  <input
                    value={word}
                    onChange={(e) => {
                      setWord(e.target.value);
                      setStemLength(undefined);
                    }}
                    onKeyDown={(e) => e.key === 'Enter' && void listForms()}
                    placeholder="chief"
                    aria-label="Word"
                    className={`mt-1 block w-44 ${input}`}
                  />
                </label>
                <div>
                  <span className="text-xs font-medium text-slate-700">Stem</span>
                  <div className="mt-1 flex items-center gap-1">
                    <button
                      type="button"
                      aria-label="Shorter stem"
                      disabled={effectiveStem <= 1}
                      onClick={() => setStemLength(Math.max(1, effectiveStem - 1))}
                      className="h-7 w-7 rounded-md ring-1 ring-slate-300 disabled:opacity-40"
                    >
                      −
                    </button>
                    <code className="min-w-16 rounded bg-slate-100 px-2 py-1 text-center text-[13px]" aria-live="polite" aria-label="Stem">
                      {[...word.trim()].slice(0, effectiveStem).join('') || '—'}
                    </code>
                    <button
                      type="button"
                      aria-label="Longer stem"
                      disabled={effectiveStem >= [...word.trim()].length}
                      onClick={() => setStemLength(Math.min([...word.trim()].length, effectiveStem + 1))}
                      className="h-7 w-7 rounded-md ring-1 ring-slate-300 disabled:opacity-40"
                    >
                      +
                    </button>
                  </div>
                </div>
                <label className="block">
                  <span className="text-xs font-medium text-slate-700">Replacement for the word</span>
                  <input
                    value={replacementWord}
                    onChange={(e) => setReplacementWord(e.target.value)}
                    placeholder="warlord"
                    aria-label="Replacement for the word"
                    className={`mt-1 block w-44 ${input}`}
                  />
                </label>
                <button type="button" onClick={() => void listForms()} className="rounded-md bg-slate-800 px-3 py-1.5 text-sm font-medium text-white shadow-sm hover:bg-slate-900">
                  List forms
                </button>
              </div>
              <p className="text-[11px] text-slate-500">
                Lists every word in the target text that starts with the stem. Tick the forms that belong to the word and give each a replacement; forms with no shared stem can be
                added by hand. No dictionary is used, so check every form.
              </p>
            </div>
          ) : (
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Pairs, one per line: every word form you want replaced</span>
              <textarea
                value={pairsText}
                onChange={(e) => setPairsText(e.target.value)}
                rows={6}
                spellCheck={false}
                placeholder={"chief = warlord\nchiefs = warlords\nchief's = warlord's"}
                aria-label="Replacement pairs"
                className={`mt-1 w-full font-mono text-[13px] ${input}`}
              />
              <span className="text-[11px] text-slate-500">Whole words only. The case of each hit is kept (chief → warlord, Chief → Warlord, CHIEF → WARLORD). Keys and markup are never changed.</span>
            </label>
          )}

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
                  placeholder="e.g. units"
                  className="w-32 rounded-md border border-slate-300 px-2 py-0.5 text-xs"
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
            {mode === 'pairs' && (
              <button type="button" onClick={() => void preview()} className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white shadow-sm hover:bg-blue-700">
                Preview
              </button>
            )}
          </div>
        </div>

        {mode === 'forms' && rows && (
          <section className="mt-4" aria-label="Word forms">
            <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 pb-2">
              <p className="text-sm text-slate-800">
                <b>{rows.filter((r) => r.info).length}</b> forms start with <code className="rounded bg-slate-100 px-1">{stem}</code> · <b>{tickedCount}</b> ticked
              </p>
              <button type="button" className="text-xs underline" onClick={fillSuggestions} disabled={replacementWord.trim() === ''}>
                Fill empty replacements from “{replacementWord.trim() || '…'}”
              </button>
              <button
                type="button"
                onClick={() => void preview()}
                className="ml-auto rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white shadow-sm hover:bg-blue-700 disabled:opacity-50"
                disabled={tickedCount === 0}
              >
                Preview {tickedCount} forms
              </button>
            </div>
            {rows.length === 0 ? (
              <p className="py-3 text-sm text-slate-500">No word in the searched rows starts with “{stem}”. Try a shorter stem.</p>
            ) : (
              <table className="mt-1 w-full text-[13px]">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-slate-500">
                    <th className="w-8 py-1" scope="col">
                      <span className="sr-only">Ticked</span>
                    </th>
                    <th className="py-1" scope="col">Form</th>
                    <th className="py-1 text-right" scope="col">Hits</th>
                    <th className="py-1 pl-3" scope="col">Replacement</th>
                    <th className="py-1 pl-3" scope="col">Example</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((r, i) => (
                    <tr key={r.form} className={r.ticked ? '' : 'text-slate-400'}>
                      <td className="py-1">
                        <input type="checkbox" checked={r.ticked} onChange={(e) => setRow(i, { ticked: e.target.checked })} aria-label={`Tick ${r.form}`} />
                      </td>
                      <td className="py-1">
                        <span className="font-medium">{r.form}</span>
                        {r.info && Object.keys(r.info.variants).length > 1 && (
                          <span className="ml-1 text-[11px] text-slate-500">({Object.keys(r.info.variants).join(', ')})</span>
                        )}
                        {!r.info && <span className="ml-1 text-[11px] text-slate-500">(added by hand)</span>}
                      </td>
                      <td className="py-1 text-right tabular-nums" title={r.info ? `${r.info.rows} rows` : undefined}>
                        {r.info?.count ?? '–'}
                      </td>
                      <td className="py-1 pl-3">
                        <input
                          value={r.replacement}
                          onChange={(e) => setRow(i, { replacement: e.target.value })}
                          aria-label={`Replacement for ${r.form}`}
                          className="w-40 rounded border border-slate-300 px-1.5 py-0.5 text-[13px]"
                        />
                      </td>
                      <td className="max-w-0 truncate py-1 pl-3 text-slate-600" title={r.info?.examples.map((x) => `${x.before}${x.match}${x.after}`).join('\n')}>
                        {r.info?.examples[0] && (
                          <>
                            <GameText text={r.info.examples[0].before} />
                            <mark className="rounded-sm bg-amber-100 px-px text-slate-900">{r.info.examples[0].match}</mark>
                            <GameText text={r.info.examples[0].after} />
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-600">Add a form by hand:</span>
              <input value={manualFind} onChange={(e) => setManualFind(e.target.value)} placeholder="form" aria-label="Form to add" className="w-32 rounded border border-slate-300 px-1.5 py-0.5" />
              <span>→</span>
              <input
                value={manualReplace}
                onChange={(e) => setManualReplace(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addManual()}
                placeholder="replacement"
                aria-label="Replacement for the added form"
                className="w-32 rounded border border-slate-300 px-1.5 py-0.5"
              />
              <button type="button" onClick={addManual} className="rounded bg-white px-2 py-0.5 ring-1 ring-slate-300">
                Add
              </button>
            </div>
          </section>
        )}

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
                Preview: <b>{hits.length}</b> hits in {files} files · <b>{selected.size}</b> selected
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
                      <input type="checkbox" className="mt-1" checked={selected.has(h.id)} onChange={() => toggleHit(h.id)} />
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
