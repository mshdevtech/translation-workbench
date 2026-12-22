// "Build mod" on the Export page (M9 step 2): choose the packs of the original mod and of the
// existing translation once, then build the finished translation mod with one button.
import { packFileName, type Project } from '@tw/core';
import { useState } from 'react';
import { PanelHelp, Rich, Tip, useI18n } from '../i18n/index.tsx';
import { fromPacks, toPacks } from '../logic/mods.ts';
import { useStore } from '../store.ts';
import { ModPicker } from './ModPicker.tsx';
import { ModUpdates } from './ModUpdates.tsx';

const plain = 'shrink-0 self-start rounded-md bg-white px-3 py-1 text-sm font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:opacity-50';
const primary = 'rounded-md bg-blue-600 px-4 py-1.5 font-medium text-white shadow-sm hover:bg-blue-700 disabled:opacity-50';

const FORM_ROLES = ['source', 'target'] as const;

function ConnectForm({ project, onDone }: { project: Project; onDone: (() => void) | undefined }) {
  const t = useI18n((s) => s.t);
  const { modBusy, runConnect } = useStore();
  const old = project.config.packs;
  const [choices, setChoices] = useState(() => fromPacks(old));
  const { packs } = toPacks(choices);
  const connect = async () => {
    if (await runConnect({ ...packs, references: old?.references ?? {} })) onDone?.();
  };
  return (
    <div className="space-y-3">
      <ModPicker choices={choices} onChange={setChoices} roles={FORM_ROLES} />
      <div className="flex gap-2">
        <Tip text={t('help.mod.connect')}>
          <button type="button" className={primary} disabled={modBusy !== undefined || packs.source.length === 0} onClick={() => void connect()}>
            {modBusy === 'connect' ? t('mod.connecting') : t('mod.connect')}
          </button>
        </Tip>
        {onDone && (
          <Tip text={t('help.mod.cancel')}>
            <button type="button" className={plain} disabled={modBusy !== undefined} onClick={onDone}>
              {t('common.cancel')}
            </button>
          </Tip>
        )}
      </div>
    </div>
  );
}

export function ModPack({ project, onShowErrors }: { project: Project; onShowErrors: () => void }) {
  const { t, n, m, time } = useI18n();
  const root = useStore((s) => s.root) ?? '';
  const { modBusy, connected, built, modError, runBuild } = useStore();
  const [editing, setEditing] = useState(false);
  const packs = project.config.packs;
  const filled = connected?.imported;
  return (
    <section className="mx-auto max-w-4xl space-y-3 rounded-xl bg-white p-5 text-sm shadow-sm ring-1 ring-slate-200" aria-label={t('mod.title')}>
      {/* The project is replaced when connecting ends, so nothing may be edited meanwhile. */}
      {modBusy === 'connect' && <div className="fixed inset-0 z-50 cursor-wait bg-slate-900/10" />}
      <div className="flex items-center gap-2">
        <h2 className="text-base font-semibold text-slate-900">{t('mod.title')}</h2>
        <PanelHelp text={t('help.mod.panel')} label={t('common.whatIsThis')} />
      </div>
      {!packs || editing ? (
        <>
          <p className="text-slate-700">{t('mod.intro')}</p>
          <ConnectForm project={project} onDone={packs ? () => setEditing(false) : undefined} />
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
          <ModUpdates packs={packs} />
          <div className="flex items-center gap-2">
            <Tip text={t('help.mod.build')}>
              <button type="button" className={primary} disabled={modBusy !== undefined} onClick={() => void runBuild()}>
                {modBusy === 'build' ? t('mod.building') : t('mod.build')}
              </button>
            </Tip>
            <Tip text={t('help.mod.change')}>
              <button type="button" className={plain} disabled={modBusy !== undefined} onClick={() => setEditing(true)}>
                {t('mod.change')}
              </button>
            </Tip>
          </div>
        </>
      )}
      {connected && !built && (
        <ul role="status" className="list-disc space-y-0.5 pl-5 text-slate-700">
          <li>{t('mod.added', { count: connected.added.length, rows: n(connected.addedRows) })}</li>
          {filled && <li>{t('mod.filled', { count: filled.unchanged + filled.changed + filled.whitespaceOnly + filled.renamed, review: n(filled.changed + filled.renamed), left: n(filled.added) })}</li>}
          <li>{t('mod.kept', { count: connected.kept.length })}</li>
          {connected.changed.length > 0 && <li className="text-amber-800">{t('mod.changed', { count: connected.changed.length })}</li>}
        </ul>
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
