// QA problems of the focused row (§9), below the grid. Errors block export; warnings do not.
// The list follows the store, so it updates right after an edit is rechecked.
import { qaKey, type Unit } from '@tw/core';
import { PanelHelp, useI18n } from '../i18n/index.tsx';
import { useStore } from '../store.ts';

export function QaPanel({ unit }: { unit: Unit }) {
  const { t, m } = useI18n();
  const issues = useStore((s) => s.qa?.issues.get(qaKey(unit.file, unit.key)));
  if (!issues || issues.length === 0) return null;
  return (
    <section aria-label={t('qa.title')} className="border-t border-slate-200 bg-white px-4 py-2 text-sm">
      <h2 className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-500">
        {t('qa.title')}
        <PanelHelp text={t('help.qa.panel')} label={t('common.whatIsThis')} />
      </h2>
      <ul className="mt-1 space-y-0.5">
        {issues.map((i, k) => (
          <li key={k} className="flex items-start gap-2">
            <span
              className={`mt-0.5 shrink-0 rounded px-1.5 text-[11px] font-medium ${i.severity === 'error' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800'}`}
              title={t(`help.qa.severity.${i.severity}`)}
            >
              {t(`qa.severity.${i.severity}`)}
            </span>
            <span className="text-slate-800">{m({ code: `qa.${i.rule}`, params: i.params })}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
