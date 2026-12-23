// DeepL (§7, M5): a dry run first (no cost), then a sample of 20 rows or a full run, each
// confirmed. Caps per run, per day and per project are hard stops; drafts go to mt.deepl only and
// are taken into targets from the grid. The ledger lists every run with estimated and billed
// characters. Above it: the drafts that wait, with one button to take them all.
import { type CoreMessage, type DeeplPlan, type DeeplRunResult, type LedgerEntry, messageOf, needsTranslation, type Project, readLedger, SAMPLE_ROWS } from '@tw/core';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { PanelHelp, Rich, Tip, useI18n } from '../i18n/index.tsx';
import { useStore } from '../store.ts';
import { useUi } from '../ui.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';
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

const LEDGER_COLUMNS = ['at', 'kind', 'pairs', 'rows', 'sent', 'cached', 'estimated', 'billed', 'stopped'] as const;

export function DeeplPanel({ project, currentFile, onClose }: { project: Project; currentFile: string | undefined; onClose: () => void }) {
  const { t, n, m, date } = useI18n();
  const { planDeepl, runDeepl, fs, version, acceptDrafts } = useStore();
  const go = useUi((s) => s.go);
  const [taken, setTaken] = useState(0);
  const waiting = useMemo(() => {
    const units = project.files.flatMap((f) => f.units).filter((u) => needsTranslation(u) && !!u.mt.deepl);
    return { units, files: new Set(units.map((u) => u.file)).size };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, version]);
  const settings = project.config.deeplSettings;
  const [input, setInput] = useState(settings.input);
  const [fallback, setFallback] = useState(settings.fallbackToSource);
  const [redo, setRedo] = useState(false);
  const [scope, setScope] = useState<'project' | 'file'>('project');
  const [plan, setPlan] = useState<DeeplPlan | undefined>();
  const [busy, setBusy] = useState<'plan' | 'run' | undefined>();
  const [error, setError] = useState<CoreMessage | undefined>();
  const [confirm, setConfirm] = useState<DeeplPlan | undefined>();
  const [result, setResult] = useState<DeeplRunResult | undefined>();
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const pct = (x: number) => t('common.percentDecimal', { pct: Math.round(x * 1000) / 10 });

  const options = useCallback(
    (sample?: number) => ({
      input,
      fallbackToSource: fallback,
      skipDrafted: !redo,
      ...(scope === 'file' && currentFile ? { files: [currentFile] } : {}),
      ...(sample !== undefined ? { sample } : {}),
    }),
    [input, fallback, redo, scope, currentFile],
  );

  const refreshLedger = useCallback(async () => {
    if (fs) setLedger((await readLedger(fs)).reverse().slice(0, 10));
  }, [fs]);

  const estimate = useCallback(async () => {
    setBusy('plan');
    setError(undefined);
    try {
      setPlan(await planDeepl(options()));
    } catch (e) {
      setError(messageOf(e));
      setPlan(undefined);
    } finally {
      setBusy(undefined);
    }
  }, [planDeepl, options]);

  useEffect(() => {
    void estimate();
    void refreshLedger();
  }, [estimate, refreshLedger]);

  const ask = async (sample: boolean) => {
    setError(undefined);
    try {
      setConfirm(sample ? await planDeepl(options(SAMPLE_ROWS)) : plan);
    } catch (e) {
      setError(messageOf(e));
    }
  };

  const run = async (p: DeeplPlan) => {
    setConfirm(undefined);
    setBusy('run');
    setResult(undefined);
    setError(undefined);
    try {
      setResult(await runDeepl(p));
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(undefined);
      await refreshLedger();
      await estimate();
    }
  };

  const r = plan?.report;
  const remaining = r?.usage ? r.usage.limit - r.usage.count : undefined;
  // Rows that all have their draft: another run would change nothing.
  const nothingNew = !!r && r.texts === 0 && r.newRows === 0;
  const blocked = !r || r.unsupported.length > 0 || r.rows === 0 || nothingNew;
  const files = useMemo(() => {
    const by = new Map<string, { rows: number; fresh: number }>();
    for (const { file, unit } of plan?.rows ?? []) {
      const f = by.get(file) ?? { rows: 0, fresh: 0 };
      f.rows++;
      if (!unit.mt.deepl) f.fresh++;
      by.set(file, f);
    }
    return [...by].sort((a, b) => b[1].rows - a[1].rows);
  }, [plan]);
  // Empty rows that no run takes: kept as they are, placeholders, no text.
  const notNeeded = useMemo(
    () => project.files.filter((f) => scope === 'project' || f.path === currentFile).reduce((sum, f) => sum + f.units.filter((u) => u.status === 'untranslated' && !needsTranslation(u)).length, 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project, version, scope, currentFile],
  );
  const takeAll = () => {
    setTaken(acceptDrafts(waiting.units.map((unit) => ({ file: unit.file, unit }))));
    setResult(undefined);
    void estimate();
  };
  const inputs = [{ id: 'source', label: t('deepl.input.source', { lang: project.config.languages.source }) }, ...project.config.languages.reference.map((x) => ({ id: x.id, label: t('deepl.input.reference', { id: x.id, lang: x.lang }) }))];

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-50">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 bg-white px-4 py-2">
        <h2 className="text-sm font-semibold text-slate-900">{t('deepl.title')}</h2>
        <PanelHelp text={t('help.deepl.panel')} label={t('common.whatIsThis')} />
        <span className="text-xs text-slate-500">{t('deepl.subtitle')}</span>
        <span className="ml-auto">
          <Tip text={t('help.common.backToGrid')} align="end">
            <button type="button" onClick={onClose} className="text-sm text-slate-600 underline">
              {t('common.backToGrid')}
            </button>
          </Tip>
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 text-sm">
        {waiting.units.length > 0 && (
          <section aria-label={t('deepl.waitingLabel')} className="mb-4 flex flex-wrap items-center gap-3 rounded-lg bg-violet-50 px-3 py-2 text-violet-950 ring-1 ring-violet-200">
            <p className="min-w-64 flex-1">
              <Rich text={t('deepl.waiting', { count: waiting.units.length, files: waiting.files })} />
            </p>
            <Tip text={t('help.deepl.showWaiting')}>
              <button type="button" onClick={() => go('queue', 'draft')} className="rounded-md bg-white px-3 py-1.5 text-sm font-medium text-slate-700 shadow-sm ring-1 ring-inset ring-slate-300 hover:bg-slate-50">
                {t('deepl.showWaiting')}
              </button>
            </Tip>
            <Tip text={t('help.deepl.takeAll')} align="end">
              <button type="button" onClick={takeAll} disabled={busy !== undefined} className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50">
                {t('deepl.takeAll', { count: waiting.units.length })}
              </button>
            </Tip>
          </section>
        )}
        {taken > 0 && waiting.units.length === 0 && (
          <p role="status" className="mb-4 rounded-md bg-emerald-50 px-3 py-2 text-xs text-emerald-900 ring-1 ring-emerald-200">
            {t('deepl.taken', { count: taken })}
          </p>
        )}
        <div className="flex flex-wrap items-end gap-4">
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-700">
            {t('deepl.input')}
            <Tip text={t('help.deepl.input')}>
              <select value={input} onChange={(e) => setInput(e.target.value)} className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm font-normal">
                {inputs.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.label}
                  </option>
                ))}
              </select>
            </Tip>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-700">
            {t('deepl.scope')}
            <Tip text={t('help.deepl.scope')}>
              <select value={scope} onChange={(e) => setScope(e.target.value as 'project' | 'file')} className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm font-normal">
                <option value="project">{t('deepl.scope.project')}</option>
                <option value="file" disabled={!currentFile}>
                  {t('deepl.scope.file', { name: currentFile ? shortName(currentFile).name : '—' })}
                </option>
              </select>
            </Tip>
          </label>
          {input !== 'source' && (
            <Tip text={t('help.deepl.fallback')}>
              <label className="flex items-center gap-1.5 text-xs text-slate-700">
                <input type="checkbox" checked={fallback} onChange={(e) => setFallback(e.target.checked)} />
                {t('deepl.fallback')}
              </label>
            </Tip>
          )}
          {waiting.units.length > 0 && (
            <Tip text={t('help.deepl.redo')}>
              <label className="flex items-center gap-1.5 text-xs text-slate-700">
                <input type="checkbox" checked={redo} onChange={(e) => setRedo(e.target.checked)} />
                {t('deepl.redo')}
              </label>
            </Tip>
          )}
          <Tip text={t('help.deepl.estimate')}>
            <button type="button" onClick={() => void estimate()} disabled={busy !== undefined} className="rounded-md bg-white px-3 py-1.5 text-sm font-medium text-slate-700 shadow-sm ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:opacity-50">
              {busy === 'plan' ? t('deepl.estimating') : t('deepl.estimate')}
            </button>
          </Tip>
          <Tip text={t('help.deepl.sample', { count: SAMPLE_ROWS })}>
            <button type="button" onClick={() => void ask(true)} disabled={busy !== undefined || blocked} className="rounded-md bg-white px-3 py-1.5 text-sm font-medium text-slate-700 shadow-sm ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:opacity-50">
              {t('deepl.sample', { count: SAMPLE_ROWS })}
            </button>
          </Tip>
          <Tip text={t('help.deepl.run')}>
            <button type="button" onClick={() => void ask(false)} disabled={busy !== undefined || blocked} className="rounded-md bg-violet-600 px-3 py-1.5 text-sm font-medium text-white shadow-sm hover:bg-violet-700 disabled:opacity-50">
              {busy === 'run' ? t('deepl.running') : t('deepl.run')}
            </button>
          </Tip>
        </div>

        {error && (
          <p role="alert" className="mt-3 rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-800 ring-1 ring-rose-200">
            {m(error)}
          </p>
        )}
        {result && (
          <p role="status" className={`mt-3 rounded-md px-3 py-2 text-xs ring-1 ${result.stopped ? 'bg-amber-50 text-amber-900 ring-amber-200' : 'bg-emerald-50 text-emerald-900 ring-emerald-200'}`}>
            <Rich text={t('deepl.result', { count: result.rows, sent: result.sent, cached: result.cached, estimated: result.estimated, billed: result.billed })} />
            {result.stopped && <> {t(`deepl.stopped.${result.stopped}`, { left: result.left })}</>}
            {result.error && <> {m(result.error)}</>}
            {result.stopped && !blocked && (
              <>
                {' '}
                <Tip text={t('help.deepl.run')}>
                  <button type="button" onClick={() => void ask(false)} disabled={busy !== undefined} className="font-medium underline disabled:opacity-50">
                    {t('deepl.continue')}
                  </button>
                </Tip>
              </>
            )}
          </p>
        )}

        {r && (
          <section aria-label={t('deepl.estimateLabel')} className="mt-4">
            <h3 className="text-xs font-medium uppercase tracking-wide text-slate-500">{t('deepl.estimateLabel')}</h3>
            {r.unsupported.length > 0 && (
              <p role="alert" className="mt-1 rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-800 ring-1 ring-rose-200">
                {t('deepl.unsupported', { languages: r.unsupported.join(', ') })}
              </p>
            )}
            <p className={`mt-1 text-sm ${r.limitedBy ? 'rounded-md bg-amber-50 px-3 py-2 text-amber-900 ring-1 ring-amber-200' : 'text-slate-800'}`}>
              <Rich
                text={
                  r.rows === 0 && r.drafted === 0
                    ? t('deepl.sum.none')
                    : nothingNew
                      ? t('deepl.sum.allDrafted', { count: r.rows + r.drafted })
                      : r.limitedBy
                        ? t('deepl.sum.part', { count: r.rows, fits: r.fits, why: t(`deepl.reason.${r.limitedBy}`), allowance: r.allowance, billable: r.billable })
                        : t('deepl.sum.all', { count: r.rows, files: files.length, billable: r.billable })
                }
              />
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              <Stat label={t('deepl.stat.rows')} value={n(r.rows)} help={t('help.deepl.stat.rows')} />
              <Stat label={t('deepl.stat.texts')} value={n(r.texts)} help={t('help.deepl.stat.texts')} />
              <Stat label={t('deepl.stat.cached')} value={n(r.cachedTexts)} help={t('help.deepl.stat.cached')} />
              <Stat label={t('deepl.stat.billable')} value={n(r.billable)} help={t('help.deepl.stat.billable')} />
              <Stat label={t('deepl.stat.remaining')} value={remaining === undefined ? '—' : n(remaining)} help={t('help.deepl.stat.remaining')} />
              <Stat label={t('deepl.stat.allowance')} value={n(r.allowance)} help={t('help.deepl.stat.allowance')} />
            </div>
            <ul className="mt-2 space-y-0.5 text-xs text-slate-600">
              {r.rows > 0 && <li>{t('deepl.byLanguage', { list: Object.entries(r.byLanguage).map(([l, c]) => `${l}: ${n(c)}`).join(', ') || '—' })}</li>}
              <li>
                {t('deepl.glossaries', {
                  list: Object.entries(plan!.glossaries).map(([l, g]) => `${l}: ${g ? g.name : t('deepl.noGlossary')}`).join(', '),
                })}
              </li>
              {remaining !== undefined && remaining > 0 && r.rows > 0 && (
                <li>
                  {t('deepl.share', { share: pct(r.billable / remaining), coverage: r.projectBillable === 0 ? pct(1) : pct(Math.min(1, remaining / r.projectBillable)), total: r.projectBillable })}
                </li>
              )}
              <li>{t('deepl.spent', { day: r.spent.day, dayCap: r.caps.day, project: r.spent.project, projectCap: r.caps.project, run: r.caps.run })}</li>
              {r.drafted > 0 && !nothingNew && <li>{t('deepl.drafted', { count: r.drafted })}</li>}
              {r.noInput > 0 && <li>{t('deepl.noInput', { count: r.noInput })}</li>}
              {r.tmExact > 0 && (
                <li>
                  {t('deepl.tmExact', { count: r.tmExact })}{' '}
                  <Tip text={t('help.header.autoprepare')}>
                    <button type="button" onClick={() => go('prepare')} className="underline">
                      {t('nav.prepare')}
                    </button>
                  </Tip>
                </li>
              )}
              {notNeeded > 0 && <li>{t('deepl.notNeeded', { count: notNeeded })}</li>}
            </ul>
            {files.length > 0 && (
              <div className="mt-3">
                <h4 className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
                  {t('deepl.files', { count: files.length })}
                  <PanelHelp text={t('help.deepl.files')} label={t('common.whatIsThis')} />
                </h4>
                <ul className="mt-1 max-h-52 divide-y divide-slate-100 overflow-y-auto bg-white text-xs ring-1 ring-slate-200">
                  {files.map(([path, f]) => (
                    <li key={path} className="flex gap-3 px-2 py-1">
                      <span className="min-w-0 flex-1 truncate">{shortName(path).name}</span>
                      {f.fresh < f.rows && <span className="text-violet-800">{t('deepl.fileDrafts', { count: f.rows - f.fresh })}</span>}
                      <span className="w-24 text-right tabular-nums">{t('deepl.fileRows', { count: f.rows })}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}

        {ledger.length > 0 && (
          <section aria-label={t('deepl.ledger')} className="mt-6">
            <h3 className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-slate-500">
              {t('deepl.ledger')}
              <PanelHelp text={t('help.deepl.ledger')} label={t('common.whatIsThis')} />
            </h3>
            <div className="mt-1 overflow-x-auto">
              <table className="w-full min-w-[40rem] bg-white text-[12px] ring-1 ring-slate-200">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-[11px] uppercase tracking-wide text-slate-500">
                    {LEDGER_COLUMNS.map((c, i) => (
                      <th key={c} scope="col" className={`px-2 py-1 ${i >= 3 && i <= 7 ? 'text-right' : ''}`}>
                        <Tip text={t(`help.deepl.col.${c}`)} align={i > 5 ? 'end' : 'start'}>
                          <span tabIndex={0}>{t(`deepl.col.${c}`)}</span>
                        </Tip>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ledger.map((e) => (
                    <tr key={e.run}>
                      <td className="px-2 py-1 text-slate-600">{date(new Date(e.at))}</td>
                      <td className="px-2 py-1">{t(`deepl.kind.${e.kind}`)}</td>
                      <td className="px-2 py-1 font-mono text-[11px]">{e.pairs.join(', ')}</td>
                      {[e.rows, e.sent, e.cached, e.estimated, e.billed].map((v, i) => (
                        <td key={i} className="px-2 py-1 text-right tabular-nums">
                          {n(v)}
                        </td>
                      ))}
                      <td className="px-2 py-1 text-amber-800">{e.stopped ? t(`deepl.reason.${e.stopped}`) : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
      {confirm && (
        <ConfirmDialog
          title={confirm.options.sample !== undefined ? t('deepl.confirmSampleTitle', { count: SAMPLE_ROWS }) : t('deepl.confirmRunTitle')}
          confirmLabel={t('deepl.confirmLabel', { count: confirm.report.texts })}
          confirmHelp={t('help.deepl.confirm')}
          onCancel={() => setConfirm(undefined)}
          onConfirm={() => void run(confirm)}
        >
          <p>
            <Rich text={t('deepl.confirmBody', { count: confirm.report.rows, texts: confirm.report.texts, cached: confirm.report.cachedTexts, billable: confirm.report.billable })} />
          </p>
          {confirm.report.limitedBy && <p className="mt-2 font-medium text-amber-800">{t(`deepl.limitedBy.${confirm.report.limitedBy}`, { allowance: confirm.report.allowance })}</p>}
          <p className="mt-2 text-slate-600">{t('deepl.confirmNote')}</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
