// New project (§4 layout, §8 setup): a short form. The app creates the folder, copies in the game
// files it can translate, writes project.yaml and the other project files, then opens the project.
// Language codes are typed by the user (owner decision: no guessing).
import { type CoreMessage, EMPTY_POLICIES, type EmptyPolicy } from '@tw/core';
import { useState } from 'react';
import { backend } from '../backend.ts';
import { PanelHelp, Tip, useI18n } from '../i18n/index.tsx';
import { type NewProjectProgress, useStore } from '../store.ts';

const input = 'w-full rounded-md border border-slate-300 px-2.5 py-1 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100';
const small = 'rounded-md border border-slate-300 px-2 py-1 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100';

/** A folder path: typed, or chosen with the system dialog in the desktop app. */
function FolderField({ label, help, value, onChange, optional = false }: { label: string; help: string; value: string; onChange: (v: string) => void; optional?: boolean }) {
  const t = useI18n((s) => s.t);
  return (
    <label className="block text-xs font-medium text-slate-700">
      {label}
      {optional && <span className="ml-1 font-normal text-slate-400">{t('newProject.optional')}</span>}
      <span className="mt-1 flex gap-2">
        <Tip text={help} block>
          <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={t('newProject.pathPlaceholder')} className={`${input} font-normal`} />
        </Tip>
        {backend.kind === 'tauri' && (
          <Tip text={t('help.newProject.choose')} align="end">
            <button
              type="button"
              onClick={async () => {
                const picked = await backend.pickAnyFolder(label);
                if (picked) onChange(picked);
              }}
              className="shrink-0 rounded-md bg-white px-3 py-1 text-sm font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50"
            >
              {t('newProject.choose')}
            </button>
          </Tip>
        )}
      </span>
    </label>
  );
}

function LangField({ label, help, value, onChange }: { label: string; help: string; value: string; onChange: (v: string) => void }) {
  const t = useI18n((s) => s.t);
  return (
    <label className="block text-xs font-medium text-slate-700">
      {label}
      <Tip text={help} block>
        <input value={value} onChange={(e) => onChange(e.target.value.trim())} placeholder={t('newProject.langPlaceholder')} className={`mt-1 w-24 ${small} font-normal`} />
      </Tip>
    </label>
  );
}

export function NewProject({ onCancel }: { onCancel: () => void }) {
  const { t, m, n } = useI18n();
  const createNew = useStore((s) => s.createNew);
  const [folder, setFolder] = useState('');
  const [game, setGame] = useState('');
  const [gameTouched, setGameTouched] = useState(false);
  const [source, setSource] = useState('');
  const [sourceDir, setSourceDir] = useState('');
  const [target, setTarget] = useState('');
  const [refs, setRefs] = useState<{ id: string; lang: string; dir: string }[]>([]);
  const [baseDir, setBaseDir] = useState('');
  const [versionDir, setVersionDir] = useState('');
  const [versionId, setVersionId] = useState('');
  const [policy, setPolicy] = useState<EmptyPolicy>('fill-source');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<NewProjectProgress | undefined>();
  const [problems, setProblems] = useState<CoreMessage[]>([]);

  const setFolderAndName = (v: string) => {
    setFolder(v);
    if (!gameTouched) setGame((v.split(/[\\/]/).filter(Boolean).pop() ?? '').replace(/[^A-Za-z0-9_.-]+/g, '-'));
  };

  const create = async () => {
    setBusy(true);
    setProblems([]);
    try {
      const base = baseDir.trim() ? { name: target || 'base', ...(versionDir.trim() ? { madeFrom: versionId.trim() || 'older' } : {}) } : undefined;
      const found = await createNew(
        {
          folder: folder.trim(),
          options: { game: game.trim(), source, target, references: refs.map((r) => ({ id: r.id.trim(), lang: r.lang })), base, emptyPolicy: policy },
          sourceDir: sourceDir.trim(),
          refs: refs.map((r) => ({ ...r, id: r.id.trim(), dir: r.dir.trim() })),
          baseDir: baseDir.trim() || undefined,
          versionDir: versionDir.trim() || undefined,
        },
        setProgress,
      );
      setProblems(found);
    } finally {
      setBusy(false);
      setProgress(undefined);
    }
  };

  const ready = folder.trim() && sourceDir.trim() && source && target && game.trim();

  return (
    <section aria-label={t('newProject.title')} className="mt-5 border-t border-slate-200 pt-4">
      <h2 className="flex items-center gap-1.5 text-base font-semibold text-slate-900">
        {t('newProject.title')}
        <PanelHelp text={t('help.newProject.panel')} label={t('common.whatIsThis')} />
      </h2>
      <p className="mt-1 text-xs text-slate-600">{t('newProject.intro')}</p>
      <div className="mt-3 space-y-3">
        <FolderField label={t('newProject.folder')} help={t('help.newProject.folder')} value={folder} onChange={setFolderAndName} />
        <label className="block text-xs font-medium text-slate-700">
          {t('newProject.game')}
          <Tip text={t('help.newProject.game')} block>
            <input
              value={game}
              onChange={(e) => {
                setGame(e.target.value);
                setGameTouched(true);
              }}
              className={`mt-1 ${input} font-normal`}
            />
          </Tip>
        </label>
        <div className="flex flex-wrap items-end gap-3">
          <LangField label={t('newProject.source')} help={t('help.newProject.source')} value={source} onChange={setSource} />
          <div className="min-w-64 flex-1">
            <FolderField label={t('newProject.sourceDir')} help={t('help.newProject.sourceDir')} value={sourceDir} onChange={setSourceDir} />
          </div>
        </div>
        <LangField label={t('newProject.target')} help={t('help.newProject.target')} value={target} onChange={setTarget} />

        <fieldset className="rounded-md bg-slate-50 p-3 ring-1 ring-slate-200">
          <legend className="px-1 text-xs font-medium text-slate-700">
            {t('newProject.references')} <span className="font-normal text-slate-400">{t('newProject.optional')}</span>
          </legend>
          <div className="space-y-2">
            {refs.map((r, i) => (
              <div key={i} className="flex flex-wrap items-end gap-2">
                <label className="block text-xs font-medium text-slate-700">
                  {t('newProject.refId')}
                  <Tip text={t('help.newProject.refId')} block>
                    <input value={r.id} onChange={(e) => setRefs(refs.map((x, j) => (j === i ? { ...x, id: e.target.value } : x)))} className={`mt-1 w-28 ${small} font-normal`} />
                  </Tip>
                </label>
                <LangField label={t('newProject.refLang')} help={t('help.newProject.refLang')} value={r.lang} onChange={(v) => setRefs(refs.map((x, j) => (j === i ? { ...x, lang: v, id: x.id || v } : x)))} />
                <div className="min-w-56 flex-1">
                  <FolderField label={t('newProject.refDir')} help={t('help.newProject.refDir')} value={r.dir} onChange={(v) => setRefs(refs.map((x, j) => (j === i ? { ...x, dir: v } : x)))} />
                </div>
                <Tip text={t('help.newProject.removeRef')} align="end">
                  <button type="button" onClick={() => setRefs(refs.filter((_, j) => j !== i))} className="rounded-md bg-white px-2 py-1 text-xs ring-1 ring-slate-300 hover:bg-slate-50">
                    {t('newProject.removeRef')}
                  </button>
                </Tip>
              </div>
            ))}
            <Tip text={t('help.newProject.addRef')}>
              <button type="button" onClick={() => setRefs([...refs, { id: '', lang: '', dir: '' }])} className="rounded-md bg-white px-2 py-1 text-xs font-medium ring-1 ring-slate-300 hover:bg-slate-50">
                {t('newProject.addRef')}
              </button>
            </Tip>
          </div>
        </fieldset>

        <fieldset className="rounded-md bg-slate-50 p-3 ring-1 ring-slate-200">
          <legend className="px-1 text-xs font-medium text-slate-700">
            {t('newProject.existing')} <span className="font-normal text-slate-400">{t('newProject.optional')}</span>
          </legend>
          <div className="space-y-2">
            <FolderField label={t('newProject.baseDir')} help={t('help.newProject.baseDir')} value={baseDir} onChange={setBaseDir} optional />
            {baseDir.trim() && (
              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-56 flex-1">
                  <FolderField label={t('newProject.versionDir')} help={t('help.newProject.versionDir')} value={versionDir} onChange={setVersionDir} optional />
                </div>
                {versionDir.trim() && (
                  <label className="block text-xs font-medium text-slate-700">
                    {t('newProject.versionId')}
                    <Tip text={t('help.newProject.versionId')} block>
                      <input value={versionId} onChange={(e) => setVersionId(e.target.value)} placeholder={t('newProject.versionPlaceholder')} className={`mt-1 w-32 ${small} font-normal`} />
                    </Tip>
                  </label>
                )}
              </div>
            )}
            {baseDir.trim() && !versionDir.trim() && (
              <p role="note" className="rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-800 ring-1 ring-amber-200">
                {t('newProject.versionHint')}
              </p>
            )}
          </div>
        </fieldset>

        <label className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-700">
          {t('newProject.emptyPolicy')}
          <Tip text={t('help.newProject.emptyPolicy')}>
            <select value={policy} onChange={(e) => setPolicy(e.target.value as EmptyPolicy)} className={`${small} bg-white font-normal`}>
              {EMPTY_POLICIES.map((p) => (
                <option key={p} value={p}>
                  {t(`newProject.policy.${p}`)}
                </option>
              ))}
            </select>
          </Tip>
        </label>
      </div>

      {problems.length > 0 && (
        <div role="alert" className="mt-3 rounded-md bg-rose-50 p-3 text-sm text-rose-800 ring-1 ring-rose-200">
          <ul className="list-disc pl-5">
            {problems.map((p, i) => (
              <li key={i}>{m(p)}</li>
            ))}
          </ul>
        </div>
      )}
      {progress && (
        <p role="status" className="mt-3 text-sm text-slate-600">
          {t('newProject.copying', { step: t(`newProject.step.${progress.step}`), done: n(progress.done), total: n(progress.total) })}
        </p>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <Tip text={t('help.newProject.cancel')}>
          <button type="button" onClick={onCancel} disabled={busy} className="rounded-md bg-white px-3 py-1.5 text-sm font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50">
            {t('common.cancel')}
          </button>
        </Tip>
        <Tip text={t('help.newProject.create')}>
          <button type="button" onClick={() => void create()} disabled={!ready || busy} className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white shadow-sm hover:bg-blue-700 disabled:opacity-50">
            {busy ? t('newProject.creating') : t('newProject.create')}
          </button>
        </Tip>
      </div>
    </section>
  );
}
