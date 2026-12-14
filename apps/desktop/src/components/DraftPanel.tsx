// The DeepL draft of the focused row (§7 step 7, §8 side panel). The draft stays in mt.deepl
// until the user takes it into the target: here, with Ctrl+Enter, or in bulk from the grid.
import type { Unit } from '@tw/core';
import { PanelHelp, Tip, useI18n } from '../i18n/index.tsx';
import { GameText } from './cells.tsx';

export function DraftPanel({ unit, onTake }: { unit: Unit; onTake: () => void }) {
  const t = useI18n((s) => s.t);
  const draft = unit.mt.deepl;
  if (!draft) return null;
  const taken = unit.target === draft;
  return (
    <section aria-label={t('draft.title')} className="border-t border-slate-200 bg-white px-4 py-2 text-sm">
      <div className="flex items-start gap-3">
        <h2 className="flex shrink-0 items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-500">
          {t('draft.title')}
          <PanelHelp text={t('help.draft.panel')} label={t('common.whatIsThis')} />
        </h2>
        <p className="min-w-0 flex-1 text-slate-900">
          <GameText text={draft} />
        </p>
        <Tip text={t('help.draft.take')} align="end">
          <button
            type="button"
            onClick={onTake}
            disabled={taken}
            className="shrink-0 rounded bg-white px-2 py-0.5 text-xs ring-1 ring-slate-300 hover:bg-slate-50 disabled:opacity-40"
          >
            {taken ? t('draft.taken') : t('draft.take')}
          </button>
        </Tip>
      </div>
    </section>
  );
}
