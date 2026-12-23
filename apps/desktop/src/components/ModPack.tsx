// "Build mod" on the Export page (M9 step 2): the finished translation mod with one button. The
// mods it is made from are chosen on the Game mods page.
import { packFileName, type Project } from '@tw/core';
import { useState } from 'react';
import { PanelHelp, Rich, Tip, useI18n } from '../i18n/index.tsx';
import { installPlace } from '../mods.ts';
import { useStore } from '../store.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';

const plain = 'shrink-0 self-start rounded-md bg-white px-3 py-1 text-sm font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:opacity-50';
const primary = 'rounded-md bg-blue-600 px-4 py-1.5 font-medium text-white shadow-sm hover:bg-blue-700 disabled:opacity-50';

/** What is left to improve before a build or an export; it stops neither. */
export function WarningsNote({ onShow }: { onShow: (filter: string) => void }) {
  const { t, n } = useI18n();
  const summary = useStore((s) => s.qa?.summary);
  if (!summary || summary.warningRows === 0) return null;
  const link = (filter: string, label: string) => (
    <Tip text={t('help.warningsNote.show')}>
      <button type="button" className="font-medium underline" onClick={() => onShow(filter)}>
        {label}
      </button>
    </Tip>
  );
  return (
    <p className="rounded-md bg-amber-50 p-2 text-amber-900 ring-1 ring-amber-200" data-testid="warnings-note">
      {t('warningsNote.text', { count: n(summary.warningRows) })} {link('qa-warning', t('warningsNote.show'))}
      {summary.languageRows > 0 && (
        <>
          <br />
          {t('warningsNote.language', { count: n(summary.languageRows) })} {link('qa-language', t('warningsNote.show'))}
        </>
      )}
    </p>
  );
}

export function ModPack({ project, onShowErrors, onShowQa, onMods }: { project: Project; onShowErrors: () => void; onShowQa: (filter: string) => void; onMods: () => void }) {
  const { t, n, m, time } = useI18n();
  const root = useStore((s) => s.root) ?? '';
  const { modBusy, built, installedMod, modError, runBuild, runInstall } = useStore();
  const packs = project.config.packs;
  const mine = useStore((s) => s.projectState.installed?.place);
  const [install, setInstall] = useState<{ place: string; replaces: boolean } | undefined>();
  const [noGame, setNoGame] = useState(false);
  const askInstall = async () => {
    if (!packs) return;
    const found = await installPlace(packs).catch(() => undefined);
    setNoGame(!found);
    setInstall(found);
  };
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
          <WarningsNote onShow={onShowQa} />
          <div className="flex items-center gap-2">
            <Tip text={t('help.mod.build')}>
              <button type="button" className={primary} disabled={modBusy !== undefined} onClick={() => void runBuild()}>
                {modBusy === 'build' ? t('mod.building') : t('mod.build')}
              </button>
            </Tip>
            <Tip text={t('help.mod.install')}>
              <button type="button" className={plain.replace('self-start ', '').replace('py-1 ', 'py-1.5 ')} disabled={modBusy !== undefined} onClick={() => void askInstall()}>
                {modBusy === 'install' ? t('mod.installing') : t('mod.install')}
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
      {installedMod && (
        <div role="status" className="space-y-1 rounded-md bg-emerald-50 p-2 text-emerald-900 ring-1 ring-emerald-200" data-testid="installed-mod">
          <p>{t('mod.installed', { name: installedMod.path.split(/[\\/]/).at(-1)!, at: time(installedMod.at) })}</p>
          <p>{t('mod.installedNext')}</p>
          {installedMod.backup && <p className="select-text break-all text-slate-700">{t('mod.installedBackup', { path: installedMod.backup })}</p>}
        </div>
      )}
      {noGame && (
        <p role="alert" className="text-rose-800">
          {t('mod.installNoGame')}
        </p>
      )}
      {install && packs && (
        <ConfirmDialog
          title={t('mod.installTitle')}
          confirmLabel={t('mod.installConfirm')}
          confirmHelp={t('help.mod.installConfirm')}
          onCancel={() => setInstall(undefined)}
          onConfirm={() => {
            setInstall(undefined);
            void runInstall(install.place);
          }}
        >
          <p>
            <Rich text={t('mod.installBody', { name: packFileName(install.place), game: install.place.slice(5, install.place.indexOf('/')) })} />
          </p>
          {install.replaces && <p className="mt-2">{t(mine === install.place ? 'mod.installReplaceOwn' : 'mod.installReplace')}</p>}
          {packs.target?.startsWith('workshop:') && <p className="mt-2">{t('mod.installWorkshop')}</p>}
        </ConfirmDialog>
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
