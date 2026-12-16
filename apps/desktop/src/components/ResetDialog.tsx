// Tools → Reset project… (M8 item 13). Choose what to clear, see every file it removes and the
// total size, type the project name for the parts that delete work, and keep a backup of work/
// unless unticked. The project's inputs are never on the list (logic/reset.ts).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Rich, Tip, useI18n } from '../i18n/index.tsx';
import { backupFolder, DESTRUCTIVE, nameConfirmed, partOf, RESET_PARTS, type ResetPart, resetPlan } from '../logic/reset.ts';
import { EMPTY_STATE } from '../logic/projectState.ts';
import { useStore } from '../store.ts';
import { trapFocus } from './ConfirmDialog.tsx';

interface Found {
  path: string;
  size: number;
}

const SHOWN = 200;

export function ResetDialog({ name, onClose }: { name: string; onClose: () => void }) {
  const { t, n } = useI18n();
  const fs = useStore((s) => s.fs);
  const reload = useStore((s) => s.reload);
  const saveState = useStore((s) => s.saveState);
  const box = useRef<HTMLDivElement>(null);
  const [files, setFiles] = useState<Found[] | undefined>();
  const [parts, setParts] = useState<ReadonlySet<ResetPart>>(() => new Set<ResetPart>(['caches']));
  const [backup, setBackup] = useState(true);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ removed: number; backup?: string | undefined } | undefined>();
  const [error, setError] = useState<string | undefined>();

  // Every file a part could remove, with its size: only .cache/ and work/ are ever looked at.
  useEffect(() => {
    if (!fs) return;
    let live = true;
    void (async () => {
      const out: Found[] = [];
      for (const dir of ['.cache', 'work']) {
        for (const rel of await fs.list(dir)) {
          const path = `${dir}/${rel}`;
          if (partOf(path) === undefined) continue;
          const bytes = await fs.read(path).catch(() => new Uint8Array());
          out.push({ path, size: bytes.length });
        }
      }
      if (live) setFiles(out.sort((a, b) => (a.path < b.path ? -1 : 1)));
    })();
    return () => {
      live = false;
    };
  }, [fs]);

  useEffect(() => {
    box.current?.querySelector<HTMLElement>('input')?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);

  const plan = useMemo(() => (files ? resetPlan(files.map((f) => f.path), parts) : []), [files, parts]);
  const sizeOf = (paths: readonly string[]) => {
    const set = new Set(paths);
    return (files ?? []).filter((f) => set.has(f.path)).reduce((a, f) => a + f.size, 0);
  };
  const partSize = (p: ResetPart) => {
    const list = (files ?? []).filter((f) => partOf(f.path) === p);
    return { count: list.length, size: list.reduce((a, f) => a + f.size, 0) };
  };
  const destructive = [...parts].some((p) => DESTRUCTIVE.has(p));
  const confirmed = !destructive || nameConfirmed(typed, name);
  const kb = (bytes: number) => t('reset.size', { kb: n(Math.max(bytes > 0 ? 0.1 : 0, Math.round(bytes / 102.4) / 10)) });
  const allDerived = RESET_PARTS.every((p) => parts.has(p));

  const toggle = (p: ResetPart) => {
    const next = new Set(parts);
    if (next.has(p)) next.delete(p);
    else next.add(p);
    setParts(next);
  };

  const run = async () => {
    if (!fs || plan.length === 0 || !confirmed) return;
    setBusy(true);
    setError(undefined);
    try {
      await useStore.getState().flush();
      let folder: string | undefined;
      if (parts.has('work') && backup) {
        folder = backupFolder(new Date());
        for (const path of plan.filter((p) => p.startsWith('work/'))) await fs.write(`${folder}/${path.slice('work/'.length)}`, await fs.read(path));
      }
      for (const path of plan) await fs.remove(path);
      if (parts.has('state')) await saveState(EMPTY_STATE);
      await reload();
      setDone({ removed: plan.length, backup: folder });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const button = 'rounded-md px-3 py-1.5 text-sm font-medium shadow-sm';
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 p-4" onMouseDown={() => !busy && onClose()}>
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby="reset-title"
        className="flex max-h-[calc(100vh-32px)] w-full max-w-2xl flex-col rounded-xl bg-white p-5 shadow-xl ring-1 ring-slate-200"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={trapFocus}
      >
        <h2 id="reset-title" className="text-base font-semibold text-slate-900">
          {t('reset.title')}
        </h2>
        <p className="mt-1 text-sm text-slate-700">
          <Rich text={t('reset.intro')} />
        </p>
        {done ? (
          <p role="status" className="mt-3 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-900 ring-1 ring-emerald-200">
            {t('reset.done', { count: done.removed })} {done.backup && <Rich text={t('reset.doneBackup', { folder: done.backup })} />}
          </p>
        ) : (
          <>
            <fieldset className="mt-3 space-y-1.5 text-sm">
              <legend className="sr-only">{t('reset.parts')}</legend>
              {RESET_PARTS.map((p) => {
                const s = partSize(p);
                return (
                  <Tip key={p} text={t(`help.reset.part.${p}`)} block>
                    <label className="flex items-baseline gap-2">
                      <input type="checkbox" checked={parts.has(p)} onChange={() => toggle(p)} disabled={busy} />
                      <span className="font-medium text-slate-900">{t(`reset.part.${p}`)}</span>
                      <span className="text-xs text-slate-500">{files ? t('reset.partSize', { count: s.count, size: kb(s.size) }) : t('reset.counting')}</span>
                      {DESTRUCTIVE.has(p) && <span className="text-xs text-rose-700">{t('reset.destructive')}</span>}
                    </label>
                  </Tip>
                );
              })}
              <Tip text={t('help.reset.all')} block>
                <label className="flex items-baseline gap-2 border-t border-slate-100 pt-1.5">
                  <input type="checkbox" checked={allDerived} onChange={() => setParts(allDerived ? new Set() : new Set(RESET_PARTS))} disabled={busy} />
                  <span className="font-medium text-slate-900">{t('reset.all')}</span>
                </label>
              </Tip>
            </fieldset>
            <p className="mt-2 text-xs text-slate-600">{t('reset.kept')}</p>
            {parts.has('work') && (
              <Tip text={t('help.reset.backup')} block>
                <label className="mt-2 flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={backup} onChange={(e) => setBackup(e.target.checked)} disabled={busy} />
                  {t('reset.backup')}
                </label>
              </Tip>
            )}
            <p className="mt-3 text-xs font-medium text-slate-700" role="status">
              {files ? t('reset.summary', { count: plan.length, size: kb(sizeOf(plan)) }) : t('reset.counting')}
            </p>
            <ul className="mt-1 max-h-48 min-h-0 overflow-y-auto rounded bg-slate-50 p-2 font-mono text-[11px] text-slate-700" aria-label={t('reset.list')}>
              {plan.slice(0, SHOWN).map((p) => (
                <li key={p} className="break-all">
                  {p}
                </li>
              ))}
              {plan.length > SHOWN && <li className="font-sans text-slate-500">{t('reset.more', { count: plan.length - SHOWN })}</li>}
            </ul>
            {destructive && (
              <Tip text={t('help.reset.confirmName')} block>
                <label className="mt-3 block text-sm">
                  <Rich text={t('reset.typeName', { name })} />
                  <input
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                    disabled={busy}
                    className="mt-1 block w-full rounded-md border border-slate-300 px-2.5 py-1 text-sm outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-100"
                  />
                </label>
              </Tip>
            )}
            {error && (
              <p role="alert" className="mt-2 text-xs text-rose-700">
                {error}
              </p>
            )}
          </>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <Tip text={done ? t('help.common.close') : t('help.confirm.cancel')}>
            <button type="button" onClick={onClose} disabled={busy} className={`${button} bg-white text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50`}>
              {done ? t('common.close') : t('common.cancel')}
            </button>
          </Tip>
          {!done && (
            <Tip text={t('help.reset.run')}>
              <button
                type="button"
                onClick={() => void run()}
                disabled={busy || !files || plan.length === 0 || !confirmed}
                className={`${button} ${destructive ? 'bg-rose-600 hover:bg-rose-700' : 'bg-blue-600 hover:bg-blue-700'} text-white disabled:opacity-50`}
              >
                {busy ? t('reset.running') : t('reset.run', { count: plan.length })}
              </button>
            </Tip>
          )}
        </div>
      </div>
    </div>
  );
}
