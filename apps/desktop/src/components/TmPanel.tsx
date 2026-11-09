// TM matches for the focused row (§8 side panel): a single-row lookup with the lower overlap
// cutoff (30%), suggestions from `suggest` (0.70) up. "Use" takes the text as an edit (origin tm).
import { type FuzzyMatch, type ProjectConfig, skipReason, type Unit } from '@tw/core';
import { useMemo } from 'react';
import { PanelHelp, Tip, useI18n } from '../i18n/index.tsx';
import { useStore } from '../store.ts';
import { GameText } from './cells.tsx';

export function TmPanel({ unit, config, onUse }: { unit: Unit; config: ProjectConfig; onUse: (text: string) => void }) {
  const { t, n } = useI18n();
  const getTm = useStore((s) => s.getTm);
  const matches = useMemo((): FuzzyMatch[] => {
    if (skipReason(unit)) return [];
    const tm = getTm();
    const exact = tm.exact(unit.source);
    const fuzzy = tm.fuzzy(unit.source, {
      overlap: config.tmSettings.overlapLookup,
      min: config.tmSettings.suggest,
      limit: 4,
      exclude: (e) => e.key === unit.key && e.file === unit.file,
    });
    const list = exact && !(exact.key === unit.key && exact.file === unit.file) ? [{ entry: exact, score: 1, numbersDiffer: false }, ...fuzzy] : fuzzy;
    // One line per distinct target.
    const seen = new Set<string>();
    return list.filter((m) => (seen.has(m.entry.target) ? false : (seen.add(m.entry.target), true))).slice(0, 4);
  }, [unit, config, getTm]);

  if (matches.length === 0) return null;
  return (
    <section aria-label={t('tm.title')} className="border-t border-slate-200 bg-white px-4 py-2 text-sm">
      <h2 className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-500">
        {t('tm.title')}
        <PanelHelp text={t('help.tm.panel')} label={t('common.whatIsThis')} />
      </h2>
      <ul className="mt-1 divide-y divide-slate-100">
        {matches.map((m) => {
          const pct = Math.floor(m.score * 100);
          return (
            <li key={`${m.entry.file}:${m.entry.key}`} className="flex items-start gap-3 py-1.5">
              <span
                className={`mt-0.5 w-12 shrink-0 rounded px-1 text-center text-[11px] font-medium tabular-nums ${m.score >= config.tmSettings.propose ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}
                aria-label={m.numbersDiffer ? t('tm.scoreNumbersDiffer', { pct: n(pct) }) : t('tm.score', { pct: n(pct) })}
              >
                {t('common.percent', { pct })}
                {m.numbersDiffer ? '#' : ''}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-slate-500">
                  <GameText text={m.entry.source} />
                </p>
                <p className="truncate text-slate-900">
                  <GameText text={m.entry.target} />
                </p>
              </div>
              <span className="shrink-0 text-[11px] text-slate-400">{m.entry.origin || t(`status.${m.entry.status}`)}</span>
              <Tip text={t('help.tm.use')} align="end">
                <button type="button" onClick={() => onUse(m.entry.target)} className="shrink-0 rounded bg-white px-2 py-0.5 text-xs ring-1 ring-slate-300 hover:bg-slate-50">
                  {t('tm.use')}
                </button>
              </Tip>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
