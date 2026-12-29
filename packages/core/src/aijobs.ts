// Many small questions to an AI in one go (§8 "AI jobs"): several to a request, each answer kept, the
// cost known before and limited while it runs. What is asked is a task's business (aiconsistency.ts).
//
// - An answer is stored in .cache/ai as soon as it comes, under a hash of the task, the
//   model and the question, so nothing is paid for twice and a stopped run goes on later.
// - Every request is written to a ledger with the tokens Google counted. Later estimates are corrected
//   by it, and the limit of a run is checked before each request.
// - A run asks one model only. Answers of another one, taken because it was free at the moment, would
//   mix qualities and prices; so a run waits, or stops and says why.
import type { GeminiClient, GeminiUsage } from './consult.ts';
import type { ProjectFs, ReadFs } from './fs.ts';
import { sourceHash } from './hash.ts';
import { appendLines, jsonl, readText } from './jsonl.ts';
import { CoreError, type CoreMessage, messageOf } from './messages.ts';

const ANSWERS = '.cache/ai/answers.jsonl';
const LEDGER = '.cache/ai/ledger.jsonl';

export interface AiTask {
  /** With a version: another one when changed instructions should ask everything again. */
  id: string;
  /** Instructions; they say that the answer is an array of objects with the question's number in `i`. */
  system: string;
  schema: object;
  /** Expected answer tokens for one question, thinking included, until the ledger knows better. */
  answerTokens: number;
}

/** An answer as it came, without its number. The task checks what is in it. */
export type AiAnswer = Record<string, unknown>;

export interface AiLedgerEntry {
  at: string;
  task: string;
  model: string;
  questions: number;
  /** Tokens as Google counted them; `out` includes thinking. */
  in: number;
  out: number;
  /** Input tokens as they were estimated. */
  guess: number;
  usd: number;
}

// ---------------------------------------------------------------- tokens and prices

/** Letters outside Latin take more tokens. Close enough for a first estimate; the ledger corrects it. */
export function guessTokens(text: string): number {
  const other = (text.match(/[^\u0000-\u024f]/g) ?? []).length;
  return Math.ceil(other / 2.8 + (text.length - other) / 3.8);
}

/**
 * US dollars for a million tokens in and out, from Google's price page (read 2026-12-29, the prices
 * from 2027-01-01). An unknown model counts as a Flash.
 */
const PRICES: [RegExp, number, number][] = [
  [/^gemini-3\.1-flash-lite/, 0.25, 1.5],
  [/flash-lite/, 0.3, 2.5],
  [/-pro/, 2, 12],
  [/./, 1.5, 7.5],
];
export function aiCost(model: string, tokensIn: number, tokensOut: number): number {
  const [, i, o] = PRICES.find(([re]) => re.test(model))!;
  return (tokensIn * i + tokensOut * o) / 1e6;
}

// ---------------------------------------------------------------- cache and ledger

/** The note about the project is not part of it: a changed note should not make every answer be paid for again. */
export const aiKey = (task: AiTask, model: string, question: string): string => sourceHash(JSON.stringify([task.id, model, question]));

export async function loadAiAnswers(fs: ReadFs): Promise<Map<string, AiAnswer>> {
  return new Map(jsonl<{ k: string; a: AiAnswer }>(await readText(fs, ANSWERS)).map((e) => [e.k, e.a]));
}
export const readAiLedger = async (fs: ReadFs): Promise<AiLedgerEntry[]> => jsonl<AiLedgerEntry>(await readText(fs, LEDGER));

export interface AiEstimate {
  questions: number;
  requests: number;
  usd: number;
  /** From earlier requests of the same task to the same model. */
  measured: boolean;
}

const MAX_QUESTIONS = 15;
const MAX_TOKENS = 6000;
/** Bounds what one request can cost; a longer answer is cut, and its questions are asked in halves. */
const MAX_ANSWER = 16_384;

export function aiBatches(questions: readonly string[]): string[][] {
  const out: string[][] = [];
  let size = 0;
  for (const q of questions) {
    const tokens = guessTokens(q);
    const last = out.at(-1);
    if (last && last.length < MAX_QUESTIONS && size + tokens <= MAX_TOKENS) {
      last.push(q);
      size += tokens;
    } else {
      out.push([q]);
      size = tokens;
    }
  }
  return out;
}

const body = (batch: readonly string[]) => batch.map((q, i) => `#${i + 1}\n${q}`).join('\n\n');

/** What a request is expected to cost, corrected by what earlier ones did. */
function costs(task: AiTask, model: string, ledger: readonly AiLedgerEntry[]) {
  const past = ledger.filter((e) => e.task === task.id && e.model === model && e.questions > 0);
  const sum = (f: (e: AiLedgerEntry) => number) => past.reduce((n, e) => n + f(e), 0);
  const measured = past.length > 0;
  const factor = measured && sum((e) => e.guess) > 0 ? sum((e) => e.in) / sum((e) => e.guess) : 1;
  const answer = measured ? sum((e) => e.out) / sum((e) => e.questions) : task.answerTokens;
  const guess = (batch: readonly string[]) => guessTokens(task.system) + guessTokens(body(batch));
  return { measured, guess, of: (batch: readonly string[]) => aiCost(model, guess(batch) * factor, answer * batch.length) };
}

/** For questions that have no answer yet. */
export function estimateAi(task: AiTask, model: string, questions: readonly string[], ledger: readonly AiLedgerEntry[]): AiEstimate {
  const c = costs(task, model, ledger);
  const batches = aiBatches(questions);
  return { questions: questions.length, requests: batches.length, usd: batches.reduce((n, b) => n + c.of(b), 0), measured: c.measured };
}

// ---------------------------------------------------------------- the run

export type AiStop = 'user' | 'cap' | 'quota-day' | 'error';

export interface AiRun {
  answered: number;
  /** Questions without an answer: the run stopped, or the model gave none that can be read. */
  left: number;
  usd: number;
  stopped?: AiStop;
  error?: CoreMessage;
}

export interface AiRunOptions {
  model: string;
  /** The most the run may cost, in US dollars. */
  cap: number;
  stop?: () => boolean;
  /** After each request: what came, and what the run has cost so far. */
  onAnswers?: (answers: ReadonlyMap<string, AiAnswer>, usd: number) => void;
  /** Google asks to wait (seconds); 0 when it goes on. */
  onWait?: (seconds: number) => void;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
}

const AT_ONCE = 3;
const BUSY_WAIT = [2, 8, 20];
const LIMIT_WAITS = 5;

function parse(text: string): AiAnswer[] | undefined {
  try {
    const v = JSON.parse(text.replace(/^\s*```\w*\s*|\s*```\s*$/g, '')) as unknown;
    return Array.isArray(v) ? v.filter((x): x is AiAnswer => typeof x === 'object' && x !== null && !Array.isArray(x)) : undefined;
  } catch {
    return undefined;
  }
}

/** Asks the questions that are given (those with an answer in the cache should be left out). */
export async function runAi(fs: ProjectFs, client: Pick<GeminiClient, 'json'>, task: AiTask, questions: readonly string[], opts: AiRunOptions): Promise<AiRun> {
  const now = opts.now ?? (() => new Date());
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((done) => void setTimeout(done, ms)));
  const cost = costs(task, opts.model, await readAiLedger(fs));
  const queue = aiBatches([...new Set(questions)]);
  let answered = 0;
  let usd = 0;
  let reserved = 0;
  let stopped: AiStop | undefined;
  let error: CoreMessage | undefined;
  /** Writes go one after another: each reads the file it adds to. */
  let writing: Promise<void> = Promise.resolve();
  const append = (path: string, records: object[]) => (writing = writing.then(() => appendLines(fs, path, records)));

  /** Waits in short steps, so that Stop is heard. */
  const pause = async (seconds: number) => {
    opts.onWait?.(seconds);
    for (let s = 0; s < seconds && !opts.stop?.() && !stopped; s++) await sleep(1000);
    opts.onWait?.(0);
  };
  const ask = async (batch: readonly string[]) => {
    for (let busy = 0, limited = 0; ; ) {
      try {
        return await client.json(opts.model, task.system, body(batch), task.schema, MAX_ANSWER);
      } catch (e) {
        const code = e instanceof CoreError ? e.code : '';
        const params = e instanceof CoreError ? e.params : {};
        if (code === 'gemini.quota' && params.perDay) stopped ??= 'quota-day';
        else if (code === 'gemini.quota' && Number(params.retry) > 0 && limited++ < LIMIT_WAITS) await pause(Math.min(90, Number(params.retry) + 1));
        else if (code === 'gemini.busy' && busy < BUSY_WAIT.length) await pause(BUSY_WAIT[busy++]!);
        else stopped ??= 'error';
        if (stopped === 'error') error ??= messageOf(e);
        if (opts.stop?.()) stopped ??= 'user';
        if (stopped) return undefined;
      }
    }
  };
  const book = async (batch: readonly string[], u: GeminiUsage) => {
    const spent = aiCost(opts.model, u.in, u.out);
    usd += spent;
    await append(LEDGER, [{ at: now().toISOString(), task: task.id, model: opts.model, questions: batch.length, in: u.in, out: u.out, guess: cost.guess(batch), usd: spent } satisfies AiLedgerEntry]);
  };
  const worker = async () => {
    while (!stopped) {
      if (opts.stop?.()) {
        stopped = 'user';
        return;
      }
      const batch = queue.shift();
      if (!batch) return;
      const expected = cost.of(batch);
      if (usd + reserved + expected > opts.cap) {
        stopped = 'cap';
        return;
      }
      reserved += expected;
      const r = await ask(batch);
      reserved -= expected;
      if (!r) return;
      await book(batch, r.usage);
      const list = r.whole ? parse(r.text) : undefined;
      if (!list) {
        // Cut off or unreadable: smaller requests get through.
        const half = Math.ceil(batch.length / 2);
        if (batch.length > 1) queue.push(batch.slice(0, half), batch.slice(half));
        continue;
      }
      const got = new Map<string, AiAnswer>();
      for (const { i, ...a } of list) {
        const q = batch[Number(i) - 1];
        if (q !== undefined) got.set(aiKey(task, opts.model, q), a);
      }
      await append(ANSWERS, [...got].map(([k, a]) => ({ k, a, at: now().toISOString() })));
      answered += got.size;
      opts.onAnswers?.(got, usd);
    }
  };
  try {
    await Promise.all(Array.from({ length: AT_ONCE }, worker));
  } catch (e) {
    stopped = 'error';
    error = messageOf(e);
  }
  return { answered, left: new Set(questions).size - answered, usd, ...(stopped && { stopped }), ...(error && { error }) };
}
