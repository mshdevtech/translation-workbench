// Runs of many questions to Gemini (§8 "AI jobs"). A run goes on while the user is in another view;
// its answers are in the project's .cache, so they are there the next time as well.
import { type AiAnswer, type AiLedgerEntry, type AiRun, type AiTask, loadAiAnswers, readAiLedger, runAi } from '@tw/core';
import { create } from 'zustand';
import { backend } from './backend.ts';
import { useStore } from './store.ts';

interface AiState {
  /** The project the rest belongs to. */
  root?: string | undefined;
  answers: ReadonlyMap<string, AiAnswer>;
  ledger: AiLedgerEntry[];
  running?: { done: number; total: number; usd: number; wait: number; stopping?: boolean } | undefined;
  last?: AiRun | undefined;
  load(): Promise<void>;
  start(task: AiTask, model: string, questions: readonly string[], cap: number): Promise<void>;
  stop(): void;
}

export const useAi = create<AiState>((set, get) => ({
  answers: new Map(),
  ledger: [],
  async load() {
    const { root, fs } = useStore.getState();
    if (!fs || root === undefined || (get().root === root && get().running)) return;
    const [answers, ledger] = [await loadAiAnswers(fs), await readAiLedger(fs)];
    if (useStore.getState().root !== root) return;
    set({ answers, ledger, ...(get().root !== root && { root, last: undefined, running: undefined }) });
  },
  async start(task, model, questions, cap) {
    const { root, fs } = useStore.getState();
    if (!fs || get().running || questions.length === 0) return;
    const mine = () => get().root === root && useStore.getState().root === root;
    set({ root, last: undefined, running: { done: 0, total: questions.length, usd: 0, wait: 0 } });
    const last = await runAi(fs, backend.gemini, task, questions, {
      model,
      cap,
      stop: () => !mine() || (get().running?.stopping ?? false),
      onAnswers: (got, usd) => {
        const { running, answers } = get();
        if (mine() && running) set({ answers: new Map([...answers, ...got]), running: { ...running, done: running.done + got.size, usd } });
      },
      onWait: (wait) => {
        const { running } = get();
        if (mine() && running) set({ running: { ...running, wait } });
      },
    });
    const ledger = await readAiLedger(fs);
    if (mine()) set({ last, ledger, running: undefined });
  },
  stop() {
    const { running } = get();
    if (running) set({ running: { ...running, stopping: true } });
  },
}));
