// "Take translations from another project" (M9): work done in an older folder of the same mod.
import { useState } from 'react';
import { PanelHelp, Tip, useI18n } from '../i18n/index.tsx';
import { useStore } from '../store.ts';
import { FolderField } from './fields.tsx';

export function CarryWork() {
  const { t, n, m } = useI18n();
  const { modBusy, carried, carryError, runCarry } = useStore();
  const [folder, setFolder] = useState('');
  const path = folder.trim();
  return (
    <section className="space-y-2 border-t border-slate-200 pt-4" aria-label={t('carry.title')}>
      <h3 className="flex items-center gap-2 font-medium text-slate-900">
        {t('carry.title')}
        <PanelHelp text={t('help.carry.panel')} label={t('common.whatIsThis')} />
      </h3>
      <p className="text-slate-600">{t('carry.intro')}</p>
      <FolderField label={t('carry.folder')} help={t('help.carry.folder')} value={folder} onChange={setFolder} />
      <Tip text={t('help.carry.run')}>
        <button
          type="button"
          disabled={path === '' || modBusy !== undefined}
          onClick={() => void runCarry(path)}
          className="rounded-md bg-white px-3 py-1.5 text-sm font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:opacity-50"
        >
          {modBusy === 'carry' ? t('carry.running') : t('carry.run')}
        </button>
      </Tip>
      {carried && (
        <p role="status" className="rounded-lg bg-emerald-50 p-3 text-emerald-900 ring-1 ring-emerald-200">
          {t('carry.done', { taken: n(carried.taken), review: n(carried.review), drafts: n(carried.drafts) })}
        </p>
      )}
      {carryError && (
        <p role="alert" className="text-rose-800">
          {m(carryError)}
        </p>
      )}
    </section>
  );
}
