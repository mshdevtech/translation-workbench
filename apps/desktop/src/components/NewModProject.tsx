// New project from installed mods (M9 step 3): choose the original, the references and the existing
// translation from the list; the app reads their packs and makes the project.
import type { CoreMessage } from '@tw/core';
import { useState } from 'react';
import { Tip, useI18n } from '../i18n/index.tsx';
import { type Choices, ROLES, toPacks } from '../logic/mods.ts';
import { useStore } from '../store.ts';
import { FolderField, LangField } from './fields.tsx';
import { ModPicker } from './ModPicker.tsx';

export function NewModProject({ onCancel }: { onCancel: () => void }) {
  const { t, m } = useI18n();
  const createFromMods = useStore((s) => s.createFromMods);
  const [choices, setChoices] = useState<Choices>({});
  const [source, setSource] = useState('');
  const [target, setTarget] = useState('');
  const [folder, setFolder] = useState('');
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<CoreMessage[]>([]);
  const { packs, references } = toPacks(choices);

  const create = async () => {
    setBusy(true);
    setProblems([]);
    try {
      const name = (folder.split(/[\\/]/).filter(Boolean).pop() ?? '').replace(/[^A-Za-z0-9_.-]+/g, '-').replace(/^[^A-Za-z0-9]+/, '');
      setProblems(await createFromMods(folder.trim(), { game: name || 'mod', source, target, references, emptyPolicy: 'fill-source', packs }));
    } finally {
      setBusy(false);
    }
  };

  const missing =
    packs.source.length === 0 ? 'modProject.needSource'
    : references.some((r) => r.lang === '') ? 'modProject.needRefLang'
    : !source || !target ? 'modProject.needLang'
    : !folder.trim() ? 'modProject.needFolder'
    : undefined;

  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-600">{t('modProject.intro')}</p>
      <ModPicker choices={choices} onChange={setChoices} roles={ROLES} />
      <div className="flex flex-wrap items-end gap-3">
        <LangField label={t('newProject.source')} help={t('help.newProject.source')} value={source} onChange={setSource} />
        <LangField label={t('newProject.target')} help={t('help.newProject.target')} value={target} onChange={setTarget} />
        <div className="min-w-64 flex-1">
          <FolderField label={t('newProject.folder')} help={t('help.newProject.folder')} value={folder} onChange={setFolder} />
        </div>
      </div>
      {packs.target !== undefined && (
        <p role="note" className="rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-800 ring-1 ring-amber-200">
          {t('modProject.versionNote')}
        </p>
      )}
      {problems.length > 0 && (
        <ul role="alert" className="list-disc rounded-md bg-rose-50 p-3 pl-7 text-sm text-rose-800 ring-1 ring-rose-200">
          {problems.map((p, i) => (
            <li key={i}>{m(p)}</li>
          ))}
        </ul>
      )}
      <div className="flex items-center justify-end gap-2">
        <p role="status" className="mr-auto text-xs text-slate-600">
          {busy ? t('modProject.creating') : missing && t(missing)}
        </p>
        <Tip text={t('help.newProject.cancel')}>
          <button type="button" onClick={onCancel} disabled={busy} className="rounded-md bg-white px-3 py-1.5 text-sm font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50">
            {t('common.cancel')}
          </button>
        </Tip>
        <Tip text={t('help.modProject.create')} align="end">
          <button type="button" onClick={() => void create()} disabled={missing !== undefined || busy} className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white shadow-sm hover:bg-blue-700 disabled:opacity-50">
            {busy ? t('newProject.creating') : t('newProject.create')}
          </button>
        </Tip>
      </div>
    </div>
  );
}
