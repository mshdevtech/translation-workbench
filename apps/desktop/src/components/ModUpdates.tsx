// Tells that an installed mod of the project was updated since the project took it, and takes the
// new version in (M9 step 3). Shown on Home and next to "Build mod".
import type { PacksConfig } from '@tw/core';
import { Tip, useI18n } from '../i18n/index.tsx';
import { packStates } from '../logic/mods.ts';
import { useStore } from '../store.ts';

/** `quiet` shows nothing unless there is something to do. */
export function ModUpdates({ packs, quiet = false }: { packs: PacksConfig; quiet?: boolean }) {
  const { t, m, day } = useI18n();
  const { installed, projectState, modBusy, updateError, runModUpdate } = useStore();
  if (!installed) return null;
  const states = packStates(packs, projectState.packs ?? {}, installed);
  const date = (s: number) => day(new Date(s * 1000));
  const newer = states.some((s) => s.newer);
  const unknown = states.some((s) => s.updated !== undefined && s.taken === undefined);
  if (quiet && !newer && !updateError && states.every((s) => s.waiting === undefined)) return null;
  return (
    <section aria-label={t('modUpdate.title')} className={`space-y-2 rounded-lg p-3 text-sm ring-1 ${newer ? 'bg-amber-50 ring-amber-200' : 'bg-slate-50 ring-slate-200'}`}>
      {/* The project is replaced when the update ends, so nothing may be edited meanwhile. */}
      {modBusy === 'update' && <div className="fixed inset-0 z-50 cursor-wait bg-slate-900/10" />}
      <ul className="space-y-1">
        {states.map((s) => (
          <li key={s.place}>
            <span className="font-medium text-slate-900">{s.title}</span>{' '}
            <span className={s.newer ? 'text-amber-900' : 'text-slate-600'}>
              {s.updated === undefined ? t('modUpdate.missing')
              : s.newer ? (s.taken ? t('modUpdate.newer', { date: date(s.updated), taken: date(s.taken) }) : t('modUpdate.differs', { date: date(s.updated) }))
              : s.taken === undefined ? t('picker.updated', { date: date(s.updated) })
              : t('modUpdate.current', { date: date(s.updated) })}
            </span>
            {s.waiting !== undefined && <span className="ml-1 text-amber-900">{t('modUpdate.waiting', { date: date(s.waiting) })}</span>}
          </li>
        ))}
      </ul>
      {(newer || unknown) && (
        <Tip text={t('help.modUpdate.take')}>
          <button
            type="button"
            disabled={modBusy !== undefined}
            onClick={() => void runModUpdate()}
            className="rounded-md bg-white px-3 py-1 text-sm font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:opacity-50"
          >
            {modBusy === 'update' ? t('mod.connecting') : t('modUpdate.take')}
          </button>
        </Tip>
      )}
      {updateError && (
        <p role="alert" className="text-rose-800">
          {m(updateError)}
        </p>
      )}
    </section>
  );
}
