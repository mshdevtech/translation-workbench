// A small button with the copy icon. For a moment after a click it shows a tick, so that it is clear
// that something was copied.
import { useEffect, useState } from 'react';
import { Tip, useI18n } from '../i18n/index.tsx';
import { copyText } from './gridCopy.ts';

export function CopyButton({ text, label, help, children, className = '' }: { text: () => string; label: string; help: string; children?: React.ReactNode; className?: string }) {
  const { t } = useI18n();
  const [done, setDone] = useState(0);
  useEffect(() => {
    if (done === 0) return;
    const timer = setTimeout(() => setDone(0), 1500);
    return () => clearTimeout(timer);
  }, [done]);
  return (
    <Tip text={help} align="end">
      <button
        type="button"
        aria-label={done ? t('common.copied') : label}
        // The caret stays where it is.
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => void copyText(text()).then(() => setDone((n) => n + 1))}
        className={`inline-flex items-center gap-1 rounded px-1.5 leading-5 hover:bg-slate-100 ${done ? 'text-emerald-700' : 'text-slate-600'} ${className}`}
      >
        <svg viewBox="0 0 16 16" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          {done ? (
            <path d="M3 8.5l3.2 3.2L13 5" />
          ) : (
            <>
              <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
              <path d="M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5" />
            </>
          )}
        </svg>
        {children}
      </button>
    </Tip>
  );
}
