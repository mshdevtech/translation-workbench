// §10 step 5: the previous source and the new source with a word diff, beside the target.
// Also used for M3 fuzzy proposals (the matched source is shown in the TM panel below).
import { type Unit, wordDiff } from '@tw/core';
import { PanelHelp, Rich, Tip, useI18n } from '../i18n/index.tsx';
import { GameText, GlossaryText, glossaryHits, StatusChip, useGlossary, useMarks } from './cells.tsx';

export function renamedFrom(u: Unit): string | undefined {
  return u.flags.find((f) => f.startsWith('key-renamed:'))?.slice('key-renamed:'.length);
}

export function DiffPanel({ unit, onAccept }: { unit: Unit; onAccept: () => void }) {
  const t = useI18n((s) => s.t);
  const glossary = useGlossary();
  const hits = glossaryHits(glossary, unit);
  const marks = useMarks(unit);
  const oldKey = renamedFrom(unit);
  const whitespace = unit.flags.includes('source-whitespace');
  const outside = unit.flags.includes('source-changed');
  const parts = unit.prevSource ? wordDiff(unit.prevSource, unit.source) : [];
  const fuzzy = unit.flags.find((f) => f === 'fuzzy' || f.startsWith('fuzzy:'));
  const isFuzzy = fuzzy !== undefined && !unit.prevSource;
  const title = isFuzzy ? t('diff.titleFuzzy') : t('diff.titleChange');
  return (
    <section aria-label={title} className="border-t border-slate-200 bg-slate-50 px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-medium text-slate-900">{title}</h2>
        <PanelHelp text={isFuzzy ? t('help.diff.panelFuzzy') : t('help.diff.panelChange')} label={t('common.whatIsThis')} />
        {fuzzy?.includes(':') && <span className="text-xs text-slate-600">{t('diff.match', { pct: Math.floor(Number(fuzzy.slice(6)) * 100) })}</span>}
        {unit.flags.includes('numbers-differ') && <span className="text-xs text-amber-700">{t('diff.numbersDiffer')}</span>}
        <StatusChip status={unit.status} />
        {whitespace && <span className="text-xs text-slate-600">{t('diff.whitespaceOnly')}</span>}
        {oldKey !== undefined && (
          <span className="text-xs text-slate-600">
            <Rich text={t('diff.renamedFrom', { key: oldKey })} />
          </span>
        )}
        {outside && <span className="text-xs text-amber-700">{t('diff.changedOutside')}</span>}
        <span className="ml-auto">
          <Tip text={t('help.diff.accept')} align="end">
            <button type="button" onClick={onAccept} className="rounded-md bg-emerald-600 px-3 py-1 text-sm font-medium text-white shadow-sm hover:bg-emerald-700">
              {t('diff.accept')}
            </button>
          </Tip>
        </span>
      </div>
      <div className="mt-2 grid gap-3 md:grid-cols-2">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{parts.length > 0 ? t('diff.sourcePrevNew') : t('diff.source')}</p>
          <p className="mt-1 rounded-md bg-white p-2 leading-relaxed ring-1 ring-slate-200" data-testid="word-diff">
            {parts.length === 0 ? (
              <GlossaryText text={unit.source} hits={hits.source} side="source" marks={marks.source} />
            ) : (
              parts.map((p, i) =>
                p.op === 'same' ? (
                  <GameText key={i} text={p.text} />
                ) : p.op === 'del' ? (
                  <del key={i} className="mr-0.5 rounded-sm bg-rose-100 text-rose-800 decoration-rose-400">
                    <GameText text={whitespace ? p.text.replace(/ /g, '·') : p.text} />
                  </del>
                ) : (
                  <ins key={i} className="rounded-sm bg-emerald-100 text-emerald-800 no-underline">
                    <GameText text={whitespace ? p.text.replace(/ /g, '·') : p.text} />
                  </ins>
                ),
              )
            )}
          </p>
        </div>
        <div>
          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{t('diff.target')}</p>
          <p className="mt-1 rounded-md bg-white p-2 leading-relaxed ring-1 ring-slate-200">
            {unit.target ? <GlossaryText text={unit.target} hits={hits.target} side="target" marks={marks.target} /> : <span className="italic text-slate-400">{t('diff.empty')}</span>}
          </p>
        </div>
      </div>
    </section>
  );
}
