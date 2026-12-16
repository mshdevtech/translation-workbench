// The menu bar (§8 "Navigation and layout", M7 item 1): File, Edit, Translate, Check, View, Help.
// Every command of the app is here, with its shortcut shown; the same shortcuts work anywhere.
// Click a menu to open it; while one is open, hovering another opens that one. Arrow keys move,
// Enter runs, Escape closes.
import { useEffect, useRef, useState } from 'react';
import { Tip, useI18n } from '../i18n/index.tsx';
import { matches } from '../logic/shortcuts.ts';

import { MENUS, type MenuId } from '../ui.ts';

export interface Command {
  id: string;
  menu: MenuId;
  label: string;
  help: string;
  run: () => void;
  shortcut?: string | undefined;
  disabled?: boolean | undefined;
  /** A tick for choices (the file kind). */
  checked?: boolean | undefined;
  /** A line above this item. */
  separator?: boolean | undefined;
  /** Show the help as a tooltip: only for items whose label does not say enough (M8 item 2). */
  tip?: boolean | undefined;
  /** The shortcut also works while typing in a text field (default: yes, except plain Ctrl+letter edits). */
  inText?: boolean | undefined;
}

/** Runs the command whose shortcut was pressed (not while a dialog over the page has focus). */
export function useShortcuts(commands: Command[]) {
  const ref = useRef(commands);
  ref.current = commands;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('[role=dialog][aria-modal=true]')) return;
      const c = ref.current.find((x) => x.shortcut && matches(x.shortcut, e));
      if (!c) return;
      const typing = !!target?.closest?.('input, textarea, select, [contenteditable=true], .ag-cell-inline-editing, .ag-popup-editor');
      if (typing && c.inText === false) return;
      e.preventDefault();
      if (!c.disabled) c.run();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export function MenuBar({ commands }: { commands: Command[] }) {
  const { t } = useI18n();
  const [open, setOpen] = useState<MenuId | undefined>();
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => bar.current && !bar.current.contains(e.target as Node) && setOpen(undefined);
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  const items = (m: MenuId) => commands.filter((c) => c.menu === m);
  const move = (dir: 1 | -1) => setOpen((o) => MENUS[(MENUS.indexOf(o ?? 'file') + dir + MENUS.length) % MENUS.length]);

  return (
    <div ref={bar} role="menubar" aria-label={t('menu.label')} className="flex items-center gap-0.5 text-[13px]">
      {MENUS.map((m) => (
        <div key={m} className="relative">
          <Tip text={t(`help.menu.${m}`)} quiet>
          <button
            type="button"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={open === m}
            onClick={() => setOpen(open === m ? undefined : m)}
            onMouseEnter={() => open && setOpen(m)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') move(1);
              if (e.key === 'ArrowLeft') move(-1);
              if (e.key === 'ArrowDown') setOpen(m);
            }}
            className={`rounded px-2 py-1 ${open === m ? 'bg-slate-200 text-slate-900' : 'text-slate-700 hover:bg-slate-100'}`}
          >
            {t(`menu.${m}`)}
          </button>
          </Tip>
          {open === m && <MenuList items={items(m)} onDone={() => setOpen(undefined)} onSide={move} />}
        </div>
      ))}
    </div>
  );
}

function MenuList({ items, onDone, onSide }: { items: Command[]; onDone: () => void; onSide: (dir: 1 | -1) => void }) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus();
  }, [items]);
  const focusNext = (dir: 1 | -1) => {
    const buttons = [...(list.current?.querySelectorAll<HTMLButtonElement>('button:not([disabled])') ?? [])];
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[(i + dir + buttons.length) % buttons.length]?.focus();
  };
  return (
    <div
      ref={list}
      role="menu"
      className="absolute left-0 top-full z-50 mt-1 max-h-[calc(100vh-48px)] min-w-72 overflow-y-auto rounded-lg bg-white py-1 shadow-lg ring-1 ring-slate-200"
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown') (e.preventDefault(), focusNext(1));
        if (e.key === 'ArrowUp') (e.preventDefault(), focusNext(-1));
        if (e.key === 'ArrowRight') onSide(1);
        if (e.key === 'ArrowLeft') onSide(-1);
        if (e.key === 'Escape') onDone();
      }}
    >
      {items.map((c) => (
        <div key={c.id}>
          {c.separator && <div className="my-1 border-t border-slate-100" />}
          <Tip text={c.help} block quiet={!c.tip}>
            <button
              type="button"
              role={c.checked === undefined ? 'menuitem' : 'menuitemradio'}
              aria-checked={c.checked}
              disabled={c.disabled}
              onClick={() => {
                onDone();
                c.run();
              }}
              className="flex w-full items-center gap-3 px-3 py-1.5 text-left text-slate-800 hover:bg-slate-100 focus:bg-slate-100 focus:outline-none disabled:text-slate-400 disabled:hover:bg-transparent"
            >
              <span className="w-3 text-blue-700" aria-hidden>
                {c.checked ? '●' : ''}
              </span>
              <span className="flex-1">{c.label}</span>
              {c.shortcut && <kbd className="font-sans text-[11px] text-slate-500">{c.shortcut}</kbd>}
            </button>
          </Tip>
        </div>
      ))}
    </div>
  );
}
