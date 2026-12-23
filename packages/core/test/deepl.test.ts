// M5: DeepL module (SPEC §7) against a fake DeepL. No network.
import { describe, expect, it } from 'vitest';
import {
  acceptDraft,
  AUTO_LANG,
  attachDrafts,
  billableOf,
  buildTm,
  type DeeplGlossary,
  DeeplHttpError,
  deeplHost,
  deeplHttpTransport,
  DEEPL_PATHS,
  deeplBillable,
  type DeeplTransport,
  type DeeplTranslateRequest,
  loadDeeplCache,
  loadProject,
  messageOf,
  parseProjectYaml,
  planDeepl,
  planText,
  readLedger,
  repairTagSpaces,
  runDeepl,
  runText,
  segmentsOf,
  sourceHash,
} from '../src/index.ts';
import { MemFs } from './fs-helpers.ts';

const TAG = /<(?:x|br|sep) id="\d+"\/>/g;

/** Translates by upper-casing the words outside tags; bills like DeepL (tags free). */
class FakeDeepl implements DeeplTransport {
  calls: DeeplTranslateRequest[] = [];
  count = 0;
  limit = 500_000;
  glossaryList: DeeplGlossary[] = [];
  entries = 'Iron\tZhelizo';
  /** Fail the next calls with these HTTP statuses. */
  failures: number[] = [];
  /** Drop the space after tags, as DeepL did in M0. */
  dropSpaceAfterTags = false;

  languageList = { source: ['en', 'ru', 'uk'], target: ['en', 'en-gb', 'ru', 'uk'] };
  async usage() {
    return { count: this.count, limit: this.limit };
  }
  async languages() {
    return this.languageList;
  }
  async glossaries() {
    return this.glossaryList;
  }
  async glossaryEntries() {
    return this.entries;
  }
  async translate(req: DeeplTranslateRequest) {
    const status = this.failures.shift();
    if (status !== undefined) throw new DeeplHttpError(status, 'fake');
    this.calls.push(req);
    return req.texts.map((t) => {
      const parts = t.split(/(<(?:x|br|sep) id="\d+"\/>)/);
      let text = parts.map((p) => (TAG.test(p) ? p : p.toUpperCase())).join('');
      TAG.lastIndex = 0;
      if (this.dropSpaceAfterTags) text = text.replace(/(\/>) /g, '$1');
      const billed = billableOf(t);
      this.count += billed;
      return { text, billed };
    });
  }
}

const loc = (rows: string[]) => ['key\ttext\ttooltip', '#Loc;1;text/db/d.loc\t\t', ...rows].join('\n') + '\n';
const WORK = 'key\ttarget\tstatus\torigin\tsourceHash\tnote\tprevSource\tflags';

function project(deepl = '') {
  const src: [string, string, string?][] = [
    ['a1', 'Iron men march', 'Iron men march (ru)'],
    ['a2', 'Iron men march', 'Iron men march (ru)'], // same text: one request
    ['b1', '[[col:red]]Gold[[/col]] for %n troops||Pay them well', ''], // no reference text: falls back to the source
    ['c1', 'PLACEHOLDER'], // skipped
    ['d1', 'Already done', 'Already done (ru)'], // translated: out of scope
    ['e1', 'From the memory', 'From the memory (ru)'], // an exact TM match: left for autoprepare
    ['f1', 'Done before', 'Done before (ru)'],
  ];
  return new MemFs({
    'project.yaml': `game: t\nlanguages: { source: en, reference: [{ id: ru, lang: ru }], target: uk }\nfolders: [{ path: text, adapter: tw-loc-tsv }]\n${deepl}`,
    'sources/en/text/db/d.loc.tsv': loc(src.map(([k, s]) => `${k}\t${s}\t`)),
    'refs/ru/text/db/d.loc.tsv': loc(src.filter(([, , r]) => r).map(([k, , r]) => `${k}\t${r}\t`)),
    'work/uk/text/db/d.work.tsv': [
      WORK,
      `d1\tGotovo\treviewed\tmanual\t${sourceHash('Already done')}\t\t\t`,
      `f1\tFrom the memory, translated\treviewed\tmanual\t${sourceHash('Done before')}\t\t\t`,
      '',
    ].join('\n'),
  });
}

/** A TM where "From the memory" has an exact match. */
async function tmWith(fs: MemFs) {
  const p = await loadProject(fs);
  p.files[0]!.units.find((u) => u.key === 'f1')!.source = 'From the memory';
  return buildTm(p);
}

const NOW = new Date('2026-12-14T10:00:00Z');

describe('segments and billing (§7 step 5)', () => {
  it('masks markup, splits on ||, trims the ends and bills without tags', () => {
    const parts = segmentsOf('  [[col:red]]Gold[[/col]] for %n troops||Pay them well \\n');
    // Tags and whitespace at the ends are not sent: [[col:red]] and the trailing \n come back in place.
    expect(parts.map((s) => s.send)).toEqual(['Gold<x id="2"/> for <x id="3"/> troops', 'Pay them well']);
    expect(deeplBillable('  [[col:red]]Gold[[/col]] for %n troops||Pay them well \\n')).toBe('Gold for  troops'.length + 'Pay them well'.length);
    expect(segmentsOf('%n||12 (3%)')[0]!.send).toBe(''); // no letters: nothing to send
  });

  it('puts back a space DeepL dropped next to a tag', () => {
    expect(repairTagSpaces('<x id="3"/> for men', '<x id="3"/>dlia liudei')).toBe('<x id="3"/> dlia liudei');
    expect(repairTagSpaces('Gold<x id="1"/>', 'Zoloto<x id="1"/>')).toBe('Zoloto<x id="1"/>');
  });
});

describe('dry run (§7 step 3)', () => {
  it('plans untranslated, not skipped rows, one request per text, from the reference with fallback to the source', async () => {
    const fs = project();
    const p = await loadProject(fs);
    const plan = await planDeepl(fs, p, new FakeDeepl(), { input: 'ru', fallbackToSource: true }, { tm: await tmWith(fs), now: NOW });
    expect(plan.rows.map((r) => [r.unit.key, r.source])).toEqual([
      ['a1', 'ru'],
      ['a2', 'ru'],
      ['b1', 'en'],
    ]);
    expect(plan.report).toMatchObject({
      rows: 3,
      texts: 3, // "Iron men march (ru)" once, and the two parts of b1
      cachedTexts: 0,
      billable: 'Iron men march (ru)'.length + 'Gold for  troops'.length + 'Pay them well'.length,
      byLanguage: { ru: 2, en: 1 },
      noInput: 0,
      tmExact: 1,
      spent: { day: 0, project: 0 },
      caps: { run: 20_000, day: 50_000, project: 450_000 },
      limitedBy: undefined,
    });
    const strict = await planDeepl(fs, p, new FakeDeepl(), { input: 'ru', fallbackToSource: false }, { tm: await tmWith(fs) });
    expect(strict.report).toMatchObject({ rows: 2, noInput: 1 });
  });

  it('plans only the chosen rows when rows are given, including rows the TM could fill (M8 item 7)', async () => {
    const fs = project();
    const p = await loadProject(fs);
    const file = p.files[0]!.path;
    // b1 needs a request; e1 has an exact TM match but was chosen; c1 is a placeholder and stays out.
    const keys = ['b1', 'e1', 'c1'].map((k) => `${file}\u0000${k}`);
    const plan = await planDeepl(fs, p, new FakeDeepl(), { input: 'source', fallbackToSource: false, rows: keys }, { tm: await tmWith(fs) });
    expect(plan.rows.map((r) => r.unit.key)).toEqual(['b1', 'e1']);
    expect(plan.report.tmExact).toBe(0);
  });

  it('disables a run whose language pair DeepL does not support', async () => {
    const fs = project();
    const p = await loadProject(fs);
    const fake = new FakeDeepl();
    fake.languageList = { source: ['en'], target: ['uk'] };
    const plan = await planDeepl(fs, p, fake, { input: 'ru', fallbackToSource: true });
    expect(plan.report.unsupported).toEqual(['ru']);
    await expect(runDeepl(fs, p, plan, fake)).rejects.toMatchObject({ code: 'deepl.unsupported', params: { languages: 'ru' } });
    expect(fake.calls).toEqual([]);
    const ok = await planDeepl(fs, p, fake, { input: 'source', fallbackToSource: true });
    expect(ok.report.unsupported).toEqual([]);
  });

  it('reports what limits the run: the smallest of the caps and the account', async () => {
    const fs = project('deepl: { caps: { run: 10 } }\n');
    const fake = new FakeDeepl();
    const plan = await planDeepl(fs, await loadProject(fs), fake, { input: 'source', fallbackToSource: true });
    expect(plan.report).toMatchObject({ allowance: 10, limitedBy: 'cap-run' });
    fake.count = fake.limit - 5;
    const low = await planDeepl(fs, await loadProject(fs), fake, { input: 'source', fallbackToSource: true });
    expect(low.report).toMatchObject({ allowance: 5, limitedBy: 'account' });
  });
});

describe('run, cache, drafts and ledger (§7 steps 5 to 8)', () => {
  it('writes drafts to mt.deepl only, keeps markup and ||, and logs estimated and billed characters', async () => {
    const fs = project();
    const p = await loadProject(fs);
    const fake = new FakeDeepl();
    fake.dropSpaceAfterTags = true;
    const plan = await planDeepl(fs, p, fake, { input: 'ru', fallbackToSource: true }, { tm: await tmWith(fs) });
    const r = await runDeepl(fs, p, plan, fake, { now: () => NOW });
    expect(r).toMatchObject({ rows: 3, sent: 3, cached: 0, estimated: plan.report.billable, billed: plan.report.billable, left: 0 });
    const u = (k: string) => p.files[0]!.units.find((x) => x.key === k)!;
    expect(u('a1').mt.deepl).toBe('IRON MEN MARCH (RU)');
    expect(u('a1').target).toBe('');
    expect(u('a1').status).toBe('untranslated');
    expect(u('b1').mt.deepl).toBe('[[col:red]]GOLD[[/col]] FOR %n TROOPS||PAY THEM WELL');
    expect(fake.calls.map((c) => [c.source, c.target, c.texts.length])).toEqual([
      ['ru', 'uk', 1],
      ['en', 'uk', 2],
    ]);
    expect(await readLedger(fs)).toEqual([
      { run: r.run, at: NOW.toISOString(), kind: 'run', pairs: ['ru>uk', 'en>uk'], rows: 3, sent: 3, cached: 0, estimated: r.estimated, billed: r.billed },
    ]);
  });

  it('never pays twice: a repeated run is served from the cache and bills 0', async () => {
    const fs = project();
    const fake = new FakeDeepl();
    const first = await loadProject(fs);
    await runDeepl(fs, first, await planDeepl(fs, first, fake, { input: 'ru', fallbackToSource: true }), fake);
    const calls = fake.calls.length;
    const again = await loadProject(fs);
    const plan = await planDeepl(fs, again, fake, { input: 'ru', fallbackToSource: true });
    expect(plan.report).toMatchObject({ texts: 0, cachedTexts: 4, billable: 0 });
    const r = await runDeepl(fs, again, plan, fake);
    expect(r).toMatchObject({ sent: 0, billed: 0, rows: 4 });
    expect(fake.calls.length).toBe(calls);
  });

  it('rebuilds the drafts from the cache after a reload', async () => {
    const fs = project();
    const fake = new FakeDeepl();
    const p = await loadProject(fs);
    await runDeepl(fs, p, await planDeepl(fs, p, fake, { input: 'ru', fallbackToSource: true }), fake);
    const reloaded = await loadProject(fs);
    expect(attachDrafts(reloaded, await loadDeeplCache(fs))).toBe(4);
    expect(reloaded.files[0]!.units.filter((u) => u.mt.deepl).map((u) => u.key)).toEqual(['a1', 'a2', 'b1', 'e1']);
  });

  it('stops at a cap before the batch that would cross it, and resumes the rest at no extra cost', async () => {
    const fs = project();
    const p = await loadProject(fs);
    const fake = new FakeDeepl();
    const many = Array.from({ length: 120 }, (_, i) => `Line number ${i} of the long list`);
    p.files[0]!.units.push(...many.map((source, i) => ({ ...p.files[0]!.units[0]!, key: `m${i}`, source, refs: {} })));
    p.config.deeplSettings.caps.run = 2_000;
    const plan = await planDeepl(fs, p, fake, { input: 'source', fallbackToSource: true });
    expect(plan.report.limitedBy).toBe('cap-run');
    const r = await runDeepl(fs, p, plan, fake);
    expect(r.stopped).toBe('cap-run');
    expect(r.billed).toBeLessThanOrEqual(2_000);
    expect(r.sent).toBe(50); // one batch fits, the second would cross the cap
    // The estimate said how many rows would get their draft.
    expect(plan.report.newRows).toBe(plan.report.rows);
    expect(plan.report.fits).toBe(r.rows);
    expect(r.left).toBe(plan.report.texts - 50);
    expect((await readLedger(fs)).at(-1)).toMatchObject({ pairs: ['en>uk'], sent: 50, stopped: 'cap-run' });
    p.config.deeplSettings.caps.run = 20_000;
    const rest = await planDeepl(fs, p, fake, { input: 'source', fallbackToSource: true });
    expect(rest.report.texts).toBe(r.left);
    expect(rest.report.cachedTexts).toBe(50);
    expect(rest.report.newRows).toBe(plan.report.rows - r.rows);
    expect(rest.report.fits).toBe(rest.report.rows);
    // Rows with a draft are not billed again from another language, unless asked for.
    const other = await planDeepl(fs, p, fake, { input: 'ru', fallbackToSource: true, skipDrafted: true });
    expect(other.report.drafted).toBe(r.rows);
    expect(other.rows.some((x) => x.unit.mt.deepl)).toBe(false);
    const r2 = await runDeepl(fs, p, rest, fake);
    expect(r2).toMatchObject({ sent: r.left, left: 0 });
    expect(r2.stopped).toBeUndefined();
  });

  it('counts the day cap and the project cap from the ledger', async () => {
    const fs = project('deepl: { caps: { day: 90 } }\n');
    const fake = new FakeDeepl();
    const p = await loadProject(fs);
    const first = await runDeepl(fs, p, await planDeepl(fs, p, fake, { input: 'ru', fallbackToSource: false }), fake, { now: () => NOW });
    expect(first.billed).toBe(39); // "Iron men march (ru)" and "From the memory (ru)"
    p.config.languages.reference = [];
    const plan = await planDeepl(fs, p, fake, { input: 'source', fallbackToSource: true }, { now: NOW });
    expect(plan.report.spent).toEqual({ day: 39, project: 39 });
    const second = await runDeepl(fs, p, plan, fake, { now: () => NOW });
    expect(second).toMatchObject({ stopped: 'cap-day', sent: 0, billed: 0 });
    const tomorrow = await runDeepl(fs, p, await planDeepl(fs, p, fake, { input: 'source', fallbackToSource: true }, { now: new Date('2026-12-15T10:00:00Z') }), fake, { now: () => new Date('2026-12-15T10:00:00Z') });
    expect(tomorrow.stopped).toBeUndefined();
  });

  it('stops on a quota error (456) and keeps what it translated; retries 429 with backoff', async () => {
    const fs = project();
    const p = await loadProject(fs);
    const fake = new FakeDeepl();
    const waits: number[] = [];
    fake.failures = [429, 429];
    const plan = await planDeepl(fs, p, fake, { input: 'ru', fallbackToSource: true });
    const ok = await runDeepl(fs, p, plan, fake, { sleep: async (ms) => void waits.push(ms) });
    expect(waits).toEqual([1000, 2000]);
    expect(ok.stopped).toBeUndefined();

    const fs2 = project();
    const p2 = await loadProject(fs2);
    const fake2 = new FakeDeepl();
    const plan2 = await planDeepl(fs2, p2, fake2, { input: 'ru', fallbackToSource: true });
    fake2.failures = [];
    const realTranslate = fake2.translate.bind(fake2);
    let n = 0;
    fake2.translate = async (req) => (n++ === 0 ? realTranslate(req) : Promise.reject(new DeeplHttpError(456, 'Quota exceeded')));
    const stopped = await runDeepl(fs2, p2, plan2, fake2);
    // The ru batch (2 texts) went through; the en batch hit the quota.
    expect(stopped).toMatchObject({ stopped: 'quota', sent: 2, left: 2 });
    expect((await loadDeeplCache(fs2)).size).toBe(2);
  });

  it('uses the one DeepL glossary for the language pair, read-only, and versions the cache by its entries', async () => {
    const fs = project();
    const p = await loadProject(fs);
    const fake = new FakeDeepl();
    fake.glossaryList = [{ id: 'g1', name: 'Default glossary', dictionaries: [{ source: 'ru', target: 'uk', entries: 6 }] }];
    const plan = await planDeepl(fs, p, fake, { input: 'ru', fallbackToSource: true });
    expect(plan.glossaries.ru?.name).toBe('Default glossary');
    expect(plan.glossaries.en).toBeUndefined();
    await runDeepl(fs, p, plan, fake);
    expect(fake.calls.map((c) => [c.source, c.glossaryId])).toEqual([
      ['ru', 'g1'],
      ['en', undefined],
    ]);
    fake.entries = 'Iron\tZalizo';
    const changed = await planDeepl(fs, p, fake, { input: 'ru', fallbackToSource: true });
    expect(changed.report).toMatchObject({ texts: 2, cachedTexts: 2 }); // the ru texts are new, the en ones are cached
  });

  it('accepts a draft into the target with status mt and origin deepl', async () => {
    const fs = project();
    const p = await loadProject(fs);
    const fake = new FakeDeepl();
    await runDeepl(fs, p, await planDeepl(fs, p, fake, { input: 'ru', fallbackToSource: true }), fake);
    const a1 = p.files[0]!.units.find((u) => u.key === 'a1')!;
    expect(acceptDraft(a1)).toMatchObject({ target: 'IRON MEN MARCH (RU)', status: 'mt', origin: 'deepl', sourceHash: sourceHash('Iron men march') });
    const c1 = p.files[0]!.units.find((u) => u.key === 'c1')!;
    expect(acceptDraft(c1)).toBe(c1);
  });
});

describe('deepl: in project.yaml (§4)', () => {
  const base = 'game: t\nlanguages: { source: en, reference: [{ id: ru, lang: ru }], target: uk }\nfolders: [{ path: text, adapter: tw-loc-tsv }]\n';
  it('reads caps, input, fallback and glossary, with defaults', () => {
    expect(parseProjectYaml(base).deeplSettings).toEqual({ caps: { run: 20_000, day: 50_000, project: 450_000 }, input: 'source', fallbackToSource: true, glossary: 'auto' });
    expect(parseProjectYaml(`${base}deepl: { caps: { run: 5000 }, input: ru, fallback_to_source: false, glossary: none }\n`).deeplSettings).toEqual({
      caps: { run: 5000, day: 50_000, project: 450_000 },
      input: 'ru',
      fallbackToSource: false,
      glossary: 'none',
    });
  });

  it('reports bad values as codes', () => {
    try {
      parseProjectYaml(`${base}deepl: { caps: { run: -1, week: 3 }, input: de, colour: red }\n`);
      expect.unreachable();
    } catch (e) {
      expect((e as { issues: { code: string }[] }).issues.map((i) => i.code)).toEqual(['config.notCount', 'config.unknownField', 'config.unknownReference', 'config.unknownField']);
      expect(messageOf(e).code).toBe('config.invalid');
    }
  });
});

describe('DeepL HTTP protocol', () => {
  it('maps usage, glossaries and translate, and turns an HTTP error into a code', async () => {
    const seen: [string, string, string | undefined][] = [];
    const replies: Record<string, { status: number; body: string }> = {
      '/v2/usage': { status: 200, body: '{"character_count":12,"character_limit":500000}' },
      '/v3/glossaries': { status: 200, body: '{"glossaries":[{"glossary_id":"g1","name":"Default glossary","dictionaries":[{"source_lang":"ru","target_lang":"uk","entry_count":6}]}]}' },
      '/v2/translate': { status: 200, body: '{"translations":[{"text":"Залізо","billed_characters":4}]}' },
      '/v2/languages?type=source': { status: 200, body: '[{"language":"EN"},{"language":"RU"}]' },
      '/v2/languages?type=target': { status: 200, body: '[{"language":"EN-GB"},{"language":"UK"}]' },
    };
    const t = deeplHttpTransport(async (method, path, body) => {
      seen.push([method, path, body]);
      return replies[path] ?? { status: 456, body: 'Quota exceeded' };
    });
    expect(await t.usage()).toEqual({ count: 12, limit: 500_000 });
    expect(await t.languages()).toEqual({ source: ['en', 'ru'], target: ['en-gb', 'en', 'uk'] });
    expect(await t.glossaries()).toEqual([{ id: 'g1', name: 'Default glossary', dictionaries: [{ source: 'ru', target: 'uk', entries: 6 }] }]);
    expect(await t.translate({ texts: ['Iron'], source: 'en', target: 'uk', glossaryId: 'g1' })).toEqual([{ text: 'Залізо', billed: 4 }]);
    expect(JSON.parse(seen.find((x) => x[1] === '/v2/translate')![2]!)).toEqual({ text: ['Iron'], source_lang: 'EN', target_lang: 'UK', tag_handling: 'xml', show_billed_characters: true, glossary_id: 'g1' });
    await expect(t.glossaryEntries('g1', 'ru', 'uk')).rejects.toMatchObject({ status: 456, code: 'deepl.http' });
  });

  it('allows only the DeepL paths M5 needs, and picks the host from the key', () => {
    for (const ok of ['/v2/usage', '/v2/translate', '/v2/languages?type=target', '/v3/glossaries', '/v3/glossaries/abc-123/entries?source_lang=ru&target_lang=uk']) expect(DEEPL_PATHS.test(ok), ok).toBe(true);
    for (const bad of ['/v2/glossaries', '/v3/glossaries/abc', '/v2/translate?x=1', 'https://example.com/v2/usage', '/v3/glossaries/a/entries?source_lang=ru&target_lang=uk&x=1']) {
      expect(DEEPL_PATHS.test(bad), bad).toBe(false);
    }
    expect(deeplHost('abc:fx')).toBe('https://api-free.deepl.com');
    expect(deeplHost('abc')).toBe('https://api.deepl.com');
  });
});

describe('one text (the editor)', () => {
  it('translates any text, also of a translated row, through the same cache and ledger', async () => {
    const fs = project();
    const p = await loadProject(fs);
    const deepl = new FakeDeepl();
    const plan = await planText(fs, p, deepl, 'Already %n done||Now', 'en');
    expect(plan.report).toMatchObject({ rows: 1, texts: 2, billable: 'Already  done'.length + 3 });
    expect((await runText(fs, p, plan, deepl)).text).toBe('ALREADY %n DONE||NOW');
    expect(await readLedger(fs)).toHaveLength(1);
    // The project's own rows get no drafts from it.
    expect(p.files[0]!.units.every((u) => !u.mt.deepl)).toBe(true);
    const again = await planText(fs, p, deepl, 'Already %n done||Now', 'en');
    expect(again.report).toMatchObject({ billable: 0, cachedTexts: 2 });
    expect((await runText(fs, p, again, deepl)).text).toBe('ALREADY %n DONE||NOW');
    expect(deepl.calls).toHaveLength(1);
  });

  it('lets DeepL detect an unknown language, and obeys the caps', async () => {
    const fs = project('deepl: { caps: { run: 5, day: 50, project: 50 } }\n');
    const p = await loadProject(fs);
    const deepl = new FakeDeepl();
    const small = await planText(fs, p, deepl, 'Iron', AUTO_LANG);
    expect(small.report.unsupported).toEqual([]);
    expect((await runText(fs, p, small, deepl)).text).toBe('IRON');
    expect(deepl.calls[0]!.source).toBe('auto');
    const big = await runText(fs, p, await planText(fs, p, deepl, 'Far too long', AUTO_LANG), deepl);
    expect([big.text, big.result.stopped]).toEqual([undefined, 'cap-run']);
    let body = '';
    const http = deeplHttpTransport(async (_m, _p, b) => ((body = b ?? ''), { status: 200, body: '{"translations":[{"text":"x"}]}' }));
    await http.translate({ texts: ['Iron'], source: AUTO_LANG, target: 'uk' });
    expect(JSON.parse(body)).not.toHaveProperty('source_lang');
  });

  it('plans nothing for a text without words', async () => {
    const fs = project();
    expect((await planText(fs, await loadProject(fs), new FakeDeepl(), '%n 12', 'en')).rows).toEqual([]);
  });
});
