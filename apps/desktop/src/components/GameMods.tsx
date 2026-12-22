// The "Game mods" page (M9 step 3): which installed mods the project works with, what each is for,
// and whether one of them was updated. Building the finished mod is on the Export page.
import { packFileName, type Project } from '@tw/core';
import { useState } from 'react';
import { PanelHelp, Tip, useI18n } from '../i18n/index.tsx';
import { fromPacks, packStates, toPacks } from '../logic/mods.ts';
import { useStore } from '../store.ts';
import { CarryWork } from './CarryWork.tsx';
import { ModSteps } from './ModSteps.tsx';
import { ModUpdates } from './ModUpdates.tsx';

const plain = 'shrink-0 self-start rounded-md bg-white px-3 py-1.5 text-sm font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:opacity-50';
const primary = 'rounded-md bg-blue-600 px-4 py-1.5 text-sm font-medium text-white shadow-sm hover:bg-blue-700 disabled:opacity-50';

function ChooseForm({ project, onDone }: { project: Project; onDone: (() => void) | undefined }) {
  const { t } = useI18n();
  const { modBusy, runConnect } = useStore();
  const { packs: old, languages } = project.config;
  const [choices, setChoices] = useState(() => fromPacks(old, languages.reference));
  const { packs, references } = toPacks(choices, languages.reference, old?.references);
  const missing = packs.source.length === 0 ? 'modProject.needSource' : references.some((r) => r.lang === '') ? 'modProject.needRefLang' : undefined;
  // References that are not from installed mods yet: their text will be replaced.
  const replaced = references.filter((r) => r.lang !== '' && languages.reference.some((x) => x.id === r.id) && !old?.references[r.id]);
  return (
    <div className="space-y-3">
      <ModSteps choices={choices} onChange={setChoices} references={languages.reference} />
      {replaced.length > 0 && (
        <p role="note" className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-200">
          {t('gameMods.replaceRef', { refs: replaced.map((r) => r.id).join(', ') })}
        </p>
      )}
      <div className="flex items-center justify-end gap-2">
        {missing && <p className="mr-auto text-xs text-slate-600">{t(missing)}</p>}
        {onDone && (
          <Tip text={t('help.mod.cancel')}>
            <button type="button" className={plain} disabled={modBusy !== undefined} onClick={onDone}>
              {t('common.cancel')}
            </button>
          </Tip>
        )}
        <Tip text={t('help.mod.connect')} align="end">
          <button type="button" className={primary} disabled={modBusy !== undefined || missing !== undefined} onClick={() => void runConnect(packs, references).then((ok) => ok && onDone?.())}>
            {modBusy === 'connect' ? t('mod.connecting') : t('mod.connect')}
          </button>
        </Tip>
      </div>
    </div>
  );
}

export function GameModsView({ project, onExport, onTranslate }: { project: Project; onExport: () => void; onTranslate: () => void }) {
  const { t, n, m } = useI18n();
  const { modBusy, connected, modError, installed, runModUpdate } = useStore();
  const [editing, setEditing] = useState(false);
  const packs = project.config.packs;
  const titles = new Map((packs ? packStates(packs, {}, installed ?? []) : []).map((s) => [s.place, s.title]));
  const name = (place: string) => titles.get(place) ?? installed?.find((x) => x.place === place)?.title ?? packFileName(place);
  const filled = connected?.imported;
  const parts = packs && [
    { key: 'steps.source', note: 'gameMods.source', items: packs.source.map(name) },
    { key: 'steps.target', note: 'gameMods.target', items: packs.target === undefined ? [t('steps.none')] : [name(packs.target)] },
    { key: 'steps.reference', note: 'gameMods.reference', items: Object.entries(packs.references).flatMap(([id, places]) => places.map((p) => `${name(p)} (${id})`)) },
  ];
  return (
    <div className="h-full overflow-y-auto bg-slate-50 p-6">
      {/* The project is replaced when the import ends, so nothing may be edited meanwhile. */}
      {(modBusy === 'connect' || modBusy === 'carry') && <div className="fixed inset-0 z-50 cursor-wait bg-slate-900/10" />}
      <section className="mx-auto max-w-4xl space-y-4 rounded-xl bg-white p-5 text-sm shadow-sm ring-1 ring-slate-200" aria-label={t('nav.mods')}>
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
            {t('nav.mods')}
            <PanelHelp text={t('help.gameMods.panel')} label={t('common.whatIsThis')} />
          </h2>
          <p className="mt-1 text-slate-600">{t('gameMods.intro')}</p>
        </div>
        {connected && !editing && (
          <div role="status" className="space-y-2 rounded-lg bg-emerald-50 p-3 text-emerald-900 ring-1 ring-emerald-200">
            <p className="font-medium">{t('gameMods.done')}</p>
            <ul className="list-disc space-y-0.5 pl-5">
              {connected.added.length + connected.kept.length === 0 && <li>{t('gameMods.nothingNew')}</li>}
              {connected.added.length > 0 && <li>{t('mod.added', { count: connected.added.length, rows: n(connected.addedRows) })}</li>}
              {filled && <li>{t('mod.filled', { count: filled.unchanged + filled.changed + filled.whitespaceOnly + filled.renamed, review: n(filled.changed + filled.renamed), left: n(filled.added) })}</li>}
              {connected.kept.length > 0 && <li>{t('mod.kept', { count: connected.kept.length })}</li>}
            </ul>
            <div className="flex gap-2">
              <Tip text={t('help.nav.translate')}>
                <button type="button" className={plain} onClick={onTranslate}>
                  {t('gameMods.toTranslate')}
                </button>
              </Tip>
              <Tip text={t('help.mod.build')}>
                <button type="button" className={plain} onClick={onExport}>
                  {t('gameMods.toBuild')}
                </button>
              </Tip>
            </div>
          </div>
        )}
        {connected && !editing && connected.extra.length > 0 && (
          <div role="note" className="flex items-center gap-3 rounded-lg bg-amber-50 p-3 text-amber-900 ring-1 ring-amber-200">
            <p className="min-w-0 flex-1">{t('gameMods.extra', { count: connected.extra.length })}</p>
            <Tip text={t('help.gameMods.extra')} align="end">
              <button type="button" className={plain} disabled={modBusy !== undefined} onClick={() => void runModUpdate()}>
                {modBusy === 'update' ? t('mod.connecting') : t('gameMods.dropExtra')}
              </button>
            </Tip>
          </div>
        )}
        {!parts || editing ? (
          <ChooseForm project={project} onDone={packs ? () => setEditing(false) : undefined} />
        ) : (
          <>
            <dl className="space-y-3">
              {parts.map((p) => (
                <div key={p.key}>
                  <dt className="font-medium text-slate-900">
                    {t(p.key)} <span className="font-normal text-slate-500">{t(p.note)}</span>
                  </dt>
                  {(p.items.length > 0 ? p.items : [t('gameMods.noReference')]).map((x) => (
                    <dd key={x} className="ml-4 text-slate-700">
                      {x}
                    </dd>
                  ))}
                </div>
              ))}
            </dl>
            {/* The note above already offers the same step. */}
            {!connected?.extra.length && <ModUpdates packs={packs!} />}
            <Tip text={t('help.mod.change')}>
              <button type="button" className={plain} disabled={modBusy !== undefined} onClick={() => setEditing(true)}>
                {t('mod.change')}
              </button>
            </Tip>
          </>
        )}
        {packs && !editing && <CarryWork />}
        {modError && modError.code !== 'export.qaErrors' && (
          <p role="alert" className="text-rose-800">
            {m(modError)}
          </p>
        )}
      </section>
    </div>
  );
}
