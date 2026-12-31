// Conversations with an AI about single rows (§8 "Ask AI"). They live as long as the app is open,
// so closing the editor or going to another row keeps them; an answer that comes late still lands
// in its conversation. Nothing is sent without a click, and nothing here changes a row.
import { answerParts, consultFirst, consultNext, type ConsultProject, consultPrompt, type ConsultRow, consultSystem, type ConsultTurn, type CoreMessage, GEMINI_DEFAULT_MODEL, messageOf, type Unit } from '@tw/core';
import { create } from 'zustand';
import { backend } from './backend.ts';
import { i18n } from './i18n/index.tsx';
import { fromEditor, toEditor } from './logic/editor.ts';
import { loadPref, savePref } from './logic/prefs.ts';
import { useStore } from './store.ts';

export interface Chat {
  turns: ConsultTurn[];
  busy: boolean;
  /** The model is overloaded: asked again, or another one asked. */
  slow?: boolean;
  error?: CoreMessage | undefined;
  /** The translation the model has seen last. */
  known: string;
}

const isText = (v: unknown): v is string => typeof v === 'string';
const MODEL_ID = /^[a-z0-9.-]+$/;
const isModel = (v: unknown): v is string => isText(v) && MODEL_ID.test(v);

/** The model is a choice for the whole app; the note about the project belongs to the project. */
export const geminiModel = () => loadPref('', 'gemini.model', GEMINI_DEFAULT_MODEL, isModel);
export const setGeminiModel = (id: string) => savePref('', 'gemini.model', id);
export const consultAbout = () => loadPref(useStore.getState().root ?? '', 'consult.about', '', isText);
export const setConsultAbout = (text: string) => savePref(useStore.getState().root ?? '', 'consult.about', text);

export const chatId = (unit: Unit) => `${useStore.getState().root ?? ''}\u0000${unit.file}\u0000${unit.key}`;

/** What is known about a row, with the translation as it stands now (game text, `\n` for line breaks). */
export function consultRow(unit: Unit, target: string, others?: string[]): ConsultRow {
  const { project, qa } = useStore.getState();
  return {
    key: unit.key,
    file: unit.file,
    source: unit.source,
    prevSource: unit.prevSource || undefined,
    refs: (project?.config.languages.reference ?? []).map((r) => ({ id: r.id, lang: r.lang, text: unit.refs[r.id] ?? '' })),
    target,
    terms: (qa?.ctx.glossary.entriesIn(unit) ?? []).map(({ source, target: to, note }) => ({ source, target: to, note })),
    others,
  };
}

export const consultProject = (): ConsultProject => {
  const config = useStore.getState().project?.config;
  return {
    game: config?.game ?? '',
    source: config?.languages.source ?? '',
    target: config?.languages.target ?? '',
    about: consultAbout(),
    answerIn: i18n().lang,
  };
};

/** Everything a question sends, as one text for another chat. */
export const promptFor = (row: ConsultRow, question: string) => consultPrompt(consultProject(), row, question);

/** The first question, by whether there is a translation to judge. */
export const firstQuestion = (target: string) => i18n().t(target.trim() === '' ? 'consult.first.empty' : 'consult.first');

/** The proposed text as the editor shows it, whichever way the model wrote its line breaks. */
export const proposed = (text: string) => toEditor(fromEditor(text));
export { answerParts };

interface ConsultState {
  chats: Record<string, Chat>;
  /** The row whose editor opens with the conversation (from the row menu). */
  openFor?: string | undefined;
  setOpenFor(id: string | undefined): void;
  ask(id: string, row: ConsultRow, question: string): Promise<void>;
  /** Sends the last question again after a failure. */
  retry(id: string): Promise<void>;
  /** Forgets the conversation; an answer still on its way is dropped. */
  forget(id: string): void;
}

export const useConsult = create<ConsultState>((set, get) => {
  const put = (id: string, chat: Chat) => set({ chats: { ...get().chats, [id]: chat } });

  const send = async (id: string, turns: ConsultTurn[], known: string, knownBefore: string) => {
    put(id, { turns, busy: true, known: knownBefore });
    // Forgotten or asked again meanwhile: this answer has no place any more.
    const mine = () => get().chats[id]?.turns === turns;
    try {
      const system = consultSystem(consultProject());
      const answer = await backend.gemini.ask(geminiModel(), system, turns, () => {
        if (mine()) put(id, { turns, busy: true, slow: true, known: knownBefore });
      });
      if (mine()) put(id, { turns: [...turns, { role: 'model', ...answer }], busy: false, known });
    } catch (e) {
      if (mine()) put(id, { turns, busy: false, error: messageOf(e), known: knownBefore });
    }
  };
  /** What the unanswered last question told the model, for sending it again. */
  const asked = new Map<string, string>();

  return {
    chats: {},
    setOpenFor: (openFor) => set({ openFor }),
    async ask(id, row, question) {
      const chat = get().chats[id];
      if (chat?.busy || question.trim() === '') return;
      // A question that got no answer is replaced: the turns must alternate.
      const before = chat?.turns.at(-1)?.role === 'user' ? chat.turns.slice(0, -1) : (chat?.turns ?? []);
      const known = chat?.known ?? '';
      const turn = before.length === 0 ? consultFirst(row, question.trim()) : consultNext(question.trim(), row.target === known ? undefined : row.target);
      asked.set(id, row.target);
      await send(id, [...before, turn], row.target, known);
    },
    async retry(id) {
      const chat = get().chats[id];
      if (!chat || chat.busy || chat.turns.at(-1)?.role !== 'user') return;
      await send(id, [...chat.turns], asked.get(id) ?? chat.known, chat.known);
    },
    forget(id) {
      const { [id]: _, ...chats } = get().chats;
      asked.delete(id);
      set({ chats });
    },
  };
});
