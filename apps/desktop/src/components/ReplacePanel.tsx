// Find and replace across the project (§8). Two ways to get the pairs:
//  - "Find word forms" (M2d): type one word, list every word in the target text that shares its
//    stem, tick the forms that belong, type a replacement for each (suggestions are offered);
//  - "Pairs" (M2c): type find = replace pairs by hand.
// Both go through the same preview, apply, log and undo in core. No language-specific rules.
import {
  applyReplace,
  type ApplyResult,
  CoreError,
  type CoreMessage,
  type CounterpartPlaces,
  defaultStemLength,
  discoverForms,
  findHits,
  inflectLike,
  packFor,
  type Hit,
  messageOf,
  parsePairs,
  renderingCandidates,
  samePlace,
  type Project,
  readReplaceLog,
  type ReplaceLogEntry,
  type ReplaceOptions,
  type ReplacePair,
  type ReplaceScope,
  STATUSES,
  type Status,
  type Unit,
  suggestReplacement,
  undoReplace,
  type UndoResult,
  type WordForm,
} from '@tw/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PanelHelp, Rich, Tip, useI18n } from '../i18n/index.tsx';
import { isBool, loadPref, savePref } from '../logic/prefs.ts';
import { useStore } from '../store.ts';
import { GameText, OriginalLine, ReferenceLines, useGlossary } from './cells.tsx';
import { shortName } from './FileList.tsx';
import { rowId } from './UnitGrid.tsx';
import { useCounterparts, type WordInRow } from './useCounterparts.ts';

const SHOWN = 400;
const SEARCHABLE: Status[] = STATUSES.filter((s) => s !== 'untranslated');

interface FormRow {
  form: string;
  /** Undefined for a form added by hand (not found by the stem). */
  info?: WordForm;
  ticked: boolean;
  replacement: string;
}

/** A message the panel shows; the code is translated as core.<code>. The English text is for developers. */
const fail = (code: string, params: Record<string, string | number> = {}): never => {
  throw new CoreError(code, params, code);
};

/**
 * A glossary target as the replacement word: first letter in lower case, because a glossary lists
 * terms in their dictionary form ("Warlord"), and the replace keeps the case of each hit
 * (warlord, Warlord, WARLORD). Typed by the user, it is used as is.
 */
const asWord = (term: string | undefined) => (term ? term.charAt(0).toLocaleLowerCase() + term.slice(1) : '');

/** The line with the count and the button of a long list stays in view while the list scrolls. */
const bar = 'sticky -top-3 z-10 flex flex-wrap items-center gap-3 border-b border-slate-200 bg-white py-2';

const input = 'rounded-md border border-slate-300 px-2 py-1 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100';

export function ReplacePanel({ project, currentFile, onClose }: { project: Project; currentFile: string | undefined; onClose: () => void }) {
  const { t, n, m, date } = useI18n();
  const { fs, flush, reload } = useStore();
  const [mode, setMode] = useState<'forms' | 'pairs' | 'glossary'>('forms');
  // Glossary-driven replace (M4): an entry; the replace is limited to rows whose source has its term.
  const glossary = useGlossary();
  const [entryIndex, setEntryIndex] = useState(0);
  const entry = mode === 'glossary' ? glossary?.entries[entryIndex] : undefined;
  // Word forms (M2d)
  const [word, setWord] = useState('');
  const [stemLength, setStemLength] = useState<number | undefined>();
  const [replacementWord, setReplacementWord] = useState('');
  const [rows, setRows] = useState<FormRow[] | undefined>();
  const [stem, setStem] = useState('');
  /** Also the words that only begin like it. */
  const [wide, setWide] = useState(() => loadPref('', 'replace.wide', false, isBool));
  const showWide = (on: boolean) => {
    setWide(on);
    savePref('', 'replace.wide', on);
  };
  const inflection = useMemo(() => packFor(project.config.languages.target, project.style)?.inflection, [project]);
  /** The replacement word in the same form: as the project writes it, else put together. */
  const suggester = (from: string) => {
    const to = replacementWord.trim();
    if (!inflection || to === '') return (form: string) => suggestReplacement(from, to, form);
    const known = discoverForms(current(), to, { inflection, maxExamples: 0 }).forms.filter((f) => f.sure).map((f) => f.form);
    return (form: string) => inflectLike(from, form, to, known, inflection);
  };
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
  const [error, setError] = useState<CoreMessage | undefined>();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ApplyResult | undefined>();
  const [history, setHistory] = useState<ReplaceLogEntry[]>([]);
  const [undone, setUndone] = useState<UndoResult | undefined>();

  const refreshHistory = useCallback(async () => {
    if (fs) setHistory((await readReplaceLog(fs)).reverse().slice(0, 10));
  }, [fs]);
  useEffect(() => void refreshHistory(), [refreshHistory]);

  const scope = useMemo((): ReplaceScope => {
    const s: ReplaceScope = {};
    if (where === 'file' && currentFile) s.files = [currentFile];
    if (where === 'path') s.files = project.files.map((f) => f.path).filter((p) => p.toLowerCase().includes(pathFilter.trim().toLowerCase()));
    if (statuses.size < SEARCHABLE.length) s.statuses = [...statuses];
    if (entry) {
      s.sourceTerm = entry.source;
      const refs = glossary?.refsOf(entry);
      if (refs) s.termRefs = refs;
    }
    return s;
  }, [where, currentFile, pathFilter, statuses, project, entry, glossary]);

  // Rows with the glossary term in the source, those without its target, and likely renderings.
  const termStats = useMemo(() => {
    if (!entry || !glossary) return undefined;
    let rows = 0;
    let missing = 0;
    for (const f of project.files) {
      for (const u of f.units) {
        if (u.target === '' || !glossary.sourceHas(entry, u)) continue;
        rows++;
        if (!glossary.hasTarget(entry, u.target)) missing++;
      }
    }
    return { rows, missing, candidates: renderingCandidates(project, glossary, entry, 6) };
  }, [entry, glossary, project]);
  const pickEntry = (i: number) => {
    setEntryIndex(i);
    setReplacementWord(asWord(glossary?.entries[i]?.target));
    setWord('');
    setStemLength(undefined);
    setRows(undefined);
    setHits(undefined);
  };
  const options: ReplaceOptions = { matchCase };
  const current = () => useStore.getState().project ?? project;

  const effectiveStem = stemLength ?? defaultStemLength(word.trim());

  const listForms = async () => {
    setError(undefined);
    setHits(undefined);
    const w = word.trim();
    if (w === '') return setError(messageOf(new CoreError('ui.replace.typeWord', { example: t('replace.wordPlaceholder') }, 'type a word first')));
    await flush();
    const d = discoverForms(current(), w, { stemLength: effectiveStem, scope, inflection });
    setStem(d.stem);
    const suggest = suggester(w);
    setRows(
      d.forms.map((info) => ({
        form: info.form,
        info,
        // The forms of the word itself are ticked to begin with, not its relatives (chiefdom for
        // chief); the user ticks what else belongs.
        ticked: info.sure,
        replacement: suggest(info.form),
      })),
    );
  };

  const fillSuggestions = () => {
    if (!rows) return;
    const suggest = suggester(word.trim());
    setRows(rows.map((r) => (r.replacement === '' ? { ...r, replacement: suggest(r.form) } : r)));
  };

  const addManual = () => {
    const f = manualFind.trim();
    if (f === '') return;
    if (rows?.some((r) => r.form === f.toLocaleLowerCase())) return setError({ code: 'ui.replace.alreadyListed', params: { form: f } });
    setRows([...(rows ?? []), { form: f, ticked: true, replacement: manualReplace.trim() }]);
    setManualFind('');
    setManualReplace('');
  };

  const pairsFromForms = (): ReplacePair[] => {
    const ticked = (rows ?? []).filter((r) => r.ticked);
    if (ticked.length === 0) fail('ui.replace.tickForm');
    const missing = ticked.filter((r) => r.replacement.trim() === '');
    if (missing.length > 0) fail('ui.replace.missingReplacement', { forms: missing.map((r) => r.form).join(', ') });
    // parsePairs validates (markup in a find, duplicates); build the same text it reads.
    return parsePairs(ticked.map((r) => `${r.form} = ${r.replacement.trim()}`).join('\n'));
  };

  const preview = async () => {
    setError(undefined);
    setResult(undefined);
    setUndone(undefined);
    try {
      const p = mode !== 'pairs' ? pairsFromForms() : parsePairs(pairsText);
      if (p.length === 0) fail('ui.replace.noPairs', { example: t('replace.pairExample') });
      await flush();
      const found = findHits(current(), p, options, scope);
      setPairs(p);
      setHits(found);
      setSelected(new Set(found.map((h) => h.id)));
      setShowAll(false);
    } catch (e) {
      setError(messageOf(e));
      setHits(undefined);
    }
  };

  const apply = async () => {
    if (!fs || !hits) return;
    setBusy(true);
    try {
      const chosen = hits.filter((h) => selected.has(h.id));
      await useStore.getState().guard('replace', new Set(chosen.map((h) => `${h.file}\u0000${h.key}`)).size);
      const r = await applyReplace(fs, current(), chosen, { pairs, options, scope });
      setResult(r);
      setHits(undefined);
      setRows(undefined);
      await reload();
      await refreshHistory();
    } catch (e) {
      setError(messageOf(e));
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
      setUndone(u);
    } catch (e) {
      setError(messageOf(e));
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
  const setRow = (form: string, patch: Partial<FormRow>) => setRows(rows!.map((r) => (r.form === form ? { ...r, ...patch } : r)));
  // The ticked forms first, both groups in the order they were found: an unticked one goes back to its place.
  // A ticked form is always shown, so nothing is replaced unseen.
  const ordered = useMemo(() => [...(rows ?? []).filter((r) => r.ticked), ...(rows ?? []).filter((r) => !r.ticked && (wide || !r.info || r.info.sure))], [rows, wide]);
  const others = (rows ?? []).filter((r) => r.info && !r.info.sure).length;
  // What was asked for comes into view: the forms, or the preview that takes their place.
  const panel = useRef<HTMLDivElement>(null);
  const formsList = useRef<HTMLElement>(null);
  const previewList = useRef<HTMLElement>(null);
  const listedAs = !hits && rows ? stem : undefined;
  useEffect(() => {
    const box = panel.current;
    const list = (hits ? previewList : formsList).current;
    // Only this panel moves: scrollIntoView would move the whole window too.
    if (box && list) box.scrollTop += list.getBoundingClientRect().top - box.getBoundingClientRect().top;
  }, [hits, listedAs]);

  const files = hits ? new Set(hits.map((h) => h.file)).size : 0;
  const shown = useMemo(() => (hits ? (showAll ? hits : hits.slice(0, SHOWN)) : []), [hits, showAll]);
  // Hits and examples name their row; the preview shows its original and references too.
  const listing = !!hits || !!rows;
  const units = useMemo(() => {
    const out = new Map<string, Unit>();
    if (listing) for (const f of project.files) for (const u of f.units) out.set(rowId(u), u);
    return out;
  }, [project, listing]);
  const unitOf = (row: { file: string; key: string }) => units.get(rowId(row));
  // The words these ones stand for are marked in the original and the references. Typing a
  // replacement changes the list of forms but not the forms, so nothing is looked up again.
  const formKey = ordered.map((r) => r.form).toSorted().join('\n');
  const forms = useMemo(() => formKey.split('\n').filter((f) => f !== ''), [formKey]);
  const examples = useMemo(
    () =>
      ordered.flatMap((r): WordInRow[] => {
        const x = r.info?.examples[0];
        const unit = x && units.get(rowId(x));
        if (!x || !unit) return [];
        const start = Math.max(0, unit.target.indexOf(x.before + x.match + x.after)) + x.before.length;
        return [{ id: r.form, unit, word: x.match, at: start / Math.max(1, unit.target.length) }];
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [formKey, units],
  );
  const hitRows = useMemo(
    () =>
      shown.flatMap((h): WordInRow[] => {
        const unit = units.get(rowId(h));
        return unit ? [{ id: h.id, unit, word: h.match, at: h.start / Math.max(1, h.target.length) }] : [];
      }),
    [shown, units],
  );
  const finds = useMemo(() => pairs.map((p) => p.find), [pairs]);
  const inExamples = useCounterparts(project, forms, examples);
  const inHits = useCounterparts(project, finds, hitRows);
  const textsAbove = (row: { file: string; key: string }, places: CounterpartPlaces | undefined, before: string, match: string) => {
    const unit = unitOf(row);
    if (!unit) return null;
    const start = Math.max(0, unit.target.indexOf(before + match)) + before.length;
    const at = (text: string) => samePlace(unit.target, { start, end: start + match.length }, text);
    return (
      <>
        <OriginalLine text={unit.source} place={{ marks: places?.source ?? [], at: at(unit.source) }} />
        <ReferenceLines refs={unit.refs} place={(id, text) => ({ marks: places?.refs[id] ?? [], at: at(text) })} />
      </>
    );
  };
  const tickedCount = rows?.filter((r) => r.ticked).length ?? 0;
  const conflictKeys = undone ? undone.conflicts.map((c) => c.key).slice(0, 3).join(', ') + (undone.conflicts.length > 3 ? '…' : '') : '';

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-2">
        <h2 className="text-sm font-semibold text-slate-900">{t('replace.title')}</h2>
        <PanelHelp text={t('help.replace.panel')} label={t('common.whatIsThis')} />
        <div role="tablist" aria-label={t('replace.modeLabel')} className="flex rounded-md ring-1 ring-slate-300">
          {(['forms', 'pairs', 'glossary'] as const).map((md) => (
            <Tip key={md} text={t(`help.replace.mode.${md}`)}>
              <button
                type="button"
                role="tab"
                aria-selected={mode === md}
                onClick={() => {
                  setMode(md);
                  setHits(undefined);
                  setError(undefined);
                  setRows(undefined);
                  if (md === 'glossary') setReplacementWord(asWord(glossary?.entries[entryIndex]?.target));
                }}
                className={`px-2.5 py-1 text-xs font-medium ${md === 'forms' ? 'rounded-l-md' : md === 'glossary' ? 'rounded-r-md' : ''} ${mode === md ? 'bg-slate-800 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'}`}
              >
                {t(`replace.mode.${md}`)}
              </button>
            </Tip>
          ))}
        </div>
        <span className="ml-auto">
          <Tip text={t('help.common.backToGrid')} align="end">
            <button type="button" onClick={onClose} className="text-sm text-slate-600 underline">
              {t('common.backToGrid')}
            </button>
          </Tip>
        </span>
      </div>
      <div ref={panel} className="min-h-0 flex-1 overflow-y-auto px-4 py-3 text-sm">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          {mode !== 'pairs' ? (
            <div className="space-y-2">
              {mode === 'glossary' &&
                (!glossary || glossary.entries.length === 0 ? (
                  <p className="text-xs text-slate-500">{t('replace.glossary.none')}</p>
                ) : (
                  <div className="space-y-1.5 rounded-md bg-slate-50 p-2 ring-1 ring-slate-200">
                    <label className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-slate-700">
                      {t('replace.glossary.entry')}
                      <Tip text={t('help.replace.glossary.entry')}>
                        <select
                          value={entryIndex}
                          onChange={(e) => pickEntry(Number(e.target.value))}
                          className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm font-normal"
                        >
                          {glossary.entries.map((g, i) => (
                            <option key={g.line} value={i}>
                              {t('replace.glossary.option', { source: g.lang ? `${g.source} (${g.lang})` : g.source, target: g.target })}
                            </option>
                          ))}
                        </select>
                      </Tip>
                    </label>
                    {termStats && (
                      <p className="text-xs text-slate-600">
                        <Rich text={t('replace.glossary.stats', { count: termStats.rows, missing: termStats.missing, term: entry?.source ?? '' })} />
                      </p>
                    )}
                    {termStats && termStats.candidates.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="text-slate-600">{t('replace.glossary.candidates')}</span>
                        {termStats.candidates.map((c) => (
                          <Tip key={c.word} text={t('help.replace.glossary.candidate', { count: c.rows })}>
                            <button
                              type="button"
                              onClick={() => {
                                setWord(c.word);
                                setStemLength(undefined);
                              }}
                              className="rounded bg-white px-1.5 py-0.5 ring-1 ring-slate-300 hover:bg-slate-100"
                            >
                              {c.word}
                            </button>
                          </Tip>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              <div className="flex flex-wrap items-end gap-3">
                <label className="block">
                  <span className="text-xs font-medium text-slate-700">{t('replace.word')}</span>
                  <Tip text={t('help.replace.word')} block>
                    <input
                      value={word}
                      onChange={(e) => {
                        setWord(e.target.value);
                        setStemLength(undefined);
                      }}
                      onKeyDown={(e) => e.key === 'Enter' && void listForms()}
                      placeholder={t('replace.wordPlaceholder')}
                      aria-label={t('replace.word')}
                      className={`mt-1 block w-44 ${input}`}
                    />
                  </Tip>
                </label>
                {wide && (
                <div>
                  <span className="text-xs font-medium text-slate-700">{t('replace.stem')}</span>
                  <div className="mt-1 flex items-center gap-1">
                    <Tip text={t('help.replace.shorterStem')}>
                      <button
                        type="button"
                        aria-label={t('replace.shorterStem')}
                        disabled={effectiveStem <= 1}
                        onClick={() => setStemLength(Math.max(1, effectiveStem - 1))}
                        className="h-7 w-7 rounded-md ring-1 ring-slate-300 disabled:opacity-40"
                      >
                        −
                      </button>
                    </Tip>
                    <code className="min-w-16 rounded bg-slate-100 px-2 py-1 text-center text-[13px]" aria-live="polite" aria-label={t('replace.stem')}>
                      {[...word.trim()].slice(0, effectiveStem).join('') || '—'}
                    </code>
                    <Tip text={t('help.replace.longerStem')}>
                      <button
                        type="button"
                        aria-label={t('replace.longerStem')}
                        disabled={effectiveStem >= [...word.trim()].length}
                        onClick={() => setStemLength(Math.min([...word.trim()].length, effectiveStem + 1))}
                        className="h-7 w-7 rounded-md ring-1 ring-slate-300 disabled:opacity-40"
                      >
                        +
                      </button>
                    </Tip>
                  </div>
                </div>
                )}
                <label className="block">
                  <span className="text-xs font-medium text-slate-700">{t('replace.replacementWord')}</span>
                  <Tip text={t('help.replace.replacementWord')} block>
                    <input
                      value={replacementWord}
                      onChange={(e) => setReplacementWord(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && void listForms()}
                      placeholder={t('replace.replacementPlaceholder')}
                      aria-label={t('replace.replacementWord')}
                      className={`mt-1 block w-44 ${input}`}
                    />
                  </Tip>
                </label>
                <Tip text={t('help.replace.listForms')}>
                  <button type="button" onClick={() => void listForms()} className="rounded-md bg-slate-800 px-3 py-1.5 text-sm font-medium text-white shadow-sm hover:bg-slate-900">
                    {t('replace.listForms')}
                  </button>
                </Tip>
              </div>
              <Tip text={t('help.replace.onlyForms')}>
                <label className="flex w-fit items-center gap-1.5 text-xs">
                  <input type="checkbox" checked={!wide} onChange={(e) => showWide(!e.target.checked)} />
                  {t('replace.onlyForms')}
                </label>
              </Tip>
              <p className="text-[11px] text-slate-500">{t(wide ? 'replace.formsNote' : 'replace.formsNoteSure')}</p>
            </div>
          ) : (
            <label className="block">
              <span className="text-xs font-medium text-slate-700">{t('replace.pairsLabel')}</span>
              <Tip text={t('help.replace.pairs')} block>
                <textarea
                  value={pairsText}
                  onChange={(e) => setPairsText(e.target.value)}
                  rows={6}
                  spellCheck={false}
                  placeholder={t('replace.pairsPlaceholder')}
                  aria-label={t('replace.pairsAria')}
                  className={`mt-1 w-full font-mono text-[13px] ${input}`}
                />
              </Tip>
              <span className="text-[11px] text-slate-500">{t('replace.pairsNote')}</span>
            </label>
          )}

          <div className="space-y-3">
            <fieldset>
              <legend className="text-xs font-medium text-slate-700">{t('replace.searchIn')}</legend>
              <div className="mt-1 flex flex-wrap items-center gap-3 text-xs">
                <Tip text={t('help.replace.where.all')}>
                  <label className="flex items-center gap-1.5">
                    <input type="radio" name="where" checked={where === 'all'} onChange={() => setWhere('all')} /> {t('replace.where.all')}
                  </label>
                </Tip>
                <Tip text={t('help.replace.where.file')}>
                  <label className="flex items-center gap-1.5">
                    <input type="radio" name="where" checked={where === 'file'} onChange={() => setWhere('file')} disabled={!currentFile} /> {t('replace.where.file')}
                    {currentFile && <span className="text-slate-500">{t('common.inParens', { text: shortName(currentFile).name })}</span>}
                  </label>
                </Tip>
                <Tip text={t('help.replace.where.path')}>
                  <label className="flex items-center gap-1.5">
                    <input type="radio" name="where" checked={where === 'path'} onChange={() => setWhere('path')} /> {t('replace.where.path')}
                  </label>
                </Tip>
                <Tip text={t('help.replace.pathFilter')}>
                  <input
                    value={pathFilter}
                    onChange={(e) => {
                      setPathFilter(e.target.value);
                      setWhere('path');
                    }}
                    aria-label={t('replace.pathFilter')}
                    placeholder={t('replace.pathPlaceholder')}
                    className="w-32 rounded-md border border-slate-300 px-2 py-0.5 text-xs"
                  />
                </Tip>
              </div>
            </fieldset>
            <fieldset>
              <legend className="text-xs font-medium text-slate-700">{t('replace.statuses')}</legend>
              <div className="mt-1 flex flex-wrap gap-3 text-xs">
                {SEARCHABLE.map((s) => (
                  <Tip key={s} text={t('help.replace.status', { status: t(`status.${s}`) })}>
                    <label className="flex items-center gap-1.5">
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
                      {t(`status.${s}`)}
                    </label>
                  </Tip>
                ))}
              </div>
            </fieldset>
            <Tip text={t('help.replace.matchCase')}>
              <label className="flex items-center gap-1.5 text-xs">
                <input type="checkbox" checked={matchCase} onChange={(e) => setMatchCase(e.target.checked)} />
                {t('replace.matchCase')}
              </label>
            </Tip>
            {mode === 'pairs' && (
              <div>
                <Tip text={t('help.replace.preview')}>
                  <button type="button" onClick={() => void preview()} className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white shadow-sm hover:bg-blue-700">
                    {t('replace.preview')}
                  </button>
                </Tip>
              </div>
            )}
          </div>
        </div>

        {mode !== 'pairs' && rows && !hits && (
          <section ref={formsList} className="mt-4" aria-label={t('replace.formsSection')}>
            <div className={bar}>
              <p className="text-sm text-slate-800">
                <Rich text={t(wide ? 'replace.formsFound' : 'replace.formsSure', { count: ordered.filter((r) => r.info).length, stem: wide ? stem : word.trim(), ticked: tickedCount })} />
              </p>
              <Tip text={t('help.replace.tickAll')}>
                <button type="button" className="text-xs underline disabled:opacity-40" disabled={tickedCount === ordered.length} onClick={() => setRows(rows.map((r) => (ordered.includes(r) ? { ...r, ticked: true } : r)))}>
                  {t('replace.selectAll')}
                </button>
              </Tip>
              <Tip text={t('help.replace.untickAll')}>
                <button type="button" className="text-xs underline disabled:opacity-40" disabled={tickedCount === 0} onClick={() => setRows(rows.map((r) => ({ ...r, ticked: false })))}>
                  {t('replace.selectNone')}
                </button>
              </Tip>
              <Tip text={t('help.replace.fillSuggestions')}>
                <button type="button" className="text-xs underline" onClick={fillSuggestions} disabled={replacementWord.trim() === ''}>
                  {t('replace.fillSuggestions', { word: replacementWord.trim() || '…' })}
                </button>
              </Tip>
              <span className="ml-auto">
                <Tip text={t('help.replace.previewForms')} align="end">
                  <button
                    type="button"
                    onClick={() => void preview()}
                    className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white shadow-sm hover:bg-blue-700 disabled:opacity-50"
                    disabled={tickedCount === 0}
                  >
                    {t('replace.previewForms', { count: tickedCount })}
                  </button>
                </Tip>
              </span>
            </div>
            {ordered.length === 0 ? (
              <p className="py-3 text-sm text-slate-500">{t('replace.noForms', { stem: wide ? stem : word.trim() })}</p>
            ) : (
              <table className="mt-1 w-full text-[13px]">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-slate-500">
                    <th className="w-8 py-1" scope="col">
                      <span className="sr-only">{t('replace.col.ticked')}</span>
                    </th>
                    {(['form', 'hits', 'replacement', 'example'] as const).map((c) => (
                      <th key={c} className={`py-1 ${c === 'hits' ? 'text-right' : c === 'form' ? '' : c === 'example' ? 'w-1/2 pl-3' : 'pl-3'}`} scope="col">
                        <Tip text={t(`help.replace.col.${c}`)} align={c === 'example' ? 'end' : 'start'}>
                          <span tabIndex={0}>{t(`replace.col.${c}`)}</span>
                        </Tip>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ordered.map((r, i) => (
                    <tr key={r.form} className={r.ticked ? '' : `text-slate-400 ${ordered[i - 1]?.ticked ? 'border-t-2 border-slate-300' : ''}`}>
                      <td className="py-1">
                        <Tip text={t('help.replace.tickForm')}>
                          <input type="checkbox" checked={r.ticked} onChange={(e) => setRow(r.form, { ticked: e.target.checked })} aria-label={t('replace.tickForm', { form: r.form })} />
                        </Tip>
                      </td>
                      <td className="py-1">
                        <span className="font-medium">{r.form}</span>
                        {r.info && Object.keys(r.info.variants).length > 1 && (
                          <span className="ml-1 text-[11px] text-slate-500">{t('common.inParens', { text: Object.keys(r.info.variants).join(', ') })}</span>
                        )}
                        {!r.info && <span className="ml-1 text-[11px] text-slate-500">{t('replace.addedByHand')}</span>}
                      </td>
                      <td className="py-1 text-right tabular-nums" title={r.info ? t('replace.inRows', { count: r.info.rows }) : undefined}>
                        {r.info ? n(r.info.count) : '–'}
                      </td>
                      <td className="py-1 pl-3">
                        <Tip text={t('help.replace.formReplacement')}>
                          <input
                            value={r.replacement}
                            onChange={(e) => setRow(r.form, { replacement: e.target.value })}
                            aria-label={t('replace.replacementFor', { form: r.form })}
                            className="w-40 rounded border border-slate-300 px-1.5 py-0.5 text-[13px]"
                          />
                        </Tip>
                      </td>
                      <td className="max-w-0 py-1 pl-3 text-xs text-slate-600" title={r.info?.examples.map((x) => `${[unitOf(x)?.source, ...Object.values(unitOf(x)?.refs ?? {})].filter(Boolean).join('\n')}\n${x.before}${x.match}${x.after}`).join('\n\n')}>
                        {r.info?.examples[0] && (
                          <>
                            {textsAbove(r.info.examples[0], inExamples.get(r.form), r.info.examples[0].before, r.info.examples[0].match)}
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
            {!wide && others > 0 && (
              <Tip text={t('help.replace.showOthers')}>
                <button type="button" className="mt-2 text-xs text-blue-700 underline" onClick={() => showWide(true)}>
                  {t('replace.showOthers', { count: others, stem })}
                </button>
              </Tip>
            )}
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-600">{t('replace.addByHand')}</span>
              <Tip text={t('help.replace.manualFind')}>
                <input
                  value={manualFind}
                  onChange={(e) => setManualFind(e.target.value)}
                  placeholder={t('replace.manualFindPlaceholder')}
                  aria-label={t('replace.manualFind')}
                  className="w-32 rounded border border-slate-300 px-1.5 py-0.5"
                />
              </Tip>
              <span>→</span>
              <Tip text={t('help.replace.manualReplace')}>
                <input
                  value={manualReplace}
                  onChange={(e) => setManualReplace(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addManual()}
                  placeholder={t('replace.manualReplacePlaceholder')}
                  aria-label={t('replace.manualReplace')}
                  className="w-32 rounded border border-slate-300 px-1.5 py-0.5"
                />
              </Tip>
              <Tip text={t('help.replace.add')}>
                <button type="button" onClick={addManual} className="rounded bg-white px-2 py-0.5 ring-1 ring-slate-300">
                  {t('replace.add')}
                </button>
              </Tip>
            </div>
          </section>
        )}

        {error && (
          <p role="alert" className="mt-3 rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-800 ring-1 ring-rose-200">
            {m(error)}
          </p>
        )}
        {result && (
          <div role="status" className="mt-3 flex flex-wrap items-center gap-3 rounded-md bg-emerald-50 px-3 py-2 text-xs text-emerald-900 ring-1 ring-emerald-200">
            <span>
              <Rich text={t('replace.applied', { count: result.applied, rows: result.rows, files: result.files })} />
              {result.skipped.length > 0 && <> {t('replace.skippedStale', { count: result.skipped.length })}</>}
            </span>
            <Tip text={t('help.replace.undo')}>
              <button type="button" disabled={busy} onClick={() => void undo(result.id)} className="rounded-md bg-white px-2 py-0.5 font-medium ring-1 ring-emerald-300">
                {t('replace.undo')}
              </button>
            </Tip>
          </div>
        )}
        {undone && (
          <p role="status" className="mt-3 rounded-md bg-sky-50 px-3 py-2 text-xs text-sky-900 ring-1 ring-sky-200">
            {t('replace.undone', { count: undone.restoredFiles })}
            {undone.revertedRows > 0 && <> {t('replace.undoneReverted', { count: undone.revertedRows })}</>}
            {undone.conflicts.length > 0 && <> {t('replace.undoneConflicts', { count: undone.conflicts.length, keys: conflictKeys })}</>}
          </p>
        )}

        {hits && (
          <section ref={previewList} className="mt-4" aria-label={t('replace.previewSection')}>
            <div className={bar}>
              {mode !== 'pairs' && rows && (
                <Tip text={t('help.replace.backToForms')}>
                  <button type="button" onClick={() => setHits(undefined)} className="rounded-md bg-white px-2.5 py-1 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50">
                    ← {t('replace.backToForms')}
                  </button>
                </Tip>
              )}
              <p className="text-sm text-slate-800">
                <Rich text={t('replace.previewSummary', { count: hits.length, files, selected: selected.size })} />
              </p>
              <Tip text={t('help.replace.selectAll')}>
                <button type="button" className="text-xs underline" onClick={() => setSelected(new Set(hits.map((h) => h.id)))}>
                  {t('replace.selectAll')}
                </button>
              </Tip>
              <Tip text={t('help.replace.selectNone')}>
                <button type="button" className="text-xs underline" onClick={() => setSelected(new Set())}>
                  {t('replace.selectNone')}
                </button>
              </Tip>
              <span className="ml-auto">
                <Tip text={t('help.replace.apply')} align="end">
                  <button
                    type="button"
                    disabled={busy || selected.size === 0}
                    onClick={() => void apply()}
                    className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {busy ? t('replace.applying') : t('replace.apply', { count: selected.size })}
                  </button>
                </Tip>
              </span>
            </div>
            {hits.length === 0 ? (
              <p className="py-3 text-sm text-slate-500">{t('replace.noHits')}</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {shown.map((h) => (
                  <li key={h.id}>
                    <Tip text={t('help.replace.hit')} block>
                      <label className="flex w-full cursor-pointer items-start gap-2 py-1.5">
                        <input type="checkbox" className="mt-1" checked={selected.has(h.id)} onChange={() => toggleHit(h.id)} />
                        <span className="w-48 shrink-0 truncate font-mono text-[11px] text-slate-500" title={`${h.file} · ${h.key}`}>
                          {shortName(h.file).name} · {h.key}
                        </span>
                        <span className="min-w-0 flex-1 text-[13px] leading-relaxed">
                          {textsAbove(h, inHits.get(h.id), h.before, h.match)}
                          <GameText text={h.before} className="text-slate-600" />
                          <del className="mx-px rounded-sm bg-rose-100 text-rose-800">{h.match}</del>
                          <ins className="mx-px rounded-sm bg-emerald-100 text-emerald-800 no-underline">{h.replacement}</ins>
                          <GameText text={h.after} className="text-slate-600" />
                        </span>
                      </label>
                    </Tip>
                  </li>
                ))}
              </ul>
            )}
            {!showAll && hits.length > SHOWN && (
              <Tip text={t('help.replace.showAll')}>
                <button type="button" className="mt-2 text-xs underline" onClick={() => setShowAll(true)}>
                  {t('replace.showAll', { count: hits.length })}
                </button>
              </Tip>
            )}
          </section>
        )}

        {history.length > 0 && (
          <section className="mt-6" aria-label={t('replace.history')}>
            <h3 className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-slate-500">
              {t('replace.history')}
              <PanelHelp text={t('help.replace.history')} label={t('common.whatIsThis')} />
            </h3>
            <ul className="mt-1 divide-y divide-slate-100 text-xs">
              {history.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center gap-3 py-1.5">
                  <span className="text-slate-500">{date(new Date(e.at))}</span>
                  <span className="min-w-0 flex-1 truncate">
                    {t('replace.historyEntry', { pairs: e.pairs.map((p) => `${p.find} → ${p.replace}`).join(', '), count: e.applied, rows: e.rows })}
                  </span>
                  {e.undone ? (
                    <span className="text-slate-400">{t('replace.historyUndone')}</span>
                  ) : (
                    <Tip text={t('help.replace.undo')} align="end">
                      <button type="button" disabled={busy} onClick={() => void undo(e.id)} className="rounded bg-white px-2 py-0.5 ring-1 ring-slate-300">
                        {t('replace.undo')}
                      </button>
                    </Tip>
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
