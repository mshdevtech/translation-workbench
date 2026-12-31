// The translation editor (M8 item 5): a small popup under the cell with the original and the
// references above the text box, and Save and Cancel. Enter saves, Shift+Enter starts a new line,
// Esc cancels. Only Save (or Enter) writes: a click outside, another cell or a file switch cancels
// the edit, so nothing is saved by accident. Used by every grid of rows, Lua scripts included.
import { acceptRow, AUTO_LANG, checkUnit, type DeeplPlan, editTarget, fixRow, issueMarks, messageOf, reviewRow, type Unit, wordDiff } from '@tw/core';
import type { GridApi, IRowNode } from 'ag-grid-community';
import { type CustomCellEditorProps, useGridCellEditor } from 'ag-grid-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Tip, useI18n } from '../i18n/index.tsx';
import { editorKey, fromEditor, toEditor } from '../logic/editor.ts';
import { toBox } from '../logic/marks.ts';
import { MARGIN } from '../logic/placement.ts';
import { termFrom, termIn } from '../logic/term.ts';
import { useStore } from '../store.ts';
import { closeTip, leaveTip, requestTip } from '../tooltip.tsx';
import { IssueNotes, MarkedLines, MarkedUnderlay, markStyle } from './cells.tsx';
import { chatId, consultRow, firstQuestion, promptFor, useConsult } from '../consult.ts';
import { ConsultChat } from './ConsultChat.tsx';
import { CopyButton } from './CopyButton.tsx';
import { ContextMenu } from './ContextMenu.tsx';
import { GlossaryForm, type Term } from './GlossaryForm.tsx';
import { copyText } from './gridCopy.ts';
import { CONFIRM_CHARS } from './TranslateRows.tsx';

/**
 * Characters that are hard to type, inserted at the caret (M8 follow-up). A pair wraps the selected
 * text, or puts the caret between its two marks.
 */
export const SYMBOLS: { id: string; text: string; close?: string; shown?: string }[] = [
  { id: 'emDash', text: '—' },
  { id: 'enDash', text: '–' },
  { id: 'guillemets', text: '«', close: '»' },
  { id: 'lowQuotes', text: '„', close: '“' },
  { id: 'apostrophe', text: '’' },
  { id: 'ellipsis', text: '…' },
  { id: 'bar', text: '|' },
  { id: 'nbsp', text: '\u00a0', shown: '⍽' },
];

/** The text after inserting a symbol into the selection [start, end); and where the caret goes. */
export function insertSymbol(text: string, start: number, end: number, sym: { text: string; close?: string | undefined }): { text: string; caret: number; caretEnd: number } {
  // A single character replaces the selection; a pair keeps it between its marks.
  const inner = sym.close === undefined ? '' : text.slice(start, end);
  const close = sym.close ?? '';
  const next = text.slice(0, start) + sym.text + inner + close + text.slice(end);
  if (sym.close === undefined) return { text: next, caret: start + sym.text.length, caretEnd: start + sym.text.length };
  // A wrapped selection stays selected inside the marks; with no selection the caret sits between them.
  return { text: next, caret: start + sym.text.length, caretEnd: start + sym.text.length + inner.length };
}

const small = 'rounded px-1.5 leading-5 hover:bg-slate-100 disabled:opacity-40';
const footer = 'whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium';
/** Characters that fit on a line of the box, about: a long text gets the room it needs at once. */
const LINE = 88;
const linesOf = (text: string) => text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / LINE)), 0);

export interface EditorContext {
  /** Reference columns to show above the text box: id and language. */
  refs: { id: string; lang: string }[];
  sourceLang: string;
}

/**
 * Focuses a row and keeps the focus on it. In a list of findings the saved row leaves the list once it
 * is fixed; the grid remembers a place, not a row, so the focus would land one row too far.
 */
export function focusRow(api: GridApi<Unit>, node: IRowNode<Unit>, col: string) {
  const place = node.rowIndex;
  if (place === null) return;
  api.setFocusedCell(place, col);
  const follow = () => {
    const now = node.rowIndex;
    const cell = api.getFocusedCell();
    // Only while the focus is still where it was put: the user may have moved on.
    if (now === null || now === place || cell?.rowIndex !== place || cell.column.getColId() !== col) return;
    stop();
    api.setFocusedCell(now, col);
  };
  const stop = () => {
    clearTimeout(timer);
    if (!api.isDestroyed()) api.removeEventListener('modelUpdated', follow);
  };
  const timer = setTimeout(stop, 1000);
  api.addEventListener('modelUpdated', follow);
}

export function TargetEditor(props: CustomCellEditorProps<Unit, string, { editor?: EditorContext }>) {
  const { t, n, m } = useI18n();
  const unit = props.data;
  const saved = useRef(false);
  const area = useRef<HTMLTextAreaElement>(null);
  // Typing a letter on a cell starts the edit with that letter; Enter, F2 or a double click keep the text.
  const [text, setText] = useState(() => (props.eventKey && props.eventKey.length === 1 ? props.eventKey : toEditor(props.value ?? '')));
  useGridCellEditor({ isCancelAfterEnd: () => !saved.current });

  useEffect(() => {
    closeTip();
    props.onValueChange(text);
    const el = area.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // AG Grid places the popup under the cell once; keep it inside the window then and on resize (M8 item 15).
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const fit = () => {
      const popup = box.current?.closest<HTMLElement>('.ag-popup-editor');
      if (!popup || !box.current) return;
      const r = box.current.getBoundingClientRect();
      const left = Math.max(MARGIN, Math.min(r.left, window.innerWidth - r.width - MARGIN));
      const top = Math.max(MARGIN, Math.min(r.top, window.innerHeight - r.height - MARGIN));
      if (left !== r.left) popup.style.left = `${parseFloat(popup.style.left || '0') + left - r.left}px`;
      if (top !== r.top) popup.style.top = `${parseFloat(popup.style.top || '0') + top - r.top}px`;
    };
    fit();
    const id = requestAnimationFrame(fit);
    window.addEventListener('resize', fit);
    // The DeepL line and a resized text box change the height.
    const watch = new ResizeObserver(fit);
    if (box.current) watch.observe(box.current);
    return () => {
      watch.disconnect();
      cancelAnimationFrame(id);
      window.removeEventListener('resize', fit);
    };
  }, []);

  const qa = useStore((s) => s.qa?.ctx);
  const backToOriginal = () => {
    if (!unit) return;
    props.stopEditing(true);
    useStore.getState().keepMany([{ file: unit.file, unit }], true);
  };
  const save = (reviewed = false) => {
    if (reviewed && (!unit || text === '')) return;
    const row = props.node.rowIndex;
    const col = props.column.getColId();
    const next = row === null || row === undefined ? undefined : props.api.getDisplayedRowAtIndex(row + 1);
    if (reviewed && unit) {
      // Text and status are one change, so one undo brings both back. The grid has nothing left to write.
      const edited = editTarget(unit, text);
      useStore.getState().changeRows('edit', [{ file: unit.file, unit, next: qa ? reviewRow(edited, qa) : acceptRow(edited) }]);
      props.stopEditing(true);
    } else {
      saved.current = true;
      props.onValueChange(text);
      props.stopEditing();
    }
    // As before (§8 keyboard): saving moves on to the next row.
    if (next) focusRow(props.api, next, col);
  };
  const cancel = () => props.stopEditing(true);

  const insert = (sym: (typeof SYMBOLS)[number]) => {
    const el = area.current;
    if (!el) return;
    const r = insertSymbol(text, el.selectionStart, el.selectionEnd, sym);
    setText(r.text);
    props.onValueChange(r.text);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(r.caret, r.caretEnd);
    });
  };

  /** Puts a whole new text in the box as one typed step, so Ctrl+Z in the box brings the old one back. */
  const replaceText = (next: string) => {
    const el = area.current;
    if (!el) return;
    el.focus();
    el.select();
    if (!document.execCommand('insertText', false, next)) {
      setText(next);
      props.onValueChange(next);
    }
  };

  // DeepL for this text, whatever the row's status: from the original, a reference, or what the box
  // holds now. The result only goes into the box; Save decides.
  const { planText, runText } = useStore.getState();
  const [ask, setAsk] = useState<DeeplPlan | undefined>();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; bad: boolean } | undefined>();
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => void (open.current = false);
  }, []);
  const guarded = async (work: () => Promise<void>) => {
    setBusy(true);
    setNote(undefined);
    setAsk(undefined);
    try {
      await work();
    } catch (e) {
      if (open.current) setNote({ text: m(messageOf(e)), bad: true });
    } finally {
      if (open.current) setBusy(false);
    }
  };
  const send = async (plan: DeeplPlan) => {
    const r = await runText(plan);
    if (!open.current) return;
    if (r.text === undefined) {
      const stopped = r.result.stopped ? t(`deepl.stopped.${r.result.stopped}`, { left: r.result.left }) : t('editor.deepl.nothing');
      return setNote({ text: `${stopped}${r.result.error ? ` ${m(r.result.error)}` : ''}`, bad: true });
    }
    replaceText(toEditor(r.text));
    setNote({ text: t('editor.deepl.done', { billed: n(r.result.billed) }), bad: false });
  };
  const translate = (from: string, lang: string) =>
    guarded(async () => {
      const plan = await planText(from, lang);
      if (!open.current) return;
      if (plan.rows.length === 0) setNote({ text: t('editor.deepl.nothing'), bad: true });
      else if (plan.report.unsupported.length > 0) setNote({ text: t('translate.unsupported', { languages: plan.report.unsupported.join(', ') }), bad: true });
      else if (plan.report.billable > CONFIRM_CHARS) setAsk(plan);
      else await send(plan);
    });

  // Right-click on the original or a reference: Copy the selected words, or the whole text.
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; whole: string; selected: string; lang: string } | undefined>();
  const onTextMenu = (whole: string, lang = '') => (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setMenu({ at: { x: e.clientX, y: e.clientY }, whole, selected: window.getSelection()?.toString() ?? '', lang });
  };
  // A new glossary term from the words selected in the original or a reference, and in the box.
  const [term, setTerm] = useState<Term | undefined>();
  const picked = useRef({ text: '', lang: '' });
  const pick = (lang = '') => () => (picked.current = { text: window.getSelection()?.toString() ?? '', lang });
  const openTerm = () => {
    const el = area.current;
    if (!unit || !el) return;
    setNote(undefined);
    const from = picked.current;
    setTerm({ source: termIn(unit, from.lang, from.text, ctx?.refs), lang: from.lang, target: termFrom(text, text.slice(el.selectionStart, el.selectionEnd)) });
  };
  const closeTerm = () => {
    setTerm(undefined);
    area.current?.focus();
  };
  const ctx = props.context?.editor;

  // The conversation with an AI beside the editor (§8 "Ask AI"); the row menu opens the editor with it.
  const chat = unit ? chatId(unit) : '';
  const [consulting, setConsulting] = useState(() => useConsult.getState().openFor === chat);
  const talked = useConsult((s) => s.chats[chat] !== undefined);
  useEffect(() => useConsult.getState().setOpenFor(undefined), []);

  // Where the problems are (M9), for the text in the box as it is typed. Only findings with a place
  // in the text are marked; accepted ones are not.
  const { marks, fix, issues } = useMemo(() => {
    const target = fromEditor(text);
    if (!unit || !qa || target === '') return { marks: { source: [], target: [] }, fix: undefined, issues: [] };
    const live: Unit = { ...unit, target, status: unit.status === 'untranslated' ? 'edited' : unit.status };
    const issues = checkUnit(live, qa);
    // The same safe fixes as "Fix this row" in the row menu.
    return { marks: issueMarks(live, issues), fix: fixRow(live, issues, qa), issues };
  }, [text, unit, qa]);
  const mirror = useRef<HTMLDivElement>(null);
  // The box scrolls while typing before the marks under it have the new text: line them up again after.
  useLayoutEffect(() => {
    if (mirror.current && area.current) mirror.current.scrollTop = area.current.scrollTop;
  }, [text, marks]);
  // Hovering a mark, or a square of the legend, says what is wrong. The marks of the box lie under it,
  // where the pointer does not reach them, so there the mark at the pointer is looked up.
  const hovered = useRef<Element | undefined>(undefined);
  const showIssue = (e: React.MouseEvent) => {
    const under = e.target === area.current ? [...(mirror.current?.querySelectorAll('[data-issues]') ?? [])] : [];
    const el =
      under.find((x) => [...x.getClientRects()].some((r) => e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom)) ??
      (e.target as Element).closest('[data-issues]') ??
      undefined;
    if (el === hovered.current) return;
    if (hovered.current) leaveTip(hovered.current);
    hovered.current = el;
    const found = (el?.getAttribute('data-issues') ?? '').split(' ').flatMap((k) => (k !== '' && issues[Number(k)] ? [issues[Number(k)]!] : []));
    if (el && found.length > 0) requestTip(el, <IssueNotes issues={found} />, 'help');
  };
  // What changed in the original since this translation was made; none when the old text is unknown.
  const changes = useMemo(() => {
    if (!unit?.prevSource || unit.prevSource === unit.source) return undefined;
    let at = 0;
    return wordDiff(unit.prevSource, unit.source).map((p) => {
      const start = at;
      if (p.op !== 'del') at += p.text.length;
      return { ...p, start };
    });
  }, [unit]);
  /** A reference in the language of the original has no terms of its own. */
  const termLang = (lang: string) => (lang.toLowerCase() === (ctx?.sourceLang ?? '').toLowerCase() ? '' : lang);
  const refs = (ctx?.refs ?? []).filter((r) => (unit?.refs[r.id] ?? '').trim() !== '');
  /** The name of a text to translate from, with what can be done with that text beside it. */
  const inputHead = (label: string, from: string, lang: string) => (
    <dt className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
      <span className="mr-auto">{label}</span>
      <Tip text={t('help.editor.insert')} align="end">
        <button type="button" disabled={busy} aria-label={`${t('editor.insert')}: ${label}`} onMouseDown={(e) => e.preventDefault()} onClick={() => replaceText(toEditor(from))} className={`${small} text-slate-600`}>
          {t('editor.insert')}
        </button>
      </Tip>
      <Tip text={t('help.editor.deepl.from')} align="end">
        <button type="button" disabled={busy || from.trim() === ''} aria-label={`${t('editor.deepl')}: ${label}`} onMouseDown={(e) => e.preventDefault()} onClick={() => void translate(from, lang)} className={`${small} text-blue-700`}>
          {t('editor.deepl')}
        </button>
      </Tip>
    </dt>
  );

  return (
    <div
      ref={box}
      className={`${consulting ? 'w-[min(1100px,calc(100vw-32px))]' : 'w-[min(680px,calc(100vw-32px))]'} flex select-text gap-3 rounded-lg bg-white p-3 text-sm shadow-xl ring-1 ring-slate-300`}
      role="dialog"
      aria-label={t('editor.label')}
      onMouseMove={showIssue}
      onMouseLeave={() => {
        if (hovered.current) leaveTip(hovered.current);
        hovered.current = undefined;
      }}
      // Keys (Ctrl+C on selected words, Esc in the copy menu) stay inside the editor, not the grid.
      onKeyDown={(e) => {
        if (e.key === 'Escape' && e.target !== area.current) {
          e.preventDefault();
          if (menu) setMenu(undefined);
          else cancel();
        }
        e.stopPropagation();
      }}
    >
      <div className="min-w-0 flex-1">
      {unit && (
        <div className="mb-2 flex items-start gap-2 text-[11px] leading-5 text-slate-500">
          <p className="min-w-0 flex-1 cursor-text select-text break-all">
            <span className="font-mono text-slate-700" data-testid="editor-key">{unit.key}</span>
            {` · ${unit.file}`}
          </p>
          <CopyButton
            label={t('editor.copyRow')}
            help={t('help.editor.copyRow')}
            className="shrink-0"
            text={() =>
              [
                unit.key,
                t('editor.original', { lang: ctx?.sourceLang ?? '' }),
                toEditor(unit.source),
                ...refs.flatMap((r) => [t('editor.reference', { id: r.id, lang: r.lang }), toEditor(unit.refs[r.id]!)]),
              ].join('\n')
            }
          />
        </div>
      )}
      {unit && (
        <dl className="mb-2 max-h-60 space-y-2 overflow-y-auto text-[13px] leading-5">
          <div>
            {inputHead(t('editor.original', { lang: ctx?.sourceLang ?? '' }), unit.source, ctx?.sourceLang ?? AUTO_LANG)}
            <dd tabIndex={-1} onMouseUp={pick()} onContextMenu={onTextMenu(toEditor(unit.source))} className="cursor-text select-text whitespace-pre-wrap break-words text-slate-800 outline-none">
              {changes ? (
                changes.map((p, i) =>
                  p.op === 'del' ? (
                    // Not part of the original any more: left out when the text is selected and copied.
                    <del key={i} className="mr-0.5 select-none rounded-sm bg-slate-100 text-slate-500 decoration-slate-400">
                      <MarkedLines text={p.text} marks={[]} />
                    </del>
                  ) : (
                    <span key={i} className={p.op === 'add' ? 'rounded-sm bg-emerald-100 text-emerald-900' : ''}>
                      <MarkedLines text={p.text} marks={marks.source.map((x) => ({ ...x, start: x.start - p.start, end: x.end - p.start })).filter((x) => x.end > 0 && x.start < p.text.length)} />
                    </span>
                  ),
                )
              ) : (
                <MarkedLines text={unit.source} marks={marks.source} />
              )}
            </dd>
          </div>
          {refs.map((r) => (
            <div key={r.id}>
              {inputHead(t('editor.reference', { id: r.id, lang: r.lang }), unit.refs[r.id]!, r.lang)}
              <dd tabIndex={-1} onMouseUp={pick(termLang(r.lang))} onContextMenu={onTextMenu(toEditor(unit.refs[r.id]!), termLang(r.lang))} className="cursor-text select-text whitespace-pre-wrap break-words text-slate-700 outline-none">
                {toEditor(unit.refs[r.id]!)}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {(changes || issues.length > 0) && (
        <p className="mb-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-600" data-testid="editor-legend">
          {(['error', 'warning'] as const).map(
            (s) =>
              // The square lists every finding, also those without a place in the text (too long, not in the glossary).
              issues.some((x) => x.severity === s) && (
                <span key={s} data-issues={issues.flatMap((x, i) => (x.severity === s ? [i] : [])).join(' ')} className="cursor-help underline decoration-dotted underline-offset-2">
                  <span className={`${markStyle(s)} mr-1 inline-block h-2.5 w-3 align-middle`} />
                  {t(`editor.legend.${s}`)}
                </span>
              ),
          )}
          {changes && (
            <span>
              <span className="mr-1 inline-block h-2.5 w-3 rounded-sm bg-emerald-100 align-middle ring-1 ring-emerald-300" />
              {t('editor.legend.changed')}
            </span>
          )}
        </p>
      )}
      <Tip text={t('help.editor.text')} block quiet>
        {/* A text box cannot colour its own text: the same text lies under it, with only the marks visible. */}
        <div className="relative w-full">
        <div
          ref={mirror}
          aria-hidden
          className="pointer-events-none absolute inset-0 overflow-y-scroll whitespace-pre-wrap break-words rounded-md border border-transparent px-2 py-1.5 text-sm text-transparent"
        >
          <MarkedUnderlay text={text} marks={toBox(text, marks.target)} />
        </div>
        <textarea
          ref={area}
          value={text}
          rows={Math.min(10, Math.max(3, linesOf(text)))}
          aria-label={t('editor.textLabel')}
          onChange={(e) => {
            setText(e.target.value);
            setAsk(undefined); // its cost was for the text before this change
            props.onValueChange(e.target.value);
          }}
          onKeyDown={(e) => {
            const k = editorKey(e.nativeEvent);
            if (k === 'save' || k === 'review') {
              e.preventDefault();
              save(k === 'review');
            } else if (k === 'cancel') {
              e.preventDefault();
              cancel();
            }
            // Keep every other key (arrows, Home, Ctrl+A…) inside the text box.
            e.stopPropagation();
          }}
          onScroll={(e) => {
            if (mirror.current) mirror.current.scrollTop = e.currentTarget.scrollTop;
          }}
          className="relative block w-full resize-y overflow-y-scroll whitespace-pre-wrap break-words rounded-md border border-slate-300 bg-transparent px-2 py-1.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
        />
        </div>
      </Tip>
      <div className="mt-1 flex flex-wrap items-center gap-x-0.5 gap-y-1 text-xs" role="toolbar" aria-label={t('editor.symbols')}>
        {SYMBOLS.map((sym) => (
          <Tip key={sym.id} text={t(`help.editor.char.${sym.id}`)}>
            <button
              type="button"
              // Keep the caret and the selection in the text box.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insert(sym)}
              aria-label={t(`editor.char.${sym.id}`)}
              className={`${small} min-w-6 font-mono text-sm text-slate-600`}
            >
              {sym.shown ?? sym.text + (sym.close ?? '')}
            </button>
          </Tip>
        ))}
        {unit && (
          <span className="ml-auto flex gap-1">
            <Tip text={t('help.editor.consult')} align="end">
              <button type="button" aria-expanded={consulting} onMouseDown={(e) => e.preventDefault()} onClick={() => setConsulting(!consulting)} className={`${small} font-medium text-violet-700`}>
                {t(talked && !consulting ? 'editor.consultGoOn' : 'editor.consult')}
              </button>
            </Tip>
            {/* The conversation has its own. */}
            {!consulting && (
              <CopyButton label={t('consult.copyPrompt')} help={t('help.consult.copyPrompt')} className="text-xs" text={() => promptFor(consultRow(unit, fromEditor(text)), firstQuestion(text))}>
                {t('consult.prompt')}
              </CopyButton>
            )}
            {fix && (
              <Tip text={t('help.editor.fix', { rules: fix.rules.map((r) => t(`qa.rule.${r}`)).join(', ') })} align="end">
                <button type="button" disabled={busy} onMouseDown={(e) => e.preventDefault()} onClick={() => replaceText(toEditor(fix.target))} className={`${small} font-medium text-emerald-700`}>
                  {t('editor.fix')}
                </button>
              </Tip>
            )}
            <Tip text={t('help.editor.term')} align="end">
              <button type="button" disabled={busy} onMouseDown={(e) => e.preventDefault()} onClick={openTerm} className={`${small} text-slate-600`}>
                {t('editor.term')}
              </button>
            </Tip>
            <Tip text={t('help.editor.deepl.current')} align="end">
              <button type="button" disabled={busy || text.trim() === ''} onMouseDown={(e) => e.preventDefault()} onClick={() => void translate(fromEditor(text), AUTO_LANG)} className={`${small} text-blue-700`}>
                {t('editor.deepl.current')}
              </button>
            </Tip>
          </span>
        )}
      </div>
      {(ask || busy || note) && (
        <p className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
          {ask && (
            <Tip text={t('help.editor.deepl.confirm')}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => void guarded(() => send(ask))} className="rounded bg-amber-500 px-1.5 py-0.5 font-medium leading-5 text-white hover:bg-amber-600">
                {t('editor.deepl.confirm', { chars: n(ask.report.billable) })}
              </button>
            </Tip>
          )}
          {(busy || note) && (
            <span role="status" className={busy ? 'text-slate-500' : note!.bad ? 'text-rose-700' : 'text-emerald-700'}>
              {busy ? t('translate.working') : note!.text}
            </span>
          )}
        </p>
      )}
      {term && (
        <div className="mt-2 rounded-md bg-slate-50 p-2 ring-1 ring-slate-200">
          <GlossaryForm
            term={term}
            unit={unit}
            onCancel={closeTerm}
            onDone={(added) => {
              closeTerm();
              setNote({ text: t('term.added', { ...added }), bad: false });
            }}
          />
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2">
        {unit && (
          <Tip text={t('help.inline.original')}>
            <button type="button" onClick={backToOriginal} className={`${footer} -ml-2 px-2 text-slate-600 hover:bg-slate-100`}>
              {t('rowMenu.original')}
            </button>
          </Tip>
        )}
        <span className="mr-auto text-[11px] text-slate-400">{t('editor.newLine')}</span>
        <Tip text={t('help.editor.cancel')}>
          <button type="button" onClick={cancel} className={`${footer} text-slate-600 hover:bg-slate-100`}>
            {t('common.cancel')}
          </button>
        </Tip>
        <Tip text={t('help.editor.save')} align="end">
          <button type="button" onClick={() => save()} className={`${footer} bg-white text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50`}>
            {t('editor.save')} <span className="font-normal text-slate-400">{t('editor.save.key')}</span>
          </button>
        </Tip>
        <Tip text={t('help.editor.saveReviewed')} align="end">
          <button type="button" disabled={text === ''} onClick={() => save(true)} className={`${footer} bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-40`}>
            {t('editor.saveReviewed')} <span className="font-normal text-emerald-100">{t('editor.saveReviewed.key')}</span>
          </button>
        </Tip>
      </div>
      </div>
      {consulting && unit && (
        // As tall as the editor beside it, and never too low to read an answer.
        <div className="relative min-h-[min(460px,calc(100vh-48px))] w-[42%] max-w-[420px] shrink-0">
          <div className="absolute inset-0">
            <ConsultChat
              id={chat}
              row={() => consultRow(unit, fromEditor(area.current?.value ?? text))}
              first={firstQuestion(text)}
              onUse={replaceText}
              onClose={() => {
                setConsulting(false);
                area.current?.focus();
              }}
            />
          </div>
        </div>
      )}
      {menu && (
        <ContextMenu
          at={menu.at}
          label={t('editor.copyMenu')}
          onClose={() => setMenu(undefined)}
          items={[
            { label: t('editor.copySelected'), help: t('help.editor.copySelected'), shortcut: 'Ctrl+C', disabled: menu.selected === '', run: () => void copyText(menu.selected) },
            { label: t('editor.copyWhole'), help: t('help.editor.copyWhole'), run: () => void copyText(menu.whole) },
            { separator: true, label: t('term.add'), help: t('help.editor.term'), run: () => ((picked.current = { text: menu.selected, lang: menu.lang }), openTerm()) },
          ]}
        />
      )}
    </div>
  );
}
