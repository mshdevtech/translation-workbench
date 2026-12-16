// React side of the interface language: the current language (remembered), the translator hook,
// rich text, core message translation, and the help popup (Tip) used on every control.
import type { CoreMessage } from '@tw/core';
import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode, useId } from 'react';
import { hoverTip } from '../tooltip.tsx';
import { create } from 'zustand';
import en from './en.json';
import uk from './uk.json';
import { type Catalog, createTranslator, DEFAULT_LANG, LANGUAGES, type Lang, type Params, splitRich, type Translator } from './translate.ts';

export { LANGUAGES, type Lang } from './translate.ts';

const CATALOGS: Record<Lang, Catalog> = { en: en as Catalog, uk: uk as Catalog };
const LANG_KEY = 'tw.lang';

function savedLang(): Lang {
  try {
    const v = localStorage.getItem(LANG_KEY);
    return v && v in LANGUAGES ? (v as Lang) : DEFAULT_LANG;
  } catch {
    return DEFAULT_LANG;
  }
}

interface I18nState extends Translator {
  setLang(lang: Lang): void;
  /** A core message (code + params) in the interface language. */
  m(message: CoreMessage): string;
}

function build(lang: Lang): Omit<I18nState, 'setLang'> {
  const tr = createTranslator(lang, CATALOGS);
  return {
    ...tr,
    m(message) {
      // Where it happened (file, line) is added around the message, so no message text repeats it.
      const { file, line } = message.params;
      const text = tr.t(`core.${message.code}`, message.params);
      if (file !== undefined && line !== undefined) return tr.t('core.at.fileLine', { file, line, text });
      if (file !== undefined) return tr.t('core.at.file', { file, text });
      if (line !== undefined) return tr.t('core.at.line', { line, text });
      return text;
    },
  };
}

export const useI18n = create<I18nState>((set) => ({
  ...build(savedLang()),
  setLang(lang) {
    try {
      localStorage.setItem(LANG_KEY, lang);
    } catch {
      /* not remembered: the choice still applies to this session */
    }
    document.documentElement.lang = lang;
    set(build(lang));
  },
}));

/** For code outside React (store actions). */
export const i18n = () => useI18n.getState();
export type { Params };

/** A translated message with <b> and <code> rendered. */
export function Rich({ text }: { text: string }) {
  return (
    <>
      {splitRich(text).map((p, i) =>
        p.tag === 'b' ? (
          <b key={i}>{p.text}</b>
        ) : p.tag === 'code' ? (
          <code key={i} className="rounded bg-slate-100 px-1 text-[0.95em]">
            {p.text}
          </code>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

/**
 * Help for a control (SPEC §8). The text is always tied to the control through aria-describedby,
 * so a screen reader reads it. It shows as a tooltip (the shared host, tooltip.tsx) on hover and
 * on keyboard focus, except when `quiet`: obvious controls whose label already says what they do
 * (menu items, plain toolbar buttons, navigation) keep the text for screen readers only (M8 item 2).
 * `align` is kept for old call sites; placement is now automatic.
 */
export function Tip({
  text,
  children,
  block = false,
  quiet = false,
  whenTruncated = false,
}: {
  text: string;
  children: ReactElement;
  align?: 'start' | 'end' | undefined;
  block?: boolean;
  quiet?: boolean;
  /** Show the tooltip only while a label inside (class `truncate`) is cut off. */
  whenTruncated?: boolean;
}) {
  const id = useId();
  const describe = (el: ReactElement) => cloneElement(el as ReactElement<{ 'aria-describedby'?: string }>, { 'aria-describedby': id });
  // A <label> around a checkbox or radio: the help belongs to the control inside it, which is
  // what gets focus and what a screen reader announces.
  const child =
    children.type === 'label'
      ? cloneElement(
          children,
          {},
          Children.map((children.props as { children?: ReactNode }).children, (k) =>
            isValidElement(k) && (k.type === 'input' || k.type === 'select' || k.type === 'textarea') ? describe(k) : k,
          ),
        )
      : describe(children);
  const events = quiet ? {} : hoverTip(() => text, 'help', whenTruncated ? labelCut : undefined);
  return (
    <span className={block ? 'flex' : 'inline-flex'} {...events}>
      {child}
      <span id={id} className="sr-only">
        {text}
      </span>
    </span>
  );
}

/** True when a `truncate` label inside the element is cut off. */
function labelCut(el: Element): boolean {
  return [...el.querySelectorAll<HTMLElement>('.truncate')].some((x) => x.scrollWidth > x.clientWidth + 1);
}

/** A small "?" that explains a panel or section; same popup as Tip. */
export function PanelHelp({ text, label }: { text: string; label: string }) {
  return (
    <Tip text={text}>
      <button type="button" aria-label={label} className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-semibold text-slate-500 ring-1 ring-slate-300 hover:bg-slate-100">
        ?
      </button>
    </Tip>
  );
}

export type { ReactNode };
