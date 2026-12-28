// After a row is translated, reviewed, kept as is or gets its draft: the other rows with the same
// original, offered the same in one click (§8 "Group edit"). The offer waits over the page, blocks
// nothing and goes with the next change. "Show" lists the rows; those with another translation are
// there but not ticked.
import { useEffect, useMemo, useState } from 'react';
import type { Unit } from '@tw/core';
import { Rich, Tip, useI18n } from '../i18n/index.tsx';
import { shownStatus } from '../logic/files.ts';
import { openOffer, type SimilarOffer, useStore } from '../store.ts';
import { GameText, OriginalLine, StatusChip } from './cells.tsx';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { shortName } from './FileList.tsx';

const SHOWN = 300;

export function SimilarNotice() {
  const { t } = useI18n();
  const similar = useStore((s) => s.similar);
  const project = useStore((s) => s.project);
  const { applySimilar, dismissSimilar } = useStore.getState();
  const [listed, setListed] = useState<SimilarOffer | undefined>();
  if (!similar || similar.project !== project) return null;
  const rows = openOffer(similar);
  if (rows.length === 0) return null;
  const chosen = rows.filter((r) => r.chosen).length;
  return (
    <>
      <div role="status" className="flex max-w-full flex-wrap items-center gap-3 rounded-lg bg-white px-4 py-2 text-sm text-slate-800 shadow-lg ring-1 ring-blue-300">
        <span>
          <Rich text={chosen > 0 ? t('similar.offer', { count: chosen }) : t('similar.other', { count: rows.length })} />
          {chosen > 0 && rows.length > chosen && <span className="text-slate-500"> {t('similar.plusOther', { count: rows.length - chosen })}</span>}
        </span>
        {chosen > 0 && (
          <Tip text={t('help.similar.apply')}>
            <button type="button" onClick={() => applySimilar()} className="rounded-md bg-blue-600 px-3 py-1 font-medium text-white shadow-sm hover:bg-blue-700">
              {t('similar.apply', { count: chosen })}
            </button>
          </Tip>
        )}
        <Tip text={t('help.similar.show')}>
          <button type="button" onClick={() => setListed(similar)} className="underline">
            {t('similar.show')}
          </button>
        </Tip>
        <Tip text={t('help.similar.dismiss')} align="end">
          <button type="button" onClick={dismissSimilar} className="text-slate-500 underline">
            {t('common.dismiss')}
          </button>
        </Tip>
      </div>
      {listed === similar && <SimilarDialog offer={similar} onClose={() => setListed(undefined)} />}
    </>
  );
}

function SimilarDialog({ offer, onClose }: { offer: SimilarOffer; onClose: () => void }) {
  const { t } = useI18n();
  const applySimilar = useStore((s) => s.applySimilar);
  const rows = useMemo(() => openOffer(offer), [offer]);
  const [picked, setPicked] = useState<ReadonlySet<Unit>>(() => new Set(rows.filter((r) => r.chosen).map((r) => r.unit)));
  useEffect(() => setPicked(new Set(rows.filter((r) => r.chosen).map((r) => r.unit))), [rows]);
  const toggle = (u: Unit) => {
    const next = new Set(picked);
    if (!next.delete(u)) next.add(u);
    setPicked(next);
  };
  return (
    <ConfirmDialog
      wide
      title={t('similar.title', { count: rows.length })}
      confirmLabel={t('similar.apply', { count: picked.size })}
      confirmHelp={t('help.similar.apply')}
      onCancel={onClose}
      onConfirm={() => {
        applySimilar(picked);
        onClose();
      }}
    >
      <p>{t('similar.body')}</p>
      <div className="mt-2 flex gap-3 text-xs">
        <Tip text={t('help.similar.all')}>
          <button type="button" className="underline" onClick={() => setPicked(new Set(rows.map((r) => r.unit)))}>
            {t('fixAll.all')}
          </button>
        </Tip>
        <Tip text={t('help.fixAll.noneButton')}>
          <button type="button" className="underline" onClick={() => setPicked(new Set())}>
            {t('fixAll.noneButton')}
          </button>
        </Tip>
      </div>
      <ul className="mt-2 space-y-1 text-xs" aria-label={t('similar.list')}>
        {rows.slice(0, SHOWN).map(({ unit, next }) => (
          <li key={`${unit.file}\u0000${unit.key}`} className="flex gap-2 rounded bg-slate-50 p-1.5">
            <Tip text={t('help.similar.row')}>
              <input type="checkbox" className="mt-0.5" aria-label={t('fixAll.rowLabel', { key: unit.key })} checked={picked.has(unit)} onChange={() => toggle(unit)} />
            </Tip>
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-x-2 text-[10px] text-slate-500">
                <span className="font-medium">{shortName(unit.file).name}</span>
                <span className="break-all font-mono">{unit.key}</span>
                <StatusChip status={shownStatus(unit)} />
              </p>
              <OriginalLine text={unit.source} />
              {unit.target !== '' && <p className={unit.target === next.target ? '' : 'text-rose-700 line-through decoration-rose-300'}><GameText text={unit.target} /></p>}
              {unit.target !== next.target && <p className="text-emerald-800"><GameText text={next.target || unit.source} /></p>}
            </div>
          </li>
        ))}
      </ul>
      {rows.length > SHOWN && <p className="mt-1 text-xs text-slate-500">{t('fixAll.more', { count: rows.length - SHOWN })}</p>}
    </ConfirmDialog>
  );
}
