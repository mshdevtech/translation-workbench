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
}: {
  title: string;
  children: React.ReactNode;
  confirmLabel: string;
  /** Help popup for the confirm button: what it changes. */
  confirmHelp: string;
  onConfirm: () => void;
  onCancel: () => void;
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
        className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl ring-1 ring-slate-200"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <h2 id="confirm-title" className="text-base font-semibold text-slate-900">
          {title}
        </h2>
        <div className="mt-2 text-sm text-slate-700">{children}</div>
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
