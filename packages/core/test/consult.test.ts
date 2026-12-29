import { describe, expect, it } from 'vitest';
import { answerParts, consultFirst, consultNext, type ConsultRow, consultSystem, CoreError, GEMINI_DEFAULT_MODEL, GEMINI_PATHS, geminiClient } from '../src/index.ts';

const row: ConsultRow = {
  key: 'unit_7', file: 'text/db/units.loc.tsv', source: 'The Chief\\nrides', refs: [{ id: 'de', lang: 'de', text: 'Der Chef' }, { id: 'fr', lang: 'fr', text: ' ' }],
  target: 'Le chef', terms: [{ source: 'Chief', target: 'Warlord', note: 'title' }],
};
const project = { game: 'some-game', source: 'en', target: 'uk', about: 'A mod set in 1212.', answerIn: 'uk' };

/** A Gemini that answers with what it is given and remembers what it was sent. */
const fake = (status: number, body: unknown) => {
  const sent: { method: string; path: string; body?: string | undefined }[] = [];
  const client = geminiClient(async (method, path, text) => {
    sent.push({ method, path, body: text });
    return { status, body: typeof body === 'string' ? body : JSON.stringify(body) };
  });
  return { client, sent };
};
const codeOf = (p: Promise<unknown>) => p.then(() => 'no error', (e: unknown) => (e instanceof CoreError ? e.code : String(e)));

describe('what is sent', () => {
  it('the first message has the key, original, references with text, translation, glossary and question', () => {
    const t = consultFirst(row, 'Is it accurate?');
    for (const part of ['<key>\nunit_7\n', 'units.loc.tsv', 'The Chief\\nrides', '<reference id="de" language="de">\nDer Chef', '<current_translation>\nLe chef', 'Chief = Warlord (title)']) expect(t.text).toContain(part);
    expect(t.text).not.toContain('id="fr"');
    expect(t.text.endsWith('Is it accurate?')).toBe(true);
    expect(t.question).toBe('Is it accurate?');
  });

  it('adds the previous original and other translations only when there are any', () => {
    expect(consultFirst(row, 'q').text).not.toMatch(/before_update|other_translations/);
    const t = consultFirst({ ...row, target: '', prevSource: 'The Chief walks', others: ['A', 'B'] }, 'q').text;
    expect(t).toContain('The Chief walks');
    expect(t).toContain('A\n---\nB');
    expect(t).toContain('(none yet)');
  });

  it('a later message repeats the translation only when it changed', () => {
    expect(consultNext('Why?').text).toBe('Why?');
    expect(consultNext('And now?', 'New')).toEqual({ role: 'user', question: 'And now?', text: '<current_translation>\nNew\n</current_translation>\n\nAnd now?' });
  });

  it('the instructions name the languages and hold what the user says about the project', () => {
    const s = consultSystem(project);
    expect(s).toContain('from "en" to "uk"');
    expect(s).toContain('A mod set in 1212.');
    expect(consultSystem({ ...project, about: ' ' })).not.toContain('What the translator says');
  });
});

describe('answers', () => {
  it('splits text and proposed translations', () => {
    expect(answerParts('Not quite.\n<translation>Text one</translation>\nor\n<translation>\nText\\ntwo\n</translation>')).toEqual([
      { kind: 'text', text: 'Not quite.' }, { kind: 'translation', text: 'Text one' }, { kind: 'text', text: 'or' }, { kind: 'translation', text: 'Text\\ntwo' },
    ]);
  });
  it('leaves an unclosed pair as text and drops empty ones', () => {
    expect(answerParts('A <translation>cut')).toEqual([{ kind: 'text', text: 'A <translation>cut' }]);
    expect(answerParts('A<translation> </translation>')).toEqual([{ kind: 'text', text: 'A' }]);
  });
});

describe('Gemini', () => {
  it('sends the whole conversation to an allowed path and leaves thoughts out of the answer', async () => {
    const { client, sent } = fake(200, { candidates: [{ content: { parts: [{ text: 'thinking', thought: true }, { text: 'Good' }, { text: ' work' }] } }] });
    expect(await client.ask(GEMINI_DEFAULT_MODEL, 'sys', [consultNext('a'), { role: 'model', text: 'b' }, consultNext('c')])).toBe('Good work');
    expect(sent[0]!.path).toMatch(GEMINI_PATHS);
    expect(JSON.parse(sent[0]!.body!)).toEqual({
      systemInstruction: { parts: [{ text: 'sys' }] },
      contents: [{ role: 'user', parts: [{ text: 'a' }] }, { role: 'model', parts: [{ text: 'b' }] }, { role: 'user', parts: [{ text: 'c' }] }],
    });
  });

  it('lists only models for a text conversation', async () => {
    const m = (name: string, ...supportedGenerationMethods: string[]) => ({ name: `models/${name}`, displayName: name.toUpperCase(), supportedGenerationMethods });
    const { client, sent } = fake(200, { models: [m('gemini-x-flash', 'generateContent'), m('gemini-x-tts', 'generateContent'), m('gemini-embed', 'embedContent'), m('other', 'generateContent')] });
    expect(await client.models()).toEqual([{ id: 'gemini-x-flash', name: 'GEMINI-X-FLASH' }]);
    expect(sent[0]!.path).toMatch(GEMINI_PATHS);
  });

  it('tells failures apart', async () => {
    const error = (status: number, message: string) => codeOf(fake(status, { error: { message } }).client.ask('m', 's', []));
    expect(await error(400, 'API key not valid.')).toBe('gemini.key');
    expect(await error(403, 'x')).toBe('gemini.key');
    expect(await error(404, 'x')).toBe('gemini.model');
    expect(await error(429, 'x')).toBe('gemini.quota');
    expect(await error(503, 'x')).toBe('gemini.busy');
    expect(await error(400, 'bad request')).toBe('gemini.http');
    expect(await codeOf(fake(502, '<html>').client.models())).toBe('gemini.busy');
    expect(await codeOf(fake(200, { promptFeedback: { blockReason: 'SAFETY' } }).client.ask('m', 's', []))).toBe('gemini.noAnswer');
  });

  it('allows no other path', () => {
    for (const p of ['/v1beta/models', '/v1beta/files', '/v1beta/models/../x:generateContent', '/v1beta/models/a:generateContent?key=1']) expect(p).not.toMatch(GEMINI_PATHS);
  });
});
