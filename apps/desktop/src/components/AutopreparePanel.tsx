// Autoprepare (§6, M3): plan first (nothing is written), read the report, then apply.
// Free and offline: core's autoprepare has no network code and never calls a paid API.
import type { FileReport } from '@tw/core';
import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store.ts';
import { shortName } from './FileList.tsx';

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const n = (x: number) => x.toLocaleString();

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg bg-white px-3 py-2 ring-1 ring-slate-200" title={hint}>
      <div className="text-[11px] uppercase tracking-wide text-slate-500">{label}</div>
      <div className="text-lg font-semibold tabular-nums text-slate-900">{value}</div>
    </div>
  );
}

export function AutopreparePanel({ onClose, onOpenFile }: { onClose: () => void; onOpenFile: (path: string) => void }) {
  const { prepared, planPrepare, applyPrepare } = useStore();
  const [busy, setBusy] = useState(false);
  const [applied, setApplied] = useState<{ files: number; rows: number } | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [onlyChanged, setOnlyChanged] = useState(true);

  const run = () => {
    setError(undefined);
    setApplied(undefined);
    setBusy(true);
    // Let the "Planning…" state paint before the synchronous plan runs.
    setTimeout(() => {
      try {
        planPrepare();
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setBusy(false);
      }
    }, 20);
  };
  // Always plan afresh when the panel opens: edits or an earlier apply make an old plan stale.
  useEffect(() => {
    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const apply = async () => {
    setBusy(true);
    try {
      setApplied(await applyPrepare());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const r = prepared?.report;
  const files = useMemo(() => {
    if (!r) return [];
    const list = onlyChanged ? r.files.filter((f) => f.fromBase + f.fromTm + f.fuzzy + f.suggestions > 0) : r.files.filter((f) => f.rows > 0);
    return [...list].sort((a, b) => b.fromBase + b.fromTm + b.fuzzy - (a.fromBase + a.fromTm + a.fuzzy) || (a.file < b.file ? -1 : 1));
  }, [r, onlyChanged]);
  const fills = r ? r.total.fromBase + r.total.fromTm + r.total.fuzzy : 0;

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-50">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 bg-white px-4 py-2">
        <h2 className="text-sm font-semibold text-slate-900">Autoprepare</h2>
        <span className="text-xs text-slate-500">Free and offline: reuses bases and the translation memory, never calls a paid service.</span>
        <button type="button" onClick={onClose} className="ml-auto text-sm text-slate-600 underline">
          Back to the grid
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={run} disabled={busy} className="rounded-md bg-white px-3 py-1.5 text-sm font-medium text-slate-700 shadow-sm ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:opacity-50">
            {busy && !prepared ? 'Planning…' : 'Plan again'}
          </button>
          <button
            type="button"
            onClick={() => void apply()}
            disabled={busy || !prepared || fills === 0 || applied !== undefined}
            className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
          >
            {applied ? 'Applied' : `Apply: fill ${n(fills)} rows`}
          </button>
          <span className="text-xs text-slate-500">Nothing is written until you apply. Rows that already have a target are never changed.</span>
        </div>
        {error && (
          <p role="alert" className="mt-3 rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-800 ring-1 ring-rose-200">
            {error}
          </p>
        )}
        {applied && (
          <p role="status" className="mt-3 rounded-md bg-emerald-50 px-3 py-2 text-xs text-emerald-900 ring-1 ring-emerald-200">
            Filled {n(applied.rows)} rows in {n(applied.files)} files. Fuzzy proposals are in the review queue (filter “Fuzzy proposal”).
          </p>
        )}
        {r && (
          <>
            <section aria-label="Totals" className="mt-4">
              <h3 className="text-xs font-medium uppercase tracking-wide text-slate-500">After applying</h3>
              <div className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                <Stat label="Inherited" value={n(r.total.inherited)} hint="Status inherited: from a base or an exact TM match" />
                <Stat label="Fuzzy for review" value={n(r.total.fuzzyForReview)} hint="Proposed from a fuzzy TM match (≥ propose threshold); in the review queue" />
                <Stat label="Other translated" value={n(r.total.otherTranslated)} hint="Edited, reviewed, in review for other reasons, or machine drafts" />
                <Stat label="Untranslated" value={n(r.total.untranslated)} />
                <Stat label="Skipped" value={n(r.total.skipped)} hint="Empty, PLACEHOLDER, no words, or keep-as-is; not counted elsewhere" />
                <Stat label="Billable chars" value={n(r.total.billable)} hint="Characters a machine run would need for the untranslated rows, one per group, tags not counted" />
              </div>
              <p className="mt-2 text-xs text-slate-600">
                This run fills <b>{n(r.total.fromBase)}</b> rows from bases{r.total.choose > 0 && <> ({n(r.total.choose)} where bases disagree, flagged choose)</>}, <b>{n(r.total.fromTm)}</b> from exact TM
                matches and proposes <b>{n(r.total.fuzzy)}</b> from fuzzy matches. <b>{n(r.total.suggestions)}</b> untranslated rows have a weaker match, shown as a suggestion in the
                grid. Skipped: {n(r.total.skippedBy.empty)} empty, {n(r.total.skippedBy.placeholder)} PLACEHOLDER, {n(r.total.skippedBy['no-words'])} without words,{' '}
                {n(r.total.skippedBy['keep-as-is'])} keep-as-is. Groups: {n(r.groups.rows)} rows share {n(r.groups.groups)} distinct source texts ({pct(r.groups.duplicateShare)}{' '}
                duplicates; {pct(r.groupsAllRows.duplicateShare)} counting skipped rows). TM: {n(r.tmEntries)} entries.
              </p>
            </section>
            <section aria-label="Per file" className="mt-4">
              <div className="flex items-center gap-3">
                <h3 className="text-xs font-medium uppercase tracking-wide text-slate-500">Per file</h3>
                <label className="flex items-center gap-1.5 text-xs text-slate-600">
                  <input type="checkbox" checked={onlyChanged} onChange={(e) => setOnlyChanged(e.target.checked)} /> Only files with fills or suggestions
                </label>
              </div>
              <div className="mt-1 overflow-x-auto">
              <table className="w-full min-w-[40rem] bg-white text-[13px] ring-1 ring-slate-200">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-[11px] uppercase tracking-wide text-slate-500">
                    {['File', 'Rows', 'From base', 'From TM', 'Fuzzy', 'Suggest', 'Untranslated', 'Skipped', 'Billable'].map((h, i) => (
                      <th key={h} scope="col" className={`px-2 py-1 ${i > 0 ? 'text-right' : ''}`}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {files.map((f: FileReport) => (
                    <tr key={f.file}>
                      <td className="px-2 py-1">
                        <button type="button" className="text-left text-blue-700 underline-offset-2 hover:underline" onClick={() => onOpenFile(f.file)} title={f.file}>
                          {shortName(f.file).name}
                        </button>
                      </td>
                      {[f.rows, f.fromBase, f.fromTm, f.fuzzy, f.suggestions, f.untranslated, f.skipped, f.billable].map((v, i) => (
                        <td key={i} className="px-2 py-1 text-right tabular-nums">
                          {v === 0 ? <span className="text-slate-300">0</span> : n(v)}
                        </td>
                      ))}
                    </tr>
                  ))}
                  {files.length === 0 && (
                    <tr>
                      <td colSpan={9} className="px-2 py-3 text-center text-slate-500">
                        Nothing to fill.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
