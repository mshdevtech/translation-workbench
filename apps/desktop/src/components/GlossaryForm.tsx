// A new glossary term from a row or from the editor (§8): the term, its translation and a note, filled
// in as far as the row gives them. Enter adds, Escape closes. The same check as the Glossary view.
import { type CoreMessage, messageOf, type Unit } from '@tw/core';
import { useEffect, useRef, useState } from 'react';
import { Tip, useI18n } from '../i18n/index.tsx';
import { termFrom } from '../logic/term.ts';
import { useStore } from '../store.ts';
import { GameText } from './cells.tsx';
import { trapFocus } from './ConfirmDialog.tsx';

export interface Term {
  source: string;
  target: string;
}

const FIELDS = ['source', 'target', 'note'] as const;

export function GlossaryForm({ term, onDone, onCancel }: { term: Term; onDone: (added: Term) => void; onCancel: () => void }) {
  const { t, m } = useI18n();
  const edit = useStore((s) => s.editGlossary);
  const [draft, setDraft] = useState({ ...term, note: '' });
  const [error, setError] = useState<CoreMessage | undefined>();
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // The first field that still needs text.
  useEffect(() => box.current?.querySelectorAll('input')[term.source === '' ? 0 : 1]?.focus(), [term]);
  const ready = draft.source.trim() !== '' && draft.target.trim() !== '' && !busy;
  const add = async () => {
    if (!ready) return;
    setBusy(true);
    setError(undefined);
    try {
      await edit({ entry: draft });
      onDone({ source: draft.source.trim(), target: draft.target.trim() });
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  };
  return (
    <div
      ref={box}
      role="group"
      aria-label={t('glossaryView.addLabel')}
      // Tab moves between these fields; the grid leaves it alone (see the target column).
      data-own-keys
      onKeyDown={(e) => {
        if (e.key === 'Escape') onCancel();
        else if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') void add();
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <div className="flex flex-wrap gap-2">
        {FIELDS.map((field) => (
          <div key={field} className="min-w-32 flex-1">
            <Tip block text={t(`help.glossaryView.col.${field}`)}>
              <input
                value={draft[field]}
                onChange={(e) => setDraft({ ...draft, [field]: e.target.value })}
                placeholder={t(`glossaryView.col.${field}`)}
                aria-label={t(`glossaryView.col.${field}`)}
                className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
            </Tip>
          </div>
        ))}
      </div>
      {error && (
        <p role="alert" className="mt-1.5 text-xs text-rose-700">
          {m(error)}
        </p>
      )}
      <div className="mt-2 flex justify-end gap-2">
        <Tip text={t('help.confirm.cancel')} align="end">
          <button type="button" onClick={onCancel} className="rounded-md bg-white px-3 py-1 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50">
            {t('common.cancel')}
          </button>
        </Tip>
        <Tip text={t('help.glossaryView.add')} align="end">
          <button type="button" disabled={!ready} onClick={() => void add()} className="rounded-md bg-blue-600 px-3 py-1 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40">
            {t('glossaryView.add')}
          </button>
        </Tip>
      </div>
    </div>
  );
}

/** The form over a grid, with the row's texts to look at or copy from. */
export function GlossaryDialog({ unit, term: given, onClose }: { unit: Unit; term?: Term | undefined; onClose: () => void }) {
  const { t } = useI18n();
  const [term] = useState(() => given ?? ({ source: termFrom(unit.source), target: termFrom(unit.target) }));
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 p-4" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="term-title"
        className="w-full max-w-xl rounded-xl bg-white p-5 shadow-xl ring-1 ring-slate-200"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={trapFocus}
      >
        <h2 id="term-title" className="text-base font-semibold text-slate-900">
          {t('term.title')}
        </h2>
        <div className="my-3 max-h-48 space-y-1 overflow-y-auto text-sm">
          <p className="cursor-text select-text break-words text-slate-800">
            <GameText text={unit.source} />
          </p>
          <p className="cursor-text select-text break-words text-slate-500">
            <GameText text={unit.target} />
          </p>
        </div>
        <GlossaryForm term={term} onDone={onClose} onCancel={onClose} />
      </div>
    </div>
  );
}
