// Settings (SPEC §8): the interface language for now. The choice is remembered (localStorage).
import { useEffect, useRef, useState } from 'react';
import { LANGUAGES, type Lang, Tip, useI18n } from '../i18n/index.tsx';

export function Settings({ align = 'end' }: { align?: 'start' | 'end' }) {
  const { t, lang, setLang } = useI18n();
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
        </div>
      )}
    </div>
  );
}
