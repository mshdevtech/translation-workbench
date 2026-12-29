import { describe, expect, it } from 'vitest';
import { aiBatches, aiCost, aiKey, type AiTask, CoreError, estimateAi, type GeminiJson, loadAiAnswers, readAiLedger, runAi } from '../src/index.ts';
import { MemFs } from './fs-helpers.ts';

const task: AiTask = { id: 't-1', system: 'Answer.', schema: {}, answerTokens: 100 };
const M = 'gemini-flash-latest';
const questions = Array.from({ length: 40 }, (_, i) => `question ${i}`);
const numbersOf = (body: string) => [...body.matchAll(/^#(\d+)\n(.*)$/gm)].map((m) => ({ i: Number(m[1]), q: m[2] }));
const good = (body: string): GeminiJson => ({ text: JSON.stringify(numbersOf(body).map(({ i, q }) => ({ i, q }))), whole: true, usage: { in: 1000, out: 500 } });
/** A model that answers as told and remembers the requests. */
const model = (answer: (body: string, nth: number) => GeminiJson | Promise<GeminiJson> = good) => {
  const sent: string[] = [];
  return { sent, json: async (_m: string, _s: string, body: string) => (sent.push(body), answer(body, sent.length)) };
};
const quiet = { model: M, cap: 100, sleep: async () => {}, now: () => new Date('2027-01-02T00:00:00Z') };

describe('AI jobs', () => {
  it('asks several questions in one request and keeps every answer', async () => {
    const fs = new MemFs({});
    const m = model();
    const seen: number[] = [];
    const r = await runAi(fs, m, task, questions, { ...quiet, onAnswers: (a) => seen.push(a.size) });
    expect(m.sent).toHaveLength(3);
    expect(r).toEqual({ answered: 40, left: 0, usd: 3 * aiCost(M, 1000, 500) });
    expect(seen.reduce((a, b) => a + b)).toBe(40);
    const kept = await loadAiAnswers(fs);
    expect(kept.size).toBe(40);
    // Each answer belongs to its own question.
    expect(kept.get(aiKey(task, M, 'question 17'))).toEqual({ q: 'question 17' });
    expect(kept.has(aiKey(task, 'gemini-other', 'question 17'))).toBe(false);
    expect((await readAiLedger(fs)).map((e) => e.questions).sort()).toEqual([10, 15, 15]);
  });

  it('starts a new request for long questions', () => {
    expect(aiBatches(['a'.repeat(15_000), 'b'.repeat(15_000), 'c']).map((b) => b.length)).toEqual([1, 2]);
  });

  it('corrects the estimate by what earlier requests cost', async () => {
    const fs = new MemFs({});
    const before = estimateAi(task, M, questions, []);
    expect(before.measured).toBe(false);
    await runAi(fs, model(), task, questions.slice(0, 15), quiet);
    const after = estimateAi(task, M, questions.slice(15, 30), await readAiLedger(fs));
    expect(after.measured).toBe(true);
    expect(after.usd).toBeCloseTo(aiCost(M, 1000, 500), 3);
  });

  it('stops before a request that would pass the limit', async () => {
    const m = model();
    const r = await runAi(new MemFs({}), m, task, questions, { ...quiet, cap: 0.012 });
    expect(r.stopped).toBe('cap');
    expect(m.sent.length).toBeLessThan(3);
    expect(r.left).toBe(40 - r.answered);
  });

  it('asks in halves when an answer is cut off, and leaves a question that never works', async () => {
    const m = model((body) => (body.includes('question 3\n') || body.endsWith('question 3') ? { text: '[{"i":1', whole: false, usage: { in: 1, out: 1 } } : good(body)));
    const r = await runAi(new MemFs({}), m, task, questions.slice(0, 8), quiet);
    expect(r).toMatchObject({ answered: 7, left: 1 });
    expect(r.stopped).toBeUndefined();
  });

  it('waits when Google says so, and stops at the limit of the day or a refused key', async () => {
    const fail = (code: string, params: Record<string, number> = {}) => { throw new CoreError(code, params, code); };
    const waits: number[] = [];
    const slow = model((b, nth) => (nth === 1 ? fail('gemini.quota', { retry: 30 }) : good(b)));
    expect(await runAi(new MemFs({}), slow, task, ['a'], { ...quiet, onWait: (s) => waits.push(s) })).toMatchObject({ answered: 1, left: 0 });
    expect(waits).toEqual([31, 0]);
    const day = model(() => fail('gemini.quota', { retry: 30, perDay: 1 }));
    expect(await runAi(new MemFs({}), day, task, ['a'], quiet)).toMatchObject({ answered: 0, left: 1, stopped: 'quota-day' });
    const key = model(() => fail('gemini.key'));
    expect(await runAi(new MemFs({}), key, task, ['a'], quiet)).toMatchObject({ stopped: 'error', error: { code: 'gemini.key' } });
    expect(key.sent).toHaveLength(1);
    const busy = model(() => fail('gemini.busy'));
    expect(await runAi(new MemFs({}), busy, task, ['a'], quiet)).toMatchObject({ stopped: 'error' });
    expect(busy.sent).toHaveLength(4);
  });

  it('stops when asked to, and keeps what it has', async () => {
    const fs = new MemFs({});
    let stop = false;
    const r = await runAi(fs, model(), task, Array.from({ length: 200 }, (_, i) => `q${i}`), { ...quiet, stop: () => stop, onAnswers: () => void (stop = true) });
    expect(r.stopped).toBe('user');
    expect(r.answered).toBeGreaterThan(0);
    expect((await loadAiAnswers(fs)).size).toBe(r.answered);
  });

  it('prices: Flash-Lite is cheaper, an unknown model counts as Flash', () => {
    expect(aiCost('gemini-3.5-flash-lite', 1e6, 0)).toBe(0.3);
    expect(aiCost('something', 0, 1e6)).toBe(7.5);
  });
});
