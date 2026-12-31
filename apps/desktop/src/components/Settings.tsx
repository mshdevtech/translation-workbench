// Settings (SPEC §8): the interface language (remembered in localStorage), the keys of DeepL and
// Gemini, and the update check.
import { useEffect, useRef, useState } from 'react';
import { LANGUAGES, type Lang, Tip, useI18n } from '../i18n/index.tsx';
import { APP_VERSION, checkOnStart, setCheckOnStart, useUpdates } from '../updates.tsx';
import { KeySetting } from './KeySetting.tsx';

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
      <div className="mt-3 border-t border-slate-200 pt-3">
        <KeySetting service="deepl" />
      </div>
      <div className="mt-3 border-t border-slate-200 pt-3">
        <KeySetting service="gemini" />
      </div>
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
