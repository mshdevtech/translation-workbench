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
import { termFrom } from '../logic/term.ts';
import { useStore } from '../store.ts';
import { closeTip, leaveTip, requestTip } from '../tooltip.tsx';
import { IssueNotes, MarkedLines, MarkedUnderlay, markStyle } from './cells.tsx';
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

const insertButton = 'rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 leading-5 text-slate-800 hover:bg-slate-100 disabled:opacity-40';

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
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; whole: string; selected: string; isSource: boolean } | undefined>();
  const onTextMenu = (whole: string, isSource = false) => (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setMenu({ at: { x: e.clientX, y: e.clientY }, whole, selected: window.getSelection()?.toString() ?? '', isSource });
  };
  // A new glossary term from the words selected in the original and in the box.
  const [term, setTerm] = useState<Term | undefined>();
  const picked = useRef('');
  const openTerm = () => {
    const el = area.current;
    if (!unit || !el) return;
    setNote(undefined);
    setTerm({ source: termFrom(toEditor(unit.source), picked.current), target: termFrom(text, text.slice(el.selectionStart, el.selectionEnd)) });
  };
  const closeTerm = () => {
    setTerm(undefined);
    area.current?.focus();
  };
  const ctx = props.context?.editor;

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
  const refs = (ctx?.refs ?? []).filter((r) => (unit?.refs[r.id] ?? '').trim() !== '');

  return (
    <div
      ref={box}
      className="w-[min(560px,calc(100vw-32px))] select-text rounded-lg bg-white p-3 text-sm shadow-xl ring-1 ring-slate-300"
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
      {unit && (
        <div className="mb-2 flex items-start gap-2 border-b border-slate-100 pb-2 text-[11px] text-slate-500">
          <p className="min-w-0 flex-1 cursor-text select-text break-all">
            <span className="font-mono text-slate-800" data-testid="editor-key">{unit.key}</span>
            <br />
            {unit.file}
          </p>
          <Tip text={t('help.editor.copyKey')}>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void copyText(unit.key)}
              className="shrink-0 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 leading-4 text-slate-700 hover:bg-slate-100"
            >
              {t('editor.copyKey')}
            </button>
          </Tip>
        </div>
      )}
      {unit && (
        <dl className="mb-2 max-h-48 space-y-1.5 overflow-y-auto text-xs">
          <div>
            <dt className="font-medium text-slate-500">{t('editor.original', { lang: ctx?.sourceLang ?? '' })}</dt>
            <dd tabIndex={-1} onMouseUp={() => (picked.current = window.getSelection()?.toString() ?? '')} onContextMenu={onTextMenu(toEditor(unit.source), true)} className="cursor-text select-text whitespace-pre-wrap break-words text-slate-800 outline-none">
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
              <dt className="font-medium text-slate-500">{t('editor.reference', { id: r.id, lang: r.lang })}</dt>
              <dd tabIndex={-1} onContextMenu={onTextMenu(toEditor(unit.refs[r.id]!))} className="cursor-text select-text whitespace-pre-wrap break-words text-slate-700 outline-none">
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
          rows={Math.min(8, Math.max(3, text.split('\n').length + 1))}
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
      <div className="mt-1.5 flex flex-wrap gap-1" role="toolbar" aria-label={t('editor.symbols')}>
        {SYMBOLS.map((sym) => (
          <Tip key={sym.id} text={t(`help.editor.char.${sym.id}`)}>
            <button
              type="button"
              // Keep the caret and the selection in the text box.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insert(sym)}
              aria-label={t(`editor.char.${sym.id}`)}
              className="min-w-7 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-sm leading-5 text-slate-800 hover:bg-slate-100"
            >
              {sym.shown ?? sym.text + (sym.close ?? '')}
            </button>
          </Tip>
        ))}
      </div>
      {unit && (
        <div className="mt-2 flex flex-wrap items-center gap-1 text-xs" role="group" aria-label={t('editor.insert.label')}>
          <span className="mr-1 text-slate-500">{t('editor.insert.label')}</span>
          {[
            { id: 'source', label: t('editor.original', { lang: ctx?.sourceLang ?? '' }), from: unit.source },
            ...refs.map((r) => ({ id: `ref:${r.id}`, label: t('editor.reference', { id: r.id, lang: r.lang }), from: unit.refs[r.id]! })),
          ].map((i) => (
            <Tip key={i.id} text={t('help.editor.insert')}>
              <button type="button" disabled={busy} onMouseDown={(e) => e.preventDefault()} onClick={() => replaceText(toEditor(i.from))} className={insertButton}>
                {i.label}
              </button>
            </Tip>
          ))}
          <span className="ml-auto flex gap-1">
            <Tip text={t('help.editor.term')} align="end">
              <button type="button" disabled={busy} onMouseDown={(e) => e.preventDefault()} onClick={openTerm} className={insertButton}>
                {t('editor.term')}
              </button>
            </Tip>
            <Tip text={fix ? t('help.editor.fix', { rules: fix.rules.map((r) => t(`qa.rule.${r}`)).join(', ') }) : t('help.editor.fixNone')} align="end">
              <button type="button" disabled={busy || !fix} onMouseDown={(e) => e.preventDefault()} onClick={() => fix && replaceText(toEditor(fix.target))} className={insertButton}>
                {t('editor.fix')}
              </button>
            </Tip>
          </span>
        </div>
      )}
      {term && (
        <div className="mt-2 rounded-md bg-slate-50 p-2 ring-1 ring-slate-200">
          <GlossaryForm
            term={term}
            onCancel={closeTerm}
            onDone={(added) => {
              closeTerm();
              setNote({ text: t('term.added', { ...added }), bad: false });
            }}
          />
        </div>
      )}
      {unit && (
        <div className="mt-2 flex flex-wrap items-center gap-1 text-xs" role="group" aria-label={t('editor.deepl.label')}>
          <span className="mr-1 text-slate-500">{t('editor.deepl.label')}</span>
          {[
            { id: 'source', label: t('rowMenu.fromOriginal', { lang: ctx?.sourceLang ?? '' }), from: unit.source, lang: ctx?.sourceLang ?? AUTO_LANG, help: t('help.editor.deepl.from') },
            ...refs.map((r) => ({ id: `ref:${r.id}`, label: t('rowMenu.fromRef', { id: r.id, lang: r.lang }), from: unit.refs[r.id]!, lang: r.lang, help: t('help.editor.deepl.from') })),
            { id: 'text', label: t('editor.deepl.current'), from: fromEditor(text), lang: AUTO_LANG, help: t('help.editor.deepl.current') },
          ].map((i) => (
            <Tip key={i.id} text={i.help}>
              <button
                type="button"
                disabled={busy || i.from.trim() === ''}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => void translate(i.from, i.lang)}
                className="rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 leading-5 text-blue-800 hover:bg-blue-100 disabled:opacity-40"
              >
                {i.label}
              </button>
            </Tip>
          ))}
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
        </div>
      )}
      <div className="mt-2 flex items-center gap-2">
        <p className="flex-1 text-[11px] text-slate-500">{t('editor.keys')}</p>
        <Tip text={t('help.editor.cancel')}>
          <button type="button" onClick={cancel} className="rounded-md bg-white px-3 py-1 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50">
            {t('common.cancel')}
          </button>
        </Tip>
        {unit && (
          <Tip text={t('help.inline.original')}>
            <button type="button" onClick={backToOriginal} className="rounded-md bg-white px-3 py-1 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50">
              {t('rowMenu.original')}
            </button>
          </Tip>
        )}
        <Tip text={t('help.editor.saveReviewed')}>
          <button
            type="button"
            disabled={text === ''}
            onClick={() => save(true)}
            className="rounded-md bg-emerald-600 px-3 py-1 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-40"
          >
            {t('editor.saveReviewed')}
          </button>
        </Tip>
        <Tip text={t('help.editor.save')}>
          <button type="button" onClick={() => save()} className="rounded-md bg-blue-600 px-3 py-1 text-xs font-medium text-white hover:bg-blue-700">
            {t('editor.save')}
          </button>
        </Tip>
      </div>
      {menu && (
        <ContextMenu
          at={menu.at}
          label={t('editor.copyMenu')}
          onClose={() => setMenu(undefined)}
          items={[
            { label: t('editor.copySelected'), help: t('help.editor.copySelected'), shortcut: 'Ctrl+C', disabled: menu.selected === '', run: () => void copyText(menu.selected) },
            { label: t('editor.copyWhole'), help: t('help.editor.copyWhole'), run: () => void copyText(menu.whole) },
            ...(menu.isSource ? [{ separator: true, label: t('term.add'), help: t('help.editor.term'), run: () => ((picked.current = menu.selected), openTerm()) }] : []),
          ]}
        />
      )}
    </div>
  );
}
