// The conversation with an AI about one row (§8 "Ask AI"), beside the editor or in a consistency
// card. Opening it asks the first question at once: the click that opened it was the request. A
// proposed translation goes to the box with one click; the user still saves it.
import type { ConsultRow } from '@tw/core';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { backend, type KeyStatus } from '../backend.ts';
import { answerParts, consultAbout, promptFor, proposed, setConsultAbout, useConsult } from '../consult.ts';
import { Tip, useI18n } from '../i18n/index.tsx';
import { CopyButton } from './CopyButton.tsx';
import { KeySetting } from './KeySetting.tsx';

const link = 'rounded px-1.5 leading-5 text-slate-600 hover:bg-slate-200 disabled:opacity-40';
const chip = 'rounded-full bg-white px-2 py-0.5 text-[11px] text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:opacity-40';
const QUICK = ['better', 'variants', 'shorter', 'explain'] as const;

/** Bold is the one mark models use even when asked for plain text. */
function Answer({ text }: { text: string }) {
  return <>{text.replace(/^[*-] /gm, '• ').split(/\*\*([^*\n]+)\*\*/).map((s, i) => (i % 2 === 1 ? <b key={i}>{s}</b> : s))}</>;
}

export function ConsultChat({
  id,
  row,
  first,
  onUse,
  onClose,
}: {
  id: string;
  /** The row as it stands at the moment of a question. */
  row: () => ConsultRow;
  /** The question asked on opening. */
  first: string;
  onUse: (text: string) => void;
  onClose: () => void;
}) {
  const { t, m } = useI18n();
  const chat = useConsult((s) => s.chats[id]);
  const { ask, retry, forget } = useConsult.getState();
  const [draft, setDraft] = useState('');
  const [key, setKey] = useState<KeyStatus | undefined>();
  const [aboutOpen, setAboutOpen] = useState(false);
  const [about, setAbout] = useState(consultAbout);
  const input = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const turns = chat?.turns ?? [];
  const busy = chat?.busy ?? false;

  const start = () => {
    if (!useConsult.getState().chats[id]) void ask(id, row(), first);
  };
  useEffect(() => {
    let gone = false;
    backend.geminiKey.status().then(
      (s) => {
        if (gone) return;
        setKey(s);
        if (s.source !== 'none') start();
      },
      () => !gone && setKey({ source: 'none', hint: null }),
    );
    return () => void (gone = true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const ready = key !== undefined && key.source !== 'none';
  useEffect(() => {
    if (ready) input.current?.focus();
  }, [ready]);
  // A new answer is read from its beginning; a new question is shown with the wait under it.
  useLayoutEffect(() => {
    const box = list.current;
    const last = box?.querySelector<HTMLElement>('[data-turn]:last-of-type');
    if (box && last) box.scrollTop = busy ? box.scrollHeight : last.offsetTop - box.offsetTop - 8;
  }, [turns.length, busy]);

  const send = (question: string) => {
    if (busy || question.trim() === '') return;
    setDraft('');
    void ask(id, row(), question);
  };

  return (
    <section
      aria-label={t('consult.title')}
      className="flex h-full min-h-0 flex-col rounded-md bg-slate-50 text-[13px] leading-5 ring-1 ring-slate-200"
      // Tab and Enter belong to the conversation, not to the grid (see the target column).
      data-own-keys
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
        }
        e.stopPropagation();
      }}
    >
      <header className="flex items-center gap-1 border-b border-slate-200 px-2 py-1 text-xs">
        <span className="mr-auto font-medium text-slate-700">{t('consult.title')}</span>
        <CopyButton
          label={t('consult.copyPrompt')}
          help={t('help.consult.copyPrompt')}
          text={() => promptFor(row(), draft.trim() || (turns.findLast((x) => x.role === 'user')?.question ?? first))}
        >
          {t('consult.prompt')}
        </CopyButton>
        <Tip text={t('help.consult.about')} align="end">
          <button type="button" className={link} aria-expanded={aboutOpen} onClick={() => setAboutOpen(!aboutOpen)}>
            {t('consult.about')}
          </button>
        </Tip>
        {turns.length > 0 && (
          <Tip text={t('help.consult.again')} align="end">
            <button type="button" className={link} onClick={() => (forget(id), input.current?.focus())}>
              {t('consult.again')}
            </button>
          </Tip>
        )}
        <Tip text={t('help.consult.close')} align="end">
          <button type="button" className={link} onClick={onClose}>
            {t('common.close')}
          </button>
        </Tip>
      </header>
      {aboutOpen && (
        <div className="border-b border-slate-200 p-2">
          <Tip text={t('help.consult.about')} block>
            <textarea
              rows={3}
              value={about}
              onChange={(e) => {
                setAbout(e.target.value);
                setConsultAbout(e.target.value);
              }}
              placeholder={t('consult.aboutPlaceholder')}
              aria-label={t('consult.about')}
              className="block w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
          </Tip>
        </div>
      )}
      <div ref={list} className="min-h-0 flex-1 select-text space-y-2 overflow-y-auto p-2" aria-live="polite">
        {(key?.source === 'none' || chat?.error?.code === 'gemini.key') && (
          <KeySetting
            service="gemini"
            onSaved={(s) => {
              setKey(s);
              if (s.source === 'none') return;
              // After a key that was refused, the question is still there.
              if (useConsult.getState().chats[id]) void retry(id);
              else start();
            }}
          />
        )}
        {turns.map((turn, i) =>
          turn.role === 'user' ? (
            <div key={i} data-turn className="ml-8 rounded-lg bg-blue-100 px-2.5 py-1.5 text-slate-900">
              <p className="whitespace-pre-wrap break-words">{turn.question ?? turn.text}</p>
              {turn.text !== turn.question && (
                <details className="mt-0.5 text-[11px] text-slate-600">
                  <summary className="cursor-pointer">{t('consult.sent')}</summary>
                  <p className="whitespace-pre-wrap break-words">{turn.text}</p>
                </details>
              )}
            </div>
          ) : (
            <div key={i} data-turn className="mr-4 space-y-1.5 rounded-lg bg-white px-2.5 py-1.5 text-slate-800 ring-1 ring-slate-200">
              {answerParts(turn.text).map((p, k) =>
                p.kind === 'text' ? (
                  <p key={k} className="whitespace-pre-wrap break-words">
                    <Answer text={p.text} />
                  </p>
                ) : (
                  <div key={k} className="flex items-start gap-2 rounded-md bg-emerald-50 px-2 py-1 ring-1 ring-emerald-200">
                    <p className="min-w-0 flex-1 whitespace-pre-wrap break-words">{proposed(p.text)}</p>
                    <Tip text={t('help.consult.use')} align="end">
                      <button type="button" className="shrink-0 rounded bg-emerald-600 px-2 py-0.5 text-xs font-medium text-white hover:bg-emerald-700" onClick={() => onUse(proposed(p.text))}>
                        {t('consult.use')}
                      </button>
                    </Tip>
                  </div>
                ),
              )}
              {turn.by && <p className="text-[11px] text-slate-500">{t('consult.by', { model: turn.by })}</p>}
            </div>
          ),
        )}
        {busy && <p role="status" className="text-xs text-slate-500">{t(chat?.slow ? 'consult.slow' : 'consult.thinking')}</p>}
        {chat?.error && (
          <p role="alert" className="text-xs text-rose-700">
            {m(chat.error)}{' '}
            <Tip text={t('help.consult.retry')}>
              <button type="button" className="font-medium underline" onClick={() => void retry(id)}>
                {t('consult.retry')}
              </button>
            </Tip>
          </p>
        )}
      </div>
      {ready && (
        <footer className="space-y-1.5 border-t border-slate-200 p-2">
          <div className="flex flex-wrap gap-1">
            {QUICK.map((q) => (
              <Tip key={q} text={t('help.consult.quick', { question: t(`consult.quick.${q}.text`) })}>
                <button type="button" disabled={busy} className={chip} onMouseDown={(e) => e.preventDefault()} onClick={() => send(t(`consult.quick.${q}.text`))}>
                  {t(`consult.quick.${q}`)}
                </button>
              </Tip>
            ))}
          </div>
          <div className="flex items-end gap-1.5">
            <div className="min-w-0 flex-1">
              <Tip text={t('help.consult.input')} block quiet>
                <textarea
                  ref={input}
                  rows={2}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
                    e.preventDefault();
                    send(draft);
                  }}
                  placeholder={t('consult.placeholder')}
                  aria-label={t('consult.placeholder')}
                  className="block w-full resize-none rounded-md border border-slate-300 bg-white px-2 py-1 text-[13px] outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                />
              </Tip>
            </div>
            <Tip text={t('help.consult.send')} align="end">
              <button
                type="button"
                disabled={busy || draft.trim() === ''}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => send(draft)}
                className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40"
              >
                {t('consult.send')}
              </button>
            </Tip>
          </div>
        </footer>
      )}
    </section>
  );
}
