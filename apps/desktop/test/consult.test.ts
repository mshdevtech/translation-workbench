// The conversation with an AI (§8 "Ask AI"): turns, failures, and answers that come too late.
import { CoreError, type ConsultRow } from '@tw/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const ask = vi.hoisted(() => vi.fn());
vi.mock('../src/backend.ts', () => ({ backend: { gemini: { ask } } }));
const { proposed, useConsult } = await import('../src/consult.ts');

const row = (target: string): ConsultRow => ({ key: 'k', file: 'f', source: 'Chief', refs: [], target, terms: [] });
const chat = () => useConsult.getState().chats.a!;
const sent = () => (ask.mock.calls.at(-1)![2] as { role: string; text: string }[]).map((t) => t.text);

describe('conversation', () => {
  beforeEach(() => {
    ask.mockReset();
    useConsult.setState({ chats: {} });
  });

  it('sends the row first, then only the question, and the translation again once it changed', async () => {
    ask.mockResolvedValue({ text: 'answer' });
    await useConsult.getState().ask('a', row('one'), 'q1');
    expect(sent()[0]).toContain('<original>\nChief');
    await useConsult.getState().ask('a', row('one'), 'q2');
    expect(sent()).toHaveLength(3);
    expect(sent()[2]).toBe('q2');
    await useConsult.getState().ask('a', row('two'), 'q3');
    expect(sent()[4]).toContain('<current_translation>\ntwo');
    expect(chat().turns.map((t) => t.role)).toEqual(['user', 'model', 'user', 'model', 'user', 'model']);
  });

  it('keeps a failed question for another try, and a new question takes its place with the row', async () => {
    ask.mockRejectedValueOnce(new CoreError('gemini.quota', {}, 'x'));
    await useConsult.getState().ask('a', row('one'), 'q1');
    expect([chat().error?.code, chat().busy, chat().turns.length]).toEqual(['gemini.quota', false, 1]);
    ask.mockRejectedValueOnce(new CoreError('gemini.busy', {}, 'x'));
    await useConsult.getState().ask('a', row('one'), 'q2');
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatch(/<original>[\s\S]*q2$/);
    ask.mockResolvedValueOnce({ text: 'fine' });
    await useConsult.getState().retry('a');
    expect([chat().error, chat().turns.length, chat().known]).toEqual([undefined, 2, 'one']);
  });

  it('drops an answer to a conversation that was forgotten, and asks one question at a time', async () => {
    let answer = (_: { text: string }) => {};
    ask.mockReturnValueOnce(new Promise<{ text: string }>((ok) => (answer = ok)));
    const first = useConsult.getState().ask('a', row('one'), 'q1');
    await useConsult.getState().ask('a', row('one'), 'q2');
    expect(ask).toHaveBeenCalledTimes(1);
    useConsult.getState().forget('a');
    answer({ text: 'late' });
    await first;
    expect(useConsult.getState().chats.a).toBeUndefined();
  });

  it('shows line breaks of a proposal the same way however they were written', () => {
    expect(proposed('a\\nb')).toBe('a\nb');
    expect(proposed('a\nb')).toBe('a\nb');
  });
});
