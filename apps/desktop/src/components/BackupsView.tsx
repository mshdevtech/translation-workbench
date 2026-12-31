// Backups (§8): the list of them, making one by hand, and putting the project back. What restoring
// would change is counted and shown before anything is written; the present state is backed up first.
import { type BackupDiff, type BackupInfo, type CoreMessage, messageOf } from '@tw/core';
import { useEffect, useState } from 'react';
import { PanelHelp, Tip, useI18n } from '../i18n/index.tsx';
import { useStore } from '../store.ts';
import { useUi } from '../ui.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';

const button = 'rounded-md bg-white px-2 py-1 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:opacity-40';

export function BackupsView() {
  const { t, n, m, date } = useI18n();
  const { backups, backupBusy, autoBackup, setAutoBackup, loadBackups, backupNow, compareBackup, restore, deleteBackup } = useStore();
  const blocked = useStore((s) => s.running !== undefined || s.modBusy !== undefined);
  const [name, setName] = useState('');
  const [error, setError] = useState<CoreMessage | undefined>();
  const [said, setSaid] = useState<string | undefined>();
  const [comparing, setComparing] = useState<string | undefined>();
  const [asked, setAsked] = useState<{ info: BackupInfo; diff: BackupDiff } | undefined>();
  const [removing, setRemoving] = useState<BackupInfo | undefined>();
  useEffect(() => void loadBackups().catch((e: unknown) => setError(messageOf(e))), [loadBackups]);

  const attempt = async (job: () => Promise<string | undefined>) => {
    setError(undefined);
    setSaid(undefined);
    try {
      setSaid(await job());
    } catch (e) {
      setError(messageOf(e));
    }
  };
  const busy = blocked || backupBusy !== undefined || comparing !== undefined;
  const make = () =>
    attempt(async () => {
      await backupNow('manual', name);
      setName('');
      return t('backups.made');
    });
  const compare = (info: BackupInfo) =>
    attempt(async () => {
      setComparing(info.id);
      try {
        setAsked({ info, diff: await compareBackup(info) });
      } finally {
        setComparing(undefined);
      }
      return undefined;
    });
  const putBack = (info: BackupInfo) => {
    setAsked(undefined);
    void attempt(async () => {
      await restore(info);
      return t('backups.restored', { at: date(new Date(info.at)) });
    });
  };
  const megabytes = (size: number) => t('backups.size', { mb: n(Math.max(0.1, Math.round(size / 104857.6) / 10)) });
  const why = (b: BackupInfo) => (b.rows > 0 ? t('backups.reasonRows', { reason: t(`backups.reason.${b.reason}`), rows: t('backups.rows', { count: b.rows }) }) : t(`backups.reason.${b.reason}`));

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-2">
        <h2 className="text-sm font-semibold text-slate-900">{t('nav.backups')}</h2>
        <PanelHelp text={t('help.backups.panel')} label={t('common.whatIsThis')} />
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy) void make();
          }}
        >
          <Tip text={t('help.backups.name')}>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={100}
              placeholder={t('backups.name')}
              aria-label={t('backups.name')}
              className="w-64 rounded-md border border-slate-300 px-2.5 py-1 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
          </Tip>
          <Tip text={t('help.backups.make')}>
            <button type="submit" disabled={busy} className="rounded-md bg-blue-600 px-3 py-1 text-sm font-medium text-white shadow-sm hover:bg-blue-700 disabled:opacity-50">
              {backupBusy === 'backup' ? t('backups.making') : t('backups.make')}
            </button>
          </Tip>
        </form>
        <Tip text={t('help.backups.auto')} align="end">
          <label className="ml-auto flex items-center gap-1.5 text-sm text-slate-700">
            <input type="checkbox" checked={autoBackup} onChange={(e) => setAutoBackup(e.target.checked)} />
            {t('backups.auto')}
          </label>
        </Tip>
      </div>
      {error && (
        <p role="alert" className="border-b border-rose-200 bg-rose-50 px-4 py-1.5 text-xs text-rose-800">
          {m(error)}
        </p>
      )}
      {(said || backupBusy === 'restore') && (
        <p role="status" className="border-b border-emerald-200 bg-emerald-50 px-4 py-1.5 text-xs text-emerald-900">
          {backupBusy === 'restore' ? t('backups.restoring') : said}
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {!backups ? (
          <p className="p-6 text-sm text-slate-500">{t('backups.loading')}</p>
        ) : backups.length === 0 ? (
          <p className="p-6 text-sm text-slate-600">{t('backups.none')}</p>
        ) : (
          <ul aria-label={t('nav.backups')} className="divide-y divide-slate-100">
            {backups.map((b) => (
              <li key={b.id} className="flex items-center gap-4 px-4 py-2 text-sm hover:bg-slate-50">
                <span className="w-44 shrink-0 tabular-nums text-slate-900">{date(new Date(b.at))}</span>
                <span className="min-w-0 flex-1 truncate text-slate-600">
                  {b.name && <b className="mr-2 font-medium text-slate-900">{b.name}</b>}
                  {why(b)}
                </span>
                <span className="shrink-0 text-xs tabular-nums text-slate-500">{megabytes(b.size)}</span>
                <Tip text={t('help.backups.restore')} align="end">
                  <button type="button" disabled={busy} onClick={() => void compare(b)} className={button}>
                    {comparing === b.id ? t('backups.comparing') : t('backups.restore')}
                  </button>
                </Tip>
                <Tip text={t('help.backups.delete')} align="end">
                  <button type="button" disabled={busy} onClick={() => setRemoving(b)} className="shrink-0 text-xs text-rose-700 underline disabled:opacity-40">
                    {t('backups.delete')}
                  </button>
                </Tip>
              </li>
            ))}
          </ul>
        )}
      </div>
      {asked && (
        <ConfirmDialog
          wide
          title={t('backups.restoreTitle', { at: date(new Date(asked.info.at)) })}
          confirmLabel={t('backups.restoreConfirm')}
          confirmHelp={t('help.backups.restoreConfirm')}
          onCancel={() => setAsked(undefined)}
          onConfirm={() => putBack(asked.info)}
        >
          <Difference diff={asked.diff} />
        </ConfirmDialog>
      )}
      {removing && (
        <ConfirmDialog
          title={t('backups.deleteTitle')}
          confirmLabel={t('backups.delete')}
          confirmHelp={t('help.backups.delete')}
          onCancel={() => setRemoving(undefined)}
          onConfirm={() => {
            const info = removing;
            setRemoving(undefined);
            void attempt(async () => {
              await deleteBackup(info);
              return undefined;
            });
          }}
        >
          <p>{t('backups.deleteBody', { at: date(new Date(removing.at)), what: removing.name || why(removing) })}</p>
        </ConfirmDialog>
      )}
    </div>
  );
}

function Difference({ diff }: { diff: BackupDiff }) {
  const { t } = useI18n();
  const nothing = diff.texts + diff.marks === 0 && !diff.glossary && !diff.originals;
  return (
    <>
      <ul className="list-disc space-y-0.5 pl-5">
        {nothing && <li>{t('backups.diff.none')}</li>}
        {diff.texts > 0 && <li>{t('backups.diff.texts', { count: diff.texts })}</li>}
        {diff.marks > 0 && <li>{t('backups.diff.marks', { count: diff.marks })}</li>}
        {diff.glossary && <li>{t('backups.diff.glossary')}</li>}
        {diff.originals && <li>{t('backups.diff.originals')}</li>}
      </ul>
      {diff.examples.length > 0 && (
        <table className="mt-3 w-full table-fixed text-xs">
          <thead className="text-left text-slate-500">
            <tr>
              <th className="py-1 pr-3 font-medium">{t('backups.diff.now')}</th>
              <th className="py-1 font-medium">{t('backups.diff.then')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 align-top">
            {diff.examples.map((x) => (
              <tr key={`${x.file}\u0000${x.key}`}>
                {[x.now, x.then].map((text, i) => (
                  <td key={i} className="py-1.5 pr-3">
                    <span className={`line-clamp-3 break-words ${text === '' ? 'text-slate-400' : ''}`}>{text || t('backups.diff.empty')}</span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="mt-3 text-slate-600">{t('backups.restoreNote')}</p>
    </>
  );
}

/** An automatic backup that failed, over every view. */
export function BackupNotice() {
  const { t, m } = useI18n();
  const error = useStore((s) => s.backupError);
  const dismiss = useStore((s) => s.dismissBackupError);
  const go = useUi((s) => s.go);
  if (!error) return null;
  return (
    <div role="alert" className="flex items-start gap-3 border-b border-rose-200 bg-rose-50 px-4 py-1.5 text-xs text-rose-800">
      <span className="flex-1">{m(error)}</span>
      <Tip text={t('help.nav.backups')} align="end">
        <button type="button" onClick={() => go('backups')} className="font-medium underline">
          {t('nav.backups')}
        </button>
      </Tip>
      <Tip text={t('help.run.dismiss')} align="end">
        <button type="button" onClick={dismiss} className="underline">
          {t('common.dismiss')}
        </button>
      </Tip>
    </div>
  );
}
