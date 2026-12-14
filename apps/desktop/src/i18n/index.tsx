// React side of the interface language: the current language (remembered), the translator hook,
// rich text, core message translation, and the help popup (Tip) used on every control.
import type { CoreMessage } from '@tw/core';
import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode, useId } from 'react';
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
 * Help popup for a control (SPEC §8): shown on hover and on keyboard focus, read by screen readers
 * through aria-describedby. Hidden popups take no space (display: none), so a popup near the edge
 * never widens the page; the 300 ms delay is a CSS animation (.tip-in in styles.css). `align` puts it under the left or the right edge of the control.
 */
export function Tip({ text, children, align = 'start', block = false }: { text: string; children: ReactElement; align?: 'start' | 'end' | undefined; block?: boolean }) {
  const id = useId();
  const describe = (el: ReactElement) => cloneElement(el as ReactElement<{ 'aria-describedby'?: string }>, { 'aria-describedby': id });
  // A <label> around a checkbox or radio: the popup belongs to the control inside it, which is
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
  return (
    <span className={`group/tip relative ${block ? 'flex' : 'inline-flex'}`}>
      {child}
      <span
        role="tooltip"
        id={id}
        className={`tip-in pointer-events-none absolute top-full z-40 mt-1 hidden w-max max-w-xs rounded-md bg-slate-800 px-2.5 py-1.5 text-left text-xs font-normal leading-snug text-white shadow-lg group-focus-within/tip:block group-hover/tip:block ${align === 'end' ? 'right-0' : 'left-0'}`}
      >
        {text}
      </span>
    </span>
  );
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
