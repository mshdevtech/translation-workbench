// "Translate from…" for chosen rows (M8 item 7): a machine draft from DeepL, using the original or
// a reference as the input. It goes through the same DeepL module as the DeepL view (cache, caps,
// ledger, dry-run counts). Nothing is sent without a click: the click on the menu item asks, and a
// run of several rows or above a few hundred characters shows the cost and asks again. The result
// goes into the translation with status mt, as one undoable step.
import { acceptDraft, type DeeplPlan, messageOf, type Unit } from '@tw/core';
import { useEffect, useState } from 'react';
import { Rich, Tip, useI18n } from '../i18n/index.tsx';
import { useStore } from '../store.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';

/** Above this many billable characters even one row asks first. */
export const CONFIRM_CHARS = 200;

type Notice = { tone: 'ok' | 'warn' | 'error'; text: string };

export function useTranslateRows(onDone: () => void) {
  const { t, n, m } = useI18n();
  const planDeepl = useStore((s) => s.planDeepl);
  const runDeepl = useStore((s) => s.runDeepl);
  const changeRows = useStore((s) => s.changeRows);
  const [confirm, setConfirm] = useState<DeeplPlan | undefined>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | undefined>();

  useEffect(() => {
    if (!notice || notice.tone === 'error') return;
    const id = setTimeout(() => setNotice(undefined), 8000);
    return () => clearTimeout(id);
  }, [notice]);

  const run = async (plan: DeeplPlan) => {
    setBusy(true);
    try {
      const r = await runDeepl(plan);
      const changed = changeRows(
        'mt',
        plan.rows.map((row) => ({ file: row.file, unit: row.unit, next: acceptDraft(row.unit) })),
      );
      onDone();
      setNotice(
        r.stopped
          ? { tone: 'warn', text: `${t('translate.doneShort', { count: changed })} ${t(`deepl.stopped.${r.stopped}`, { left: r.left })}${r.error ? ` ${m(r.error)}` : ''}` }
          : { tone: 'ok', text: t('translate.done', { count: changed, billed: n(r.billed) }) },
      );
    } catch (e) {
      setNotice({ tone: 'error', text: m(messageOf(e)) });
    } finally {
      setBusy(false);
    }
  };

  /** Plans a draft for these rows from `input` (`source` or a reference id), then asks or runs. */
  const start = async (rows: readonly { file: string; unit: Unit }[], input: string) => {
    setBusy(true);
    setNotice(undefined);
    try {
      const plan = await planDeepl({ input, fallbackToSource: false, rows: rows.map((r) => `${r.file}\u0000${r.unit.key}`) });
      if (plan.rows.length === 0) return setNotice({ tone: 'warn', text: t('translate.nothing') });
      if (plan.report.unsupported.length > 0) return setNotice({ tone: 'error', text: t('translate.unsupported', { languages: plan.report.unsupported.join(', ') }) });
      if (plan.rows.length > 1 || plan.report.billable > CONFIRM_CHARS) setConfirm(plan);
      else await run(plan);
    } catch (e) {
      setNotice({ tone: 'error', text: m(messageOf(e)) });
    } finally {
      setBusy(false);
    }
  };

  const element = (
    <>
      {confirm && (
        <ConfirmDialog
          title={t('translate.confirmTitle', { count: confirm.rows.length })}
          confirmLabel={t('translate.confirm', { count: confirm.rows.length })}
          confirmHelp={t('help.translate.confirm')}
          onCancel={() => setConfirm(undefined)}
          onConfirm={() => {
            const plan = confirm;
            setConfirm(undefined);
            void run(plan);
          }}
        >
          <p>
            <Rich
              text={t('translate.confirmBody', {
                count: confirm.rows.length,
                texts: n(confirm.report.texts),
                cached: n(confirm.report.cachedTexts),
                chars: n(confirm.report.billable),
              })}
            />
          </p>
          <p className="mt-2 text-xs text-slate-600">
            {t('translate.allowance', { chars: n(confirm.report.allowance), spent: n(confirm.report.spent.day), cap: n(confirm.report.caps.day) })}
          </p>
          {confirm.report.limitedBy && <p className="mt-1 text-xs text-amber-700">{t('translate.willStop')}</p>}
        </ConfirmDialog>
      )}
      {(busy || notice) && (
        <div
          role="status"
          className={`fixed bottom-4 right-4 z-50 flex max-w-sm items-start gap-3 rounded-lg px-3 py-2 text-xs shadow-lg ring-1 ${
            busy ? 'bg-white text-slate-700 ring-slate-200' : notice!.tone === 'ok' ? 'bg-emerald-50 text-emerald-900 ring-emerald-200' : notice!.tone === 'warn' ? 'bg-amber-50 text-amber-900 ring-amber-200' : 'bg-rose-50 text-rose-900 ring-rose-200'
          }`}
        >
          <span className="flex-1">{busy ? t('translate.working') : notice!.text}</span>
          {!busy && (
            <Tip text={t('help.run.dismiss')}>
              <button type="button" className="underline" onClick={() => setNotice(undefined)}>
                {t('common.dismiss')}
              </button>
            </Tip>
          )}
        </div>
      )}
    </>
  );
  return { start, element, busy };
}
