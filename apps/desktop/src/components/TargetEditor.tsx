// The translation editor (M8 item 5): a small popup under the cell with the original and the
// references above the text box, and Save and Cancel. Enter saves, Shift+Enter starts a new line,
// Esc cancels. Only Save (or Enter) writes: a click outside, another cell or a file switch cancels
// the edit, so nothing is saved by accident. Used by every grid of rows, Lua scripts included.
import type { Unit } from '@tw/core';
import { type CustomCellEditorProps, useGridCellEditor } from 'ag-grid-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Tip, useI18n } from '../i18n/index.tsx';
import { editorKey, toEditor } from '../logic/editor.ts';
import { MARGIN } from '../logic/placement.ts';
import { closeTip } from '../tooltip.tsx';

export interface EditorContext {
  /** Reference columns to show above the text box: id and language. */
  refs: { id: string; lang: string }[];
  sourceLang: string;
}

export function TargetEditor(props: CustomCellEditorProps<Unit, string, { editor?: EditorContext }>) {
  const { t } = useI18n();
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
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener('resize', fit);
    };
  }, []);

  const save = () => {
    saved.current = true;
    props.onValueChange(text);
    const row = props.node.rowIndex;
    const col = props.column.getColId();
    props.stopEditing();
    // As before (§8 keyboard): saving moves on to the next row.
    if (row !== null && row !== undefined && row + 1 < props.api.getDisplayedRowCount()) props.api.setFocusedCell(row + 1, col);
  };
  const cancel = () => props.stopEditing(true);
  const ctx = props.context?.editor;
  const refs = (ctx?.refs ?? []).filter((r) => (unit?.refs[r.id] ?? '').trim() !== '');

  return (
    <div ref={box} className="w-[min(560px,calc(100vw-32px))] rounded-lg bg-white p-3 text-sm shadow-xl ring-1 ring-slate-300" role="dialog" aria-label={t('editor.label')}>
      {unit && (
        <dl className="mb-2 max-h-48 space-y-1.5 overflow-y-auto text-xs">
          <div>
            <dt className="font-medium text-slate-500">{t('editor.original', { lang: ctx?.sourceLang ?? '' })}</dt>
            <dd className="whitespace-pre-wrap break-words text-slate-800">{toEditor(unit.source)}</dd>
          </div>
          {refs.map((r) => (
            <div key={r.id}>
              <dt className="font-medium text-slate-500">{t('editor.reference', { id: r.id, lang: r.lang })}</dt>
              <dd className="whitespace-pre-wrap break-words text-slate-700">{toEditor(unit.refs[r.id]!)}</dd>
            </div>
          ))}
        </dl>
      )}
      <Tip text={t('help.editor.text')} block quiet>
        <textarea
          ref={area}
          value={text}
          rows={Math.min(8, Math.max(3, text.split('\n').length + 1))}
          aria-label={t('editor.textLabel')}
          onChange={(e) => {
            setText(e.target.value);
            props.onValueChange(e.target.value);
          }}
          onKeyDown={(e) => {
            const k = editorKey(e.nativeEvent);
            if (k === 'save') {
              e.preventDefault();
              save();
            } else if (k === 'cancel') {
              e.preventDefault();
              cancel();
            }
            // Keep every other key (arrows, Home, Ctrl+A…) inside the text box.
            e.stopPropagation();
          }}
          className="w-full resize-y rounded-md border border-slate-300 px-2 py-1.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
        />
      </Tip>
      <div className="mt-2 flex items-center gap-2">
        <p className="flex-1 text-[11px] text-slate-500">{t('editor.keys')}</p>
        <Tip text={t('help.editor.cancel')}>
          <button type="button" onClick={cancel} className="rounded-md bg-white px-3 py-1 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50">
            {t('common.cancel')}
          </button>
        </Tip>
        <Tip text={t('help.editor.save')}>
          <button type="button" onClick={save} className="rounded-md bg-blue-600 px-3 py-1 text-xs font-medium text-white hover:bg-blue-700">
            {t('editor.save')}
          </button>
        </Tip>
      </div>
    </div>
  );
}
