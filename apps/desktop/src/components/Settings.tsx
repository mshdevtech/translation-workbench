// Settings (SPEC §8): the interface language (remembered in localStorage) and the DeepL key
// (kept in the system keychain by the Rust side; the page only sees its last characters).
import { useCallback, useEffect, useRef, useState } from 'react';
import { backend, type DeeplKeyStatus } from '../backend.ts';
import { LANGUAGES, type Lang, Tip, useI18n } from '../i18n/index.tsx';
import { messageOf } from '@tw/core';
import { APP_VERSION, checkOnStart, setCheckOnStart, useUpdates } from '../updates.tsx';

export function Settings({ align = 'end' }: { align?: 'start' | 'end' }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div ref={box} className="relative">
      <Tip text={t('help.settings.button')} align={align}>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="rounded-md bg-white px-3 py-1.5 text-sm font-medium text-slate-700 shadow-sm ring-1 ring-inset ring-slate-300 hover:bg-slate-50"
        >
          {t('settings.title')}
        </button>
      </Tip>
      {open && (
        <div
          role="dialog"
          aria-label={t('settings.title')}
          className={`absolute top-full z-50 mt-2 w-72 rounded-lg bg-white p-3 text-sm shadow-lg ring-1 ring-slate-200 ${align === 'end' ? 'right-0' : 'left-0'}`}
        >
          <SettingsBody />
        </div>
      )}
    </div>
  );
}

/** The settings themselves: the popover on the start screen and the Settings view show the same. */
export function SettingsBody() {
  const { t, lang, setLang } = useI18n();
  return (
    <>
      <label className="flex flex-col gap-1 text-xs font-medium text-slate-700">
        {t('settings.language')}
        <Tip text={t('help.settings.language')} block>
          <select
            value={lang}
            onChange={(e) => setLang(e.target.value as Lang)}
            className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-sm font-normal outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
          >
            {(Object.keys(LANGUAGES) as Lang[]).map((l) => (
              <option key={l} value={l} lang={l}>
                {t(`settings.language.${l}`)}
              </option>
            ))}
          </select>
        </Tip>
      </label>
      <DeeplKey />
      <UpdateSettings />
    </>
  );
}

/** The running version and the start-up update check (M8 item 1). */
function UpdateSettings() {
  const { t } = useI18n();
  const [on, setOn] = useState(checkOnStart);
  const checkNow = useUpdates((s) => s.checkNow);
  return (
    <div className="mt-3 border-t border-slate-100 pt-3 text-xs text-slate-700">
      <p className="font-medium">{t('settings.version', { version: APP_VERSION })}</p>
      <Tip text={t('help.settings.checkOnStart')} block>
        <label className="mt-1.5 flex items-center gap-2">
          <input
            type="checkbox"
            checked={on}
            onChange={(e) => {
              setOn(e.target.checked);
              setCheckOnStart(e.target.checked);
            }}
          />
          {t('settings.checkOnStart')}
        </label>
      </Tip>
      <Tip text={t('help.menu.help.update')}>
        <button type="button" onClick={checkNow} className="mt-1.5 text-slate-700 underline">
          {t('menu.help.update')}
        </button>
      </Tip>
    </div>
  );
}

type Check = { kind: 'ok'; left: number } | { kind: 'fail'; detail: string } | undefined;

function DeeplKey() {
  const { t, m } = useI18n();
  const errorText = useCallback((e: unknown) => m(messageOf(e)), [m]);
  const [status, setStatus] = useState<DeeplKeyStatus>();
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [check, setCheck] = useState<Check>();
  const [problem, setProblem] = useState<string>();

  const verify = useCallback(async () => {
    try {
      const u = await backend.deepl.usage();
      setCheck({ kind: 'ok', left: Math.max(0, u.limit - u.count) });
    } catch (e) {
      setCheck({ kind: 'fail', detail: errorText(e) });
    }
  }, [errorText]);

  useEffect(() => {
    backend.deeplKey.status().then(setStatus, () => setStatus({ source: 'none', hint: null }));
  }, []);

  async function save() {
    setBusy(true);
    setProblem(undefined);
    setCheck(undefined);
    try {
      await backend.deeplKey.save(draft);
      setDraft('');
      setStatus(await backend.deeplKey.status());
      await verify();
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setProblem(undefined);
    setCheck(undefined);
    try {
      await backend.deeplKey.clear();
      setStatus(await backend.deeplKey.status());
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const input =
    'w-full rounded-md border border-slate-300 bg-white px-2 py-1 font-mono text-sm font-normal outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100';
  const button =
    'rounded-md bg-white px-2 py-1 text-xs font-medium text-slate-700 shadow-sm ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:opacity-50';
  return (
    <div className="mt-3 flex flex-col gap-1 border-t border-slate-200 pt-3 text-xs">
      <span className="font-medium text-slate-700">{t('settings.deepl')}</span>
      <p className="text-slate-500" role="status">
        {status === undefined
          ? '…'
          : status.source === 'none'
            ? t('settings.deepl.none')
            : t(`settings.deepl.source.${status.source}`, { hint: status.hint ?? '' })}
      </p>
      <Tip text={t('help.settings.deepl.input')} block>
        <input
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && draft.trim() && !busy && void save()}
          placeholder={t('settings.deepl.placeholder')}
          aria-label={t('settings.deepl.input')}
          className={input}
        />
      </Tip>
      <div className="flex flex-wrap gap-2">
        <Tip text={t('help.settings.deepl.save')}>
          <button type="button" disabled={busy || !draft.trim()} onClick={() => void save()} className={button}>
            {t('settings.deepl.save')}
          </button>
        </Tip>
        {status && status.source !== 'none' && (
          <Tip text={t('help.settings.deepl.check')}>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setCheck(undefined);
                void verify();
              }}
              className={button}
            >
              {t('settings.deepl.check')}
            </button>
          </Tip>
        )}
        {status?.source === 'keychain' && (
          <Tip text={t('help.settings.deepl.remove')}>
            <button type="button" disabled={busy} onClick={() => void remove()} className={button}>
              {t('settings.deepl.remove')}
            </button>
          </Tip>
        )}
      </div>
      {check?.kind === 'ok' && (
        <p className="text-emerald-700" role="status">
          {t('settings.deepl.ok', { left: check.left.toLocaleString() })}
        </p>
      )}
      {check?.kind === 'fail' && (
        <p className="text-red-700" role="alert">
          {t('settings.deepl.fail', { detail: check.detail })}
        </p>
      )}
      {problem && (
        <p className="text-red-700" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}
