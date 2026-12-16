// Updates (M8 item 1). Help → Check for updates… and, unless switched off in Settings, one quiet
// check a few seconds after start. The signed Tauri updater reads latest.json from the newest
// GitHub Release and installs it. If that fails (no signed manifest yet, network), the app asks
// GitHub which release is newest and offers to open its page instead. Nothing here is paid.
import { invoke, isTauri } from '@tauri-apps/api/core';
import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { Rich, Tip, useI18n } from './i18n/index.tsx';
import { isNewer } from './logic/version.ts';
import { trapFocus } from './components/ConfirmDialog.tsx';

declare const __APP_VERSION__: string;
/** The running version, from package.json at build time (the same as tauri.conf.json). */
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0';

const CHECK_KEY = 'tw.updates.checkOnStart';
const START_DELAY = 5000;

type Installable = { downloadAndInstall(progress?: (e: { event: string; data?: { contentLength?: number; chunkLength?: number } }) => void): Promise<void> };

export type UpdateCheck =
  | { kind: 'none' }
  | { kind: 'install'; version: string; notes: string; update: Installable }
  | { kind: 'page'; version: string; url: string }
  | { kind: 'error'; message: string; url?: string | undefined };

export function checkOnStart(): boolean {
  try {
    return localStorage.getItem(CHECK_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function setCheckOnStart(on: boolean): void {
  try {
    localStorage.setItem(CHECK_KEY, String(on));
  } catch {
    /* storage unavailable */
  }
}

const RELEASES = 'https://github.com/mshdevtech/translation-workbench/releases/latest';

export async function checkForUpdate(): Promise<UpdateCheck> {
  if (!isTauri()) return { kind: 'error', message: 'update.desktopOnly' };
  try {
    const { check } = await import('@tauri-apps/plugin-updater');
    const u = await check();
    if (u) return { kind: 'install', version: u.version, notes: u.body ?? '', update: u };
    return { kind: 'none' };
  } catch {
    // No signed manifest, or it could not be read: ask GitHub for the newest release instead.
    try {
      const r = await invoke<{ version: string; url: string }>('latest_release');
      return isNewer(r.version, APP_VERSION) ? { kind: 'page', version: r.version.replace(/^v/, ''), url: r.url } : { kind: 'none' };
    } catch (e) {
      return { kind: 'error', message: String(e), url: RELEASES };
    }
  }
}

export async function openReleasePage(url: string): Promise<void> {
  if (!isTauri()) {
    window.open(url, '_blank', 'noopener');
    return;
  }
  const { openUrl } = await import('@tauri-apps/plugin-opener');
  await openUrl(url);
}

interface UpdatesState {
  /** The dialog: open while checking (undefined result) or showing a result. */
  open: boolean;
  result?: UpdateCheck | undefined;
  /** A quiet notice after the start check found a newer version. */
  notice?: UpdateCheck | undefined;
  checkNow(): void;
  show(result: UpdateCheck): void;
  close(): void;
  dismissNotice(): void;
}

export const useUpdates = create<UpdatesState>((set) => ({
  open: false,
  checkNow() {
    set({ open: true, result: undefined, notice: undefined });
    void checkForUpdate().then((result) => set({ result }));
  },
  show(result) {
    set({ open: true, result, notice: undefined });
  },
  close() {
    set({ open: false, result: undefined });
  },
  dismissNotice() {
    set({ notice: undefined });
  },
}));

/** The dialog, the start check and its notice; rendered once next to the app. */
export function UpdateHost() {
  const { open, notice } = useUpdates();
  useEffect(() => {
    if (!isTauri() || !checkOnStart()) return;
    const id = setTimeout(() => {
      void checkForUpdate().then((r) => {
        if (r.kind === 'install' || r.kind === 'page') useUpdates.setState({ notice: r });
      });
    }, START_DELAY);
    return () => clearTimeout(id);
  }, []);
  return (
    <>
      {notice && !open && <UpdateNotice result={notice} />}
      {open && <UpdateDialog />}
    </>
  );
}

function UpdateNotice({ result }: { result: UpdateCheck }) {
  const { t } = useI18n();
  const { show, dismissNotice } = useUpdates();
  if (result.kind !== 'install' && result.kind !== 'page') return null;
  return (
    <div role="status" className="fixed bottom-4 left-4 z-40 flex max-w-sm items-center gap-3 rounded-lg bg-white px-4 py-3 text-sm shadow-lg ring-1 ring-slate-200">
      <span className="flex-1">{t('update.notice', { version: result.version })}</span>
      <Tip text={t('help.update.later')}>
        <button type="button" onClick={dismissNotice} className="text-xs text-slate-600 underline">
          {t('update.later')}
        </button>
      </Tip>
      <Tip text={t('help.update.details')}>
        <button type="button" onClick={() => show(result)} className="rounded-md bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-700">
          {t('update.details')}
        </button>
      </Tip>
    </div>
  );
}

function UpdateDialog() {
  const { t } = useI18n();
  const { result, close } = useUpdates();
  const [progress, setProgress] = useState<number | undefined>();
  const [error, setError] = useState<string | undefined>();
  const box = useRef<HTMLDivElement>(null);
  const installing = progress !== undefined;

  useEffect(() => {
    box.current?.querySelector<HTMLElement>('button:not([disabled])')?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !installing && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close, installing, result]);

  const install = async (u: Installable) => {
    setError(undefined);
    setProgress(0);
    let total = 0;
    let got = 0;
    try {
      await u.downloadAndInstall((e) => {
        if (e.event === 'Started') total = e.data?.contentLength ?? 0;
        else if (e.event === 'Progress') {
          got += e.data?.chunkLength ?? 0;
          setProgress(total > 0 ? Math.min(100, Math.round((got * 100) / total)) : 0);
        } else if (e.event === 'Finished') setProgress(100);
      });
      const { relaunch } = await import('@tauri-apps/plugin-process');
      await relaunch();
    } catch (e) {
      setProgress(undefined);
      setError(String(e));
    }
  };

  const button = 'rounded-md px-3 py-1.5 text-sm font-medium shadow-sm';
  const secondary = `${button} bg-white text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50`;
  const primary = `${button} bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50`;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 p-4" onMouseDown={() => !installing && close()}>
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby="update-title"
        className="flex max-h-[calc(100vh-32px)] w-full max-w-md flex-col rounded-xl bg-white p-5 shadow-xl ring-1 ring-slate-200"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={trapFocus}
      >
        <h2 id="update-title" className="text-base font-semibold text-slate-900">
          {t('update.title')}
        </h2>
        <p className="mt-1 text-xs text-slate-500">{t('update.current', { version: APP_VERSION })}</p>
        <div className="mt-3 min-h-0 overflow-y-auto text-sm text-slate-700" role="status">
          {!result && <p>{t('update.checking')}</p>}
          {result?.kind === 'none' && <p>{t('update.upToDate')}</p>}
          {result?.kind === 'install' && (
            <>
              <p>
                <Rich text={t('update.available', { version: result.version })} />
              </p>
              {result.notes && <p className="mt-2 whitespace-pre-wrap rounded bg-slate-50 p-2 text-xs">{result.notes}</p>}
              {installing && <p className="mt-2">{t('update.installing', { pct: progress })}</p>}
            </>
          )}
          {result?.kind === 'page' && (
            <p>
              <Rich text={t('update.availablePage', { version: result.version })} />
            </p>
          )}
          {result?.kind === 'error' && <p className="text-rose-700">{result.message.startsWith('update.') ? t(result.message) : t('update.failed', { error: result.message })}</p>}
          {error && <p className="mt-2 text-rose-700">{t('update.failed', { error })}</p>}
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Tip text={t('help.common.close')}>
            <button type="button" onClick={close} disabled={installing} className={secondary}>
              {result?.kind === 'install' || result?.kind === 'page' ? t('update.later') : t('common.close')}
            </button>
          </Tip>
          {result?.kind === 'install' && (
            <Tip text={t('help.update.install')}>
              <button type="button" onClick={() => void install(result.update)} disabled={installing} className={primary}>
                {t('update.install')}
              </button>
            </Tip>
          )}
          {(result?.kind === 'page' || (result?.kind === 'error' && result.url)) && (
            <Tip text={t('help.update.openPage')}>
              <button type="button" onClick={() => void openReleasePage(result.kind === 'page' ? result.url : (result.url ?? RELEASES))} className={primary}>
                {t('update.openPage')}
              </button>
            </Tip>
          )}
        </div>
      </div>
    </div>
  );
}
