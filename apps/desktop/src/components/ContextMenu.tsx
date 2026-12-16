// A right-click menu with submenus (M8 item 6), kept inside the window (item 15). Arrow keys move,
// Right opens a submenu, Left closes it, Enter runs, Escape closes; a click outside closes it.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Tip } from '../i18n/index.tsx';
import { placeMenu, placeSubmenu } from '../logic/placement.ts';

export interface MenuItem {
  label: string;
  /** Help shown as a tooltip: only for items whose label does not say enough. */
  help?: string | undefined;
  run?: (() => void) | undefined;
  disabled?: boolean | undefined;
  shortcut?: string | undefined;
  separator?: boolean | undefined;
  submenu?: MenuItem[] | undefined;
}

const viewSize = () => ({ width: window.innerWidth, height: window.innerHeight });

function MenuPanel({
  items,
  at,
  item,
  label,
  onDone,
  onBack,
  autoFocus = true,
}: {
  items: MenuItem[];
  at?: { x: number; y: number } | undefined;
  item?: DOMRect | undefined;
  label: string;
  onDone: () => void;
  onBack?: (() => void) | undefined;
  autoFocus?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | undefined>();
  const [sub, setSub] = useState<{ index: number; rect: DOMRect; focus: boolean } | undefined>();
  useLayoutEffect(() => {
    if (!box.current) return;
    const size = { width: box.current.offsetWidth, height: box.current.offsetHeight };
    setPos(item ? placeSubmenu({ left: item.left, top: item.top, width: item.width, height: item.height }, size, viewSize()) : placeMenu(at ?? { x: 0, y: 0 }, size, viewSize()));
  }, [at, item]);
  useEffect(() => {
    if (pos && autoFocus) box.current?.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus();
  }, [pos, autoFocus]);

  const buttons = () => [...(box.current?.querySelectorAll<HTMLButtonElement>(':scope > div > span > button:not([disabled])') ?? [])];
  const focusNext = (dir: 1 | -1) => {
    const list = buttons();
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    list[(i + dir + list.length) % list.length]?.focus();
  };
  const openSub = (index: number, el: HTMLElement, focus: boolean) => setSub({ index, rect: el.getBoundingClientRect(), focus });

  return (
    <div
      ref={box}
      role="menu"
      aria-label={label}
      style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden' }}
      className="fixed z-[60] max-h-[calc(100vh-16px)] min-w-56 max-w-sm overflow-y-auto rounded-lg bg-white py-1 text-sm shadow-lg ring-1 ring-slate-200"
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown') (e.preventDefault(), focusNext(1));
        else if (e.key === 'ArrowUp') (e.preventDefault(), focusNext(-1));
        else if (e.key === 'ArrowLeft' && onBack) (e.preventDefault(), e.stopPropagation(), onBack());
        else if (e.key === 'Escape') (e.preventDefault(), e.stopPropagation(), onBack ? onBack() : onDone());
      }}
    >
      {items.map((it, i) => {
        return (
          <div key={i}>
            {it.separator && i > 0 && <div className="my-1 border-t border-slate-100" />}
            <Tip text={it.help ?? it.label} block quiet={!it.help}>
          <button
            type="button"
            role="menuitem"
            disabled={it.disabled}
            aria-haspopup={it.submenu ? 'menu' : undefined}
            aria-expanded={it.submenu ? sub?.index === i : undefined}
            onMouseEnter={(e) => (it.submenu && !it.disabled ? openSub(i, e.currentTarget, false) : setSub(undefined))}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight' && it.submenu && !it.disabled) {
                e.preventDefault();
                e.stopPropagation();
                openSub(i, e.currentTarget, true);
              }
            }}
            onClick={(e) => {
              if (it.submenu) return openSub(i, e.currentTarget, true);
              onDone();
              it.run?.();
            }}
            className="flex w-full items-center gap-3 px-3 py-1.5 text-left text-slate-800 hover:bg-slate-100 focus:bg-slate-100 focus:outline-none disabled:text-slate-400 disabled:hover:bg-transparent"
          >
            <span className="flex-1">{it.label}</span>
            {it.shortcut && <kbd className="font-sans text-[11px] text-slate-500">{it.shortcut}</kbd>}
            {it.submenu && (
              <span aria-hidden className="text-slate-400">
                ›
              </span>
            )}
          </button>
            </Tip>
          </div>
        );
      })}
      {sub && items[sub.index]?.submenu && (
        <SubMenu
          key={sub.index}
          items={items[sub.index]!.submenu!}
          rect={sub.rect}
          label={items[sub.index]!.label}
          focus={sub.focus}
          onDone={onDone}
          onBack={() => {
            const at = sub.index;
            setSub(undefined);
            requestAnimationFrame(() => box.current?.querySelectorAll<HTMLButtonElement>(':scope > div > span > button')[at]?.focus());
          }}
        />
      )}
    </div>
  );
}

function SubMenu({ items, rect, label, focus, onDone, onBack }: { items: MenuItem[]; rect: DOMRect; label: string; focus: boolean; onDone: () => void; onBack: () => void }) {
  return <MenuPanel items={items} item={rect} label={label} onDone={onDone} onBack={onBack} autoFocus={focus} />;
}

/** The menu at a point; closes on a click outside, Escape, scrolling or resizing. */
export function ContextMenu({ at, items, label, onClose }: { at: { x: number; y: number }; items: MenuItem[]; label: string; onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDown = (e: MouseEvent) => root.current && !root.current.contains(e.target as Node) && onClose();
    const onScroll = (e: Event) => root.current && !root.current.contains(e.target as Node) && onClose();
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onClose);
    window.addEventListener('blur', onClose);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose]);
  return (
    <div ref={root}>
      <MenuPanel items={items} at={at} label={label} onDone={onClose} />
    </div>
  );
}
