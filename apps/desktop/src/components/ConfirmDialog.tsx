import { useEffect, useRef } from 'react';
import { Tip, useI18n } from '../i18n/index.tsx';

/** A small modal for bulk actions: says what will happen and how many rows, then asks. */
export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  confirmHelp,
  onConfirm,
  onCancel,
  wide = false,
}: {
  title: string;
  children: React.ReactNode;
  confirmLabel: string;
  /** Help popup for the confirm button: what it changes. */
  confirmHelp: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** For a list of rows. */
  wide?: boolean;
}) {
  const t = useI18n((st) => st.t);
  const ok = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    ok.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCancel();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 p-4" onMouseDown={onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        className={`flex max-h-[calc(100vh-32px)] w-full ${wide ? 'max-w-3xl' : 'max-w-md'} flex-col rounded-xl bg-white p-5 shadow-xl ring-1 ring-slate-200`}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => trapFocus(e)}
      >
        <h2 id="confirm-title" className="text-base font-semibold text-slate-900">
          {title}
        </h2>
        <div className="mt-2 min-h-0 overflow-y-auto text-sm text-slate-700">{children}</div>
        <div className="mt-5 flex justify-end gap-2">
          <Tip text={t('help.confirm.cancel')} align="end">
            <button type="button" onClick={onCancel} className="rounded-md bg-white px-3 py-1.5 text-sm font-medium text-slate-700 shadow-sm ring-1 ring-inset ring-slate-300 hover:bg-slate-50">
              {t('common.cancel')}
            </button>
          </Tip>
          <Tip text={confirmHelp} align="end">
            <button ref={ok} type="button" onClick={onConfirm} className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white shadow-sm hover:bg-emerald-700">
              {confirmLabel}
            </button>
          </Tip>
        </div>
      </div>
    </div>
  );
}

const FOCUSABLE = ['button', 'input', 'select', 'textarea', '[tabindex]:not([tabindex="-1"])'].join(',');

/** Keeps Tab inside a modal dialog (M8 item 15): from the last control back to the first. */
export function trapFocus(e: React.KeyboardEvent<HTMLElement>) {
  if (e.key !== 'Tab') return;
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => !(el as HTMLButtonElement).disabled && el.offsetParent !== null,
  );
  const first = all[0];
  const last = all.at(-1);
  if (!first || !last) return;
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}
