// "Getting started": a short guide for new users, in plain words. Opened from the Help button on
// the start screen and in the project header, and once by itself the first time a project opens.
import { STATUSES } from '@tw/core';
import { useEffect, useRef, useState } from 'react';
import { Rich, Tip, useI18n } from '../i18n/index.tsx';
import { StatusChip } from './cells.tsx';

const STEPS = ['open', 'file', 'edit', 'reuse', 'deepl', 'check', 'review', 'export'] as const;
const KEYS = ['doubleClick', 'enter', 'ctrlEnter', 'ctrlF', 'ctrlShiftF', 'ctrlZ', 'hover'] as const;
const SEEN_KEY = 'tw.guideSeen';

/** True until the guide has been shown once on this machine. */
export function guideNotSeen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === null;
  } catch {
    return false;
  }
}

function markSeen() {
  try {
    localStorage.setItem(SEEN_KEY, '1');
  } catch {
    /* not remembered: the guide may open again next time, which is harmless */
  }
}

export function HelpGuide({ onClose }: { onClose: () => void }) {
  const t = useI18n((s) => s.t);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    markSeen();
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={t('guide.title')} className="flex max-h-full w-full max-w-2xl flex-col rounded-xl bg-white shadow-xl ring-1 ring-slate-200">
        <div className="flex items-center gap-3 border-b border-slate-200 px-5 py-3">
          <h2 className="text-base font-semibold text-slate-900">{t('guide.title')}</h2>
          <span className="ml-auto">
            <Tip text={t('help.guide.close')} align="end">
              <button ref={closeRef} type="button" onClick={onClose} className="rounded-md bg-white px-3 py-1 text-sm font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50">
                {t('guide.close')}
              </button>
            </Tip>
          </span>
        </div>
        <div className="min-h-0 overflow-y-auto px-5 py-4 text-sm leading-relaxed text-slate-700">
          <p>
            <Rich text={t('guide.intro')} />
          </p>
          <ol className="mt-4 space-y-3">
            {STEPS.map((s, i) => (
              <li key={s} className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-semibold text-white">{i + 1}</span>
                <div>
                  <h3 className="font-medium text-slate-900">{t(`guide.step.${s}.title`)}</h3>
                  <p className="text-slate-600">
                    <Rich text={t(`guide.step.${s}.text`)} />
                  </p>
                </div>
              </li>
            ))}
          </ol>
          <h3 className="mt-5 font-medium text-slate-900">{t('guide.statuses')}</h3>
          <ul className="mt-1 space-y-1">
            {STATUSES.map((s) => (
              <li key={s} className="flex items-start gap-2">
                <span className="w-36 shrink-0">
                  <StatusChip status={s} />
                </span>
                <span className="text-slate-600">{t(`help.status.${s}`)}</span>
              </li>
            ))}
          </ul>
          <h3 className="mt-5 font-medium text-slate-900">{t('guide.keys')}</h3>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-slate-600">
            {KEYS.map((k) => (
              <li key={k}>
                <Rich text={t(`guide.key.${k}`)} />
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

/** The Help button that opens the guide; `auto` opens it by itself the first time. */
export function HelpButton({ auto = false, className }: { auto?: boolean; className?: string }) {
  const t = useI18n((s) => s.t);
  const [open, setOpen] = useState(() => auto && guideNotSeen());
  return (
    <>
      <Tip text={t('help.guide.open')} align="end">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={className ?? 'rounded-md bg-white px-3 py-1.5 text-sm font-medium text-slate-700 shadow-sm ring-1 ring-inset ring-slate-300 hover:bg-slate-50'}
        >
          {t('guide.open')}
        </button>
      </Tip>
      {open && <HelpGuide onClose={() => setOpen(false)} />}
    </>
  );
}
