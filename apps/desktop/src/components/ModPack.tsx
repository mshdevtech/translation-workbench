// "Build mod" on the Export page (M9 step 2): the finished translation mod with one button. The
// mods it is made from are chosen on the Game mods page.
import { packFileName, type Project } from '@tw/core';
import { PanelHelp, Rich, Tip, useI18n } from '../i18n/index.tsx';
import { useStore } from '../store.ts';

const plain = 'shrink-0 self-start rounded-md bg-white px-3 py-1 text-sm font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:opacity-50';
const primary = 'rounded-md bg-blue-600 px-4 py-1.5 font-medium text-white shadow-sm hover:bg-blue-700 disabled:opacity-50';

export function ModPack({ project, onShowErrors, onMods }: { project: Project; onShowErrors: () => void; onMods: () => void }) {
  const { t, n, m, time } = useI18n();
  const root = useStore((s) => s.root) ?? '';
  const { modBusy, built, modError, runBuild } = useStore();
  const packs = project.config.packs;
  return (
    <section className="mx-auto max-w-2xl space-y-3 rounded-xl bg-white p-5 text-sm shadow-sm ring-1 ring-slate-200" aria-label={t('mod.title')}>
      <div className="flex items-center gap-2">
        <h2 className="text-base font-semibold text-slate-900">{t('mod.title')}</h2>
        <PanelHelp text={t('help.mod.panel')} label={t('common.whatIsThis')} />
      </div>
      {!packs ? (
        <>
          <p className="text-slate-700">{t('mod.intro')}</p>
          <Tip text={t('help.nav.mods')}>
            <button type="button" className={primary} onClick={onMods}>
              {t('gameMods.choose')}
            </button>
          </Tip>
        </>
      ) : (
        <>
          <dl className="space-y-1 text-slate-700">
            <div>
              <dt className="inline font-medium">{t('mod.source')}: </dt>
              <dd className="inline">{packs.source.map(packFileName).join(', ')}</dd>
            </div>
            <div>
              <dt className="inline font-medium">{t('mod.target')}: </dt>
              <dd className="inline">{packs.target === undefined ? t('mod.scratch') : packFileName(packs.target)}</dd>
            </div>
          </dl>
          <div className="flex items-center gap-2">
            <Tip text={t('help.mod.build')}>
              <button type="button" className={primary} disabled={modBusy !== undefined} onClick={() => void runBuild()}>
                {modBusy === 'build' ? t('mod.building') : t('mod.build')}
              </button>
            </Tip>
            <Tip text={t('help.mod.change')}>
              <button type="button" className={plain} disabled={modBusy !== undefined} onClick={onMods}>
                {t('mod.change')}
              </button>
            </Tip>
          </div>
        </>
      )}
      {built && (
        <div role="status" className="space-y-1 text-emerald-800">
          <p>{t('mod.built', { at: time(built.at), files: n(built.files), translated: n(built.translated), kept: n(built.kept) })}</p>
          <p className="select-text break-all rounded bg-slate-50 px-2 py-1 font-mono text-xs text-slate-700">{`${root}/${built.path}`.replaceAll('/', root.includes('\\') ? '\\' : '/')}</p>
          <p className="text-slate-600">
            <Rich text={t('mod.fallback', { count: built.fallback })} /> {built.leftOut > 0 && t('mod.leftOut', { count: built.leftOut })}
          </p>
        </div>
      )}
      {modError && (
        <p role="alert" className="text-rose-800">
          {m(modError)}{' '}
          {modError.code === 'export.qaErrors' && (
            <Tip text={t('help.export.showErrors')}>
              <button type="button" className="font-medium underline" onClick={onShowErrors}>
                {t('export.showErrors')}
              </button>
            </Tip>
          )}
        </p>
      )}
    </section>
  );
}
