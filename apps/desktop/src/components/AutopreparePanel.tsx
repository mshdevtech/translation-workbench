// Autoprepare (§6, M3): plan first (nothing is written), read the report, then apply.
// Free and offline: core's autoprepare has no network code and never calls a paid API.
import { type CoreMessage, type FileReport, messageOf } from '@tw/core';
import { useEffect, useMemo, useState } from 'react';
import { PanelHelp, Rich, Tip, useI18n } from '../i18n/index.tsx';
import { useStore } from '../store.ts';
import type { StepId } from '../logic/checklist.ts';
import { shortName } from './FileList.tsx';

function Stat({ label, value, help }: { label: string; value: string; help: string }) {
  return (
    <Tip text={help} block>
      <div className="w-full rounded-lg bg-white px-3 py-2 ring-1 ring-slate-200" tabIndex={0}>
        <div className="text-[11px] uppercase tracking-wide text-slate-500">{label}</div>
        <div className="text-lg font-semibold tabular-nums text-slate-900">{value}</div>
      </div>
    </Tip>
  );
}

const COLUMNS = ['file', 'rows', 'fromBase', 'fromTm', 'fuzzy', 'suggest', 'untranslated', 'skipped', 'billable'] as const;

export function AutopreparePanel({
  onClose,
  onOpenFile,
  onStep,
  onDeepl,
}: {
  onClose: () => void;
  onOpenFile: (path: string) => void;
  onStep: (id: StepId) => void;
  onDeepl: () => void;
}) {
  const { t, n, m } = useI18n();
  const { prepared, planPrepare, applyPrepare, recordPrepared } = useStore();
  const [busy, setBusy] = useState(false);
  const [applied, setApplied] = useState<{ files: number; rows: number } | undefined>();
  const [error, setError] = useState<CoreMessage | undefined>();
  const [onlyChanged, setOnlyChanged] = useState(true);
  const pct = (x: number) => t('common.percentDecimal', { pct: Math.round(x * 1000) / 10 });

  const run = () => {
    setError(undefined);
    setApplied(undefined);
    setBusy(true);
    // Let the "Planning…" state paint before the synchronous plan runs.
    setTimeout(() => {
      try {
        planPrepare();
      } catch (e) {
        setError(messageOf(e));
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
      setError(messageOf(e));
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
  // A plan with nothing to fill is a finished run: remember it so the checklist step turns green (M8 item 12).
  useEffect(() => {
    if (r && fills === 0 && !busy) void recordPrepared();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r, fills, busy]);
  const finished = applied !== undefined || (r !== undefined && fills === 0 && !busy);

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-50">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 bg-white px-4 py-2">
        <h2 className="text-sm font-semibold text-slate-900">{t('prepare.title')}</h2>
        <PanelHelp text={t('help.prepare.panel')} label={t('common.whatIsThis')} />
        <span className="text-xs text-slate-500">{t('prepare.subtitle')}</span>
        <span className="ml-auto">
          <Tip text={t('help.common.backToGrid')} align="end">
            <button type="button" onClick={onClose} className="text-sm text-slate-600 underline">
              {t('common.backToGrid')}
            </button>
          </Tip>
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <Tip text={t('help.prepare.plan')}>
            <button type="button" onClick={run} disabled={busy} className="rounded-md bg-white px-3 py-1.5 text-sm font-medium text-slate-700 shadow-sm ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:opacity-50">
              {busy && !prepared ? t('prepare.planning') : t('prepare.planAgain')}
            </button>
          </Tip>
          <Tip text={t('help.prepare.apply')}>
            <button
              type="button"
              onClick={() => void apply()}
              disabled={busy || !prepared || fills === 0 || applied !== undefined}
              className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
            >
              {applied ? t('prepare.applied') : r && fills === 0 ? t('prepare.nothingToFill') : t('prepare.apply', { count: fills })}
            </button>
          </Tip>
          <span className="text-xs text-slate-500">{t('prepare.nothingWritten')}</span>
        </div>
        {error && (
          <p role="alert" className="mt-3 rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-800 ring-1 ring-rose-200">
            {m(error)}
          </p>
        )}
        {finished && r && (
          <section role="status" aria-label={t('prepare.result.title')} className="mt-3 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-950 ring-1 ring-emerald-200">
            <h3 className="font-semibold">{t('prepare.result.title')}</h3>
            <p className="mt-1">
              {applied ? t('prepare.filled', { count: applied.rows, files: applied.files }) : t('prepare.result.nothing')}
            </p>
            <ul className="mt-1 list-inside list-disc text-xs">
              <li>{t('prepare.result.review', { count: r.total.fuzzyForReview })}</li>
              <li>{t('prepare.result.untranslated', { count: r.total.untranslated })}</li>
              <li>{t('prepare.result.billable', { count: r.total.billable })}</li>
            </ul>
            <p className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              <span className="font-medium">{t('prepare.result.next')}</span>
              {r.total.fuzzyForReview > 0 && (
                <Tip text={t('help.step.review')}>
                  <button type="button" onClick={() => onStep('review')} className="rounded-md bg-white px-2.5 py-1 font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50">
                    {t('step.review.button')}
                  </button>
                </Tip>
              )}
              <Tip text={t('help.step.translate')}>
                <button type="button" onClick={() => onStep('translate')} className="rounded-md bg-white px-2.5 py-1 font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50">
                  {t('step.translate.button')}
                </button>
              </Tip>
              {r.total.billable > 0 && (
                <Tip text={t('help.header.deepl')}>
                  <button type="button" onClick={onDeepl} className="rounded-md bg-white px-2.5 py-1 font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50">
                    {t('header.deepl')}
                  </button>
                </Tip>
              )}
            </p>
          </section>
        )}
        {r && (
          <>
            <section aria-label={t('prepare.totals')} className="mt-4">
              <h3 className="text-xs font-medium uppercase tracking-wide text-slate-500">{t('prepare.afterApplying')}</h3>
              <div className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                <Stat label={t('prepare.stat.inherited')} value={n(r.total.inherited)} help={t('help.prepare.stat.inherited')} />
                <Stat label={t('prepare.stat.fuzzy')} value={n(r.total.fuzzyForReview)} help={t('help.prepare.stat.fuzzy')} />
                <Stat label={t('prepare.stat.other')} value={n(r.total.otherTranslated)} help={t('help.prepare.stat.other')} />
                <Stat label={t('prepare.stat.untranslated')} value={n(r.total.untranslated)} help={t('help.prepare.stat.untranslated')} />
                <Stat label={t('prepare.stat.skipped')} value={n(r.total.skipped)} help={t('help.prepare.stat.skipped')} />
                <Stat label={t('prepare.stat.billable')} value={n(r.total.billable)} help={t('help.prepare.stat.billable')} />
              </div>
              <p className="mt-2 text-xs text-slate-600">
                <Rich text={t('prepare.summary.fills', { base: r.total.fromBase, tm: r.total.fromTm, fuzzy: r.total.fuzzy, count: r.total.fromBase })} />
                {r.total.choose > 0 && <> {t('prepare.summary.choose', { count: r.total.choose })}</>}{' '}
                <Rich text={t('prepare.summary.suggestions', { count: r.total.suggestions })} />{' '}
                {t('prepare.summary.skipped', {
                  empty: r.total.skippedBy.empty,
                  placeholder: r.total.skippedBy.placeholder,
                  noWords: r.total.skippedBy['no-words'],
                  keep: r.total.skippedBy['keep-as-is'],
                })}{' '}
                {t('prepare.summary.groups', {
                  rows: r.groups.rows,
                  groups: r.groups.groups,
                  share: pct(r.groups.duplicateShare),
                  shareAll: pct(r.groupsAllRows.duplicateShare),
                })}{' '}
                {t('prepare.summary.tm', { count: r.tmEntries })}
              </p>
            </section>
            <section aria-label={t('prepare.perFile')} className="mt-4">
              <div className="flex items-center gap-3">
                <h3 className="text-xs font-medium uppercase tracking-wide text-slate-500">{t('prepare.perFile')}</h3>
                <Tip text={t('help.prepare.onlyChanged')}>
                  <label className="flex items-center gap-1.5 text-xs text-slate-600">
                    <input type="checkbox" checked={onlyChanged} onChange={(e) => setOnlyChanged(e.target.checked)} /> {t('prepare.onlyChanged')}
                  </label>
                </Tip>
              </div>
              <div className="mt-1 overflow-x-auto">
                <table className="w-full min-w-[40rem] bg-white text-[13px] ring-1 ring-slate-200">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-[11px] uppercase tracking-wide text-slate-500">
                      {COLUMNS.map((c, i) => (
                        <th key={c} scope="col" className={`px-2 py-1 ${i > 0 ? 'text-right' : ''}`}>
                          <Tip text={t(`help.prepare.col.${c}`)} align={i > 5 ? 'end' : 'start'}>
                            <span tabIndex={0}>{t(`prepare.col.${c}`)}</span>
                          </Tip>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {files.map((f: FileReport) => (
                      <tr key={f.file}>
                        <td className="px-2 py-1">
                          <Tip text={t('help.prepare.openFile', { path: f.file })}>
                            <button type="button" className="text-left text-blue-700 underline-offset-2 hover:underline" onClick={() => onOpenFile(f.file)}>
                              {shortName(f.file).name}
                            </button>
                          </Tip>
                        </td>
                        {[f.rows, f.fromBase, f.fromTm, f.fuzzy, f.suggestions, f.untranslated, f.skipped, f.billable].map((v, i) => (
                          <td key={i} className="px-2 py-1 text-right tabular-nums">
                            {v === 0 ? <span className="text-slate-300">{n(0)}</span> : n(v)}
                          </td>
                        ))}
                      </tr>
                    ))}
                    {files.length === 0 && (
                      <tr>
                        <td colSpan={9} className="px-2 py-3 text-center text-slate-500">
                          {t('prepare.nothingToFill')}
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
