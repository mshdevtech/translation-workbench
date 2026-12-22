// QA problems of the focused row (§9), below the grid. Errors block export; warnings do not. A
// finding that is fine as it is can be accepted: it stops counting, stays listed here, and can be
// taken back. The list follows the store, so it updates right after an edit is rechecked.
import { acceptedIssues, acceptIssues, canAcceptIssue, type QaIssue, qaKey, unacceptIssues, type Unit } from '@tw/core';
import { PanelHelp, Tip, useI18n } from '../i18n/index.tsx';
import { useStore } from '../store.ts';

export function QaPanel({ unit, onChanged }: { unit: Unit; onChanged: () => void }) {
  const { t, m } = useI18n();
  const qa = useStore((s) => s.qa);
  const changeRows = useStore((s) => s.changeRows);
  const issues = qa?.issues.get(qaKey(unit.file, unit.key)) ?? [];
  const accepted = qa ? acceptedIssues(unit, qa.ctx) : [];
  if (!qa || issues.length + accepted.length === 0) return null;
  const change = (next: Unit) => {
    changeRows('qaOk', [{ file: unit.file, unit, next }]);
    onChanged();
  };
  const line = (i: QaIssue, k: number, done: boolean) => (
    <li key={`${done}-${k}`} className="flex items-start gap-2">
      <span
        className={`mt-0.5 shrink-0 rounded px-1.5 text-[11px] font-medium ${done ? 'bg-slate-100 text-slate-500' : i.severity === 'error' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800'}`}
        title={done ? t('help.qa.accepted') : t(`help.qa.severity.${i.severity}`)}
      >
        {done ? t('qa.accepted') : t(`qa.severity.${i.severity}`)}
      </span>
      <span className={done ? 'text-slate-500' : 'text-slate-800'}>{m({ code: `qa.${i.rule}`, params: i.params })}</span>
      {done ? (
        <Tip text={t('help.qa.unaccept')}>
          <button type="button" className="shrink-0 text-xs text-blue-700 underline" onClick={() => change(unacceptIssues(unit, [i]))}>
            {t('qa.unaccept')}
          </button>
        </Tip>
      ) : (
        canAcceptIssue(i) && (
          <Tip text={t('help.qa.accept')}>
            <button type="button" className="shrink-0 text-xs text-blue-700 underline" onClick={() => change(acceptIssues(unit, [i], qa.ctx))}>
              {t('qa.accept')}
            </button>
          </Tip>
        )
      )}
    </li>
  );
  return (
    <section aria-label={t('qa.title')} className="border-t border-slate-200 bg-white px-4 py-2 text-sm">
      <h2 className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-500">
        {t('qa.title')}
        <PanelHelp text={t('help.qa.panel')} label={t('common.whatIsThis')} />
      </h2>
      <ul className="mt-1 space-y-0.5">
        {issues.map((i, k) => line(i, k, false))}
        {accepted.map((i, k) => line(i, k, true))}
      </ul>
    </section>
  );
}
