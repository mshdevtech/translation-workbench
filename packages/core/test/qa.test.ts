// M4: glossary, style.yaml and the generic QA engine (SPEC §6 step 8, §9). English examples only;
// the Ukrainian pack has its own test (qa-uk.test.ts).
import { describe, expect, it } from 'vitest';
import {
  acceptedIssues,
  acceptFlag,
  acceptIssues,
  checkProject,
  checkUnit,
  compileTerms,
  CoreError,
  exportProject,
  Glossary,
  loadProject,
  maskMarkup,
  messageOf,
  parseGlossary,
  parseStyleYaml,
  projectQaContext,
  qaContext,
  qaKey,
  readWorkFile,
  renderingCandidates,
  stemOf,
  StyleError,
  editTarget,
  type QaIssue,
  unacceptIssues,
  type Unit,
  writeWorkFile,
} from '../src/index.ts';
import { PLANTED, PLANTED_GLOSSARY, plantedFiles } from './fixtures/qa-planted.ts';
import { MemFs } from './fs-helpers.ts';

const unit = (source: string, target: string, status: Unit['status'] = 'edited'): Unit => ({
  key: 'k', file: 'f', source, target, status, refs: {}, bases: {}, mt: {}, origin: 'manual', sourceHash: '', prevSource: '', flags: [], note: '', extra: {},
});

describe('terms (whole words, stems)', () => {
  it('stems a word by dropping up to 2 characters, keeping at least 3', () => {
    expect(stemOf('Province')).toBe('Provin');
    expect(stemOf('chief')).toBe('chi');
    expect(stemOf('tax')).toBe('tax');
  });

  it('finds exact terms as whole words, ignoring case, longest first, never inside markup', () => {
    const m = compileTerms([{ text: 'order', stem: false }, { text: 'Public order', stem: false }]);
    expect(m.find('PUBLIC   ORDER and order, but not orders or [[col:order]]')).toEqual([
      { start: 0, end: 14, term: 1 },
      { start: 19, end: 24, term: 0 },
    ]);
  });

  it('finds stem terms with inflected endings', () => {
    const m = compileTerms([{ text: 'Province', stem: true }]);
    expect(m.has('two provinces', 0)).toBe(true);
    expect(m.has('the provincial road', 0)).toBe(true);
    expect(m.has('a province’s border', 0)).toBe(true);
    expect(m.has('improvinces', 0)).toBe(false);
  });
});

describe('glossary.tsv (§4)', () => {
  it('reads the columns by header name, note optional, comments and blank lines skipped', () => {
    expect(parseGlossary('# terms\ntarget\tsource\n\nWarlord\tChief\n')).toEqual([{ source: 'Chief', target: 'Warlord', note: '', line: 4 }]);
    expect(parseGlossary(PLANTED_GLOSSARY).map((e) => [e.source, e.target, e.note])).toEqual([
      ['Chief', 'Warlord', 'title'],
      ['Public order', 'Civic peace', 'stat'],
    ]);
  });

  it('refuses a missing header column, empty terms and duplicate sources, with the line', () => {
    const code = (t: string) => {
      try {
        parseGlossary(t);
      } catch (e) {
        return messageOf(e);
      }
      return undefined;
    };
    expect(code('term\ttranslation\n')).toEqual({ code: 'glossary.header', params: { found: 'term translation', line: 1 } });
    expect(code('source\ttarget\nChief\t\n')).toEqual({ code: 'glossary.emptyTerm', params: { line: 2 } });
    expect(code('source\ttarget\nChief\tA\nchief\tB\n')).toEqual({ code: 'glossary.duplicate', params: { term: 'chief', first: 2, line: 3 } });
  });

  it('flags a source term whose target is missing (§6 step 8), allowing inflected target forms', () => {
    const g = new Glossary(parseGlossary(PLANTED_GLOSSARY));
    expect(g.missing('The chief rides', 'The warlords ride')).toEqual([]);
    expect(g.missing('The chief rides', 'The leader rides').map((e) => e.source)).toEqual(['Chief']);
    expect(g.missing('Mischief', 'Trouble')).toEqual([]);
    expect(g.sourceHits('Chief of public ORDER').map((h) => h.entry.source)).toEqual(['Chief', 'Public order']);
    expect(g.targetHits('Civic peace for the warlord').map((h) => h.entry.source)).toEqual(['Public order', 'Chief']);
    // A 3-letter target word takes endings too ("men" in "menfolk"); 1 and 2 letters match exactly.
    const troop = new Glossary(parseGlossary('source\ttarget\nTroop\tArmed men\n'));
    expect(troop.missing('One troop', 'the armed menfolk')).toEqual([]);
  });

  it('suggests the current rendering of a term for a glossary-driven replace', () => {
    const g = new Glossary(parseGlossary(PLANTED_GLOSSARY));
    const files = [
      {
        units: [
          { source: 'The chief rides', target: 'The leader rides' },
          { source: 'Our chief speaks', target: 'Our leader speaks' },
          { source: 'A chief falls', target: 'A leader falls' },
          { source: 'Chief', target: 'Chief' }, // a copy of the source: not a rendering
          { source: 'The horse runs', target: 'The steed runs' },
          { source: 'Our town', target: 'Our village' },
        ],
      },
    ];
    expect(renderingCandidates({ files }, g, g.entries[0]!, 2)).toEqual([
      { word: 'leader', rows: 3 },
      { word: 'falls', rows: 1 },
    ]);
  });
});

describe('style.yaml (§4)', () => {
  const known = { rules: ['length', 'dash'], packs: ['xx'] };
  it('reads typography, rules and forbidden words', () => {
    expect(parseStyleYaml('quotes: "“”‘’"\ndash: —\nellipsis: "..."\napostrophe: ’\nlength_ratio: 1.4\nrules: { dash: off, length: error }\nforbidden:\n  - utilize\n  - { word: in order to, use: to, exact: true }\npack: none\n', known)).toEqual({
      pack: 'none',
      quotes: '“”‘’',
      dash: '—',
      ellipsis: '...',
      apostrophe: '’',
      lengthRatio: 1.4,
      rules: { dash: 'off', length: 'error' },
      forbidden: [{ word: 'utilize', use: '' }, { word: 'in order to', use: 'to', exact: true }],
    });
    expect(parseStyleYaml('', known)).toEqual({ rules: {}, forbidden: [] });
    expect(parseStyleYaml('forbidden: [{ word: utilize, use: use, allow: [utility] }]', known).forbidden).toEqual([{ word: 'utilize', use: 'use', allow: ['utility'] }]);
  });

  it('skips forms listed in allow, and still flags the others', () => {
    const style = parseStyleYaml('forbidden: [{ word: utilize, use: use, allow: [Utilization] }]', { rules: [], packs: [] });
    const ctx = qaContext({ targetLang: 'en', style });
    const words = (t: string) => checkUnit(unit('Text here', t), ctx).filter((i) => i.rule === 'forbidden').map((i) => i.params.word);
    expect(words('Good utilization')).toEqual([]);
    expect(words('Good utilization, then we utilized it')).toEqual(['utilized']);
  });

  it('reports every problem as a code', () => {
    try {
      parseStyleYaml('colour: red\nquotes: "«"\nellipsis: ".."\nrules: { spelling: off, dash: maybe }\nforbidden: [ { use: x }, { word: y, allow: z } ]\npack: zz\nlength_ratio: 0.5\n', known);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(StyleError);
      expect((e as StyleError).issues.map((i) => i.code)).toEqual([
        'style.unknownField', 'style.unknownPack', 'style.chars', 'style.chars', 'style.number', 'style.unknownRule', 'style.oneOf', 'style.forbiddenWord', 'style.notList',
      ]);
    }
  });
});

describe('generic QA rules (§9)', () => {
  it('detects every planted error, and nothing else (M4 acceptance)', async () => {
    const p = await loadProject(new MemFs(plantedFiles()));
    expect(p.report.warnings).toEqual([]);
    const { issues, summary } = checkProject(p, projectQaContext(p));
    for (const row of PLANTED) {
      expect((issues.get(qaKey('text/db/qa.loc.tsv', row.key)) ?? []).map((i) => i.rule), row.key).toEqual(row.expect);
    }
    const errors = PLANTED.filter((r) => r.expect.some((x) => ['tag-broken', 'placeholder-count', 'placeholder-order'].includes(x))).length;
    expect(summary.errorRows).toBe(errors);
    expect(summary.warningRows).toBe(PLANTED.filter((r) => r.expect.length > 0).length - errors);
  });

  it('gives each issue a message code and parameters', () => {
    const ctx = qaContext({ targetLang: 'en', style: parseStyleYaml('forbidden: [{ word: utilize, use: use }]', { rules: [], packs: [] }), glossary: parseGlossary(PLANTED_GLOSSARY) });
    expect(checkUnit(unit('Gain %n gold, chief', 'Earn %+n gold, leader; we utilize it'), ctx)).toEqual([
      { rule: 'markup-count', severity: 'warning', params: { missing: '%n', extra: '%+n' } },
      { rule: 'forbidden', severity: 'warning', params: { word: 'utilize', use: 'use' } },
      { rule: 'glossary', severity: 'warning', params: { term: 'Chief', target: 'Warlord' } },
    ]);
  });

  it('never checks untranslated rows', () => {
    const ctx = qaContext({ targetLang: 'en' });
    expect(checkUnit(unit('Gain %n gold', '', 'untranslated'), ctx)).toEqual([]);
  });

  it('lets style.yaml change a severity or switch a rule off', () => {
    const style = parseStyleYaml('rules: { placeholder-count: warning, same-as-source: off }', { rules: ['placeholder-count', 'same-as-source'], packs: [] });
    const ctx = qaContext({ targetLang: 'en', style });
    expect(checkUnit(unit('Gain %n gold', 'Gain gold'), ctx).map((i) => [i.rule, i.severity])).toEqual([['placeholder-count', 'warning']]);
    expect(checkUnit(unit('Ravenna harbour', 'Ravenna harbour'), ctx)).toEqual([]);
  });

  it('keeps typography checks off when neither a pack nor style.yaml sets them', () => {
    const ctx = qaContext({ targetLang: 'en' });
    expect(checkUnit(unit('Wait', 'He said "wait"... - now'), ctx)).toEqual([]);
  });
});

describe('export and QA (§9: an error blocks export)', () => {
  it('blocks export when a row has a QA error, before anything is written', async () => {
    const fs = new MemFs(plantedFiles());
    const p = await loadProject(fs);
    await expect(exportProject(fs, p)).rejects.toThrow(CoreError);
    try {
      await exportProject(fs, p);
    } catch (e) {
      expect(messageOf(e)).toEqual({ code: 'export.qaErrors', params: { count: 3, errors: 3 } });
    }
    expect(fs.writes.filter((w) => w.startsWith('export/'))).toEqual([]);
  });

  it('exports when only warnings are left', async () => {
    const rows = PLANTED.filter((r) => !r.expect.some((x) => ['tag-broken', 'placeholder-count', 'placeholder-order'].includes(x)));
    const fs = new MemFs(plantedFiles({ rows }));
    const p = await loadProject(fs);
    expect(checkProject(p, projectQaContext(p)).summary.warnings).toBeGreaterThan(0);
    await expect(exportProject(fs, p)).resolves.toMatchObject({ files: 1 });
  });

  it('opens a project whose glossary or style is broken, with a load warning and the file name', async () => {
    const files = plantedFiles({ style: 'quotes: "«"\n' });
    files['glossary.tsv'] = 'term\ttranslation\n';
    const p = await loadProject(new MemFs(files));
    expect(p.glossary).toEqual([]);
    expect(p.report.warnings).toEqual([
      { code: 'glossary.header', params: { found: 'term translation', line: 1, file: 'glossary.tsv' } },
      { code: 'style.chars', params: { field: 'quotes', count: '2, 4', file: 'style.yaml' } },
    ]);
  });
});

describe('markup that is not a code', () => {
  const ctx = qaContext({ targetLang: 'xx' });
  const rules = (s: string, t: string) => checkUnit(unit(s, t), ctx).map((i) => [i.rule, i.severity]);

  it('reads "%-" before a word as an escaped hyphen, and %-d alone as a code', () => {
    expect(rules('Left%-click to remove||Right%-click for more', 'LMB: remove it||RMB: more of it')).toEqual([]);
    expect(rules('About 25%-of the people', 'About a quarter of people')).toEqual([]);
    expect(rules('Gain %-d gold', 'Gain gold')).toEqual([['placeholder-count', 'error']]);
    expect(rules('Gain %+n gold', 'Gain %n gold')).toEqual([['markup-count', 'warning']]);
  });

  it('warns about a different number of line breaks, and still reports lost codes as errors', () => {
    expect(checkUnit(unit('A\\nB\\nC', 'X\\nY Z'), ctx)).toEqual([{ rule: 'line-breaks', severity: 'warning', params: { expected: 2, found: 1 } }]);
    expect(rules('A %n\\nB', 'X Y')).toEqual([['placeholder-count', 'error'], ['line-breaks', 'warning']]);
  });

  it('reads the word in <Empty> as text, and warns when it is left as it is', () => {
    expect(rules('Press <TAB> now', 'Hit <Tabulator> now')).toEqual([]);
    expect(rules('<Empty>', '<Empty>')).toEqual([['same-as-source', 'warning']]);
    expect(rules('<Empty>', 'Nothing')).toEqual([['markup-count', 'warning']]);
    expect(maskMarkup('<Empty> <b>x</b>').tags).toEqual(['<', '>', '<b>', '</b>']);
  });
});

describe('what blocks export: only damaged text', () => {
  const ctx = qaContext({ targetLang: 'xx' });
  const check = (s: string, t: string) => checkUnit(unit(s, t), ctx).map((i) => [i.rule, i.severity]);
  const RED = '[[col:red]]Iron[[/col]] walls';

  it('a tag that is open, closed twice, closed too early or cut', () => {
    for (const t of ['[[col:red]]Steel walls', 'Steel[[/col]] walls', '[[col:red]]Steel[[/col]] walls[[/col]]', '[[/col]]Steel[[col:red]] walls', '[[col:red]Steel[[/col]] walls', '[[col:red]]Steel[[/col] walls', '[[col:red]]Steel[[/cl]] walls'])
      expect(check(RED, t).filter(([, s]) => s === 'error').map(([r]) => r), t).toEqual(['tag-broken']);
  });
  it('not another colour, a pair left out or a pair added', () => {
    for (const t of ['[[col:green]]Steel[[/col]] walls', 'Steel walls here', '[[col:red]]Steel[[/col]] [[col:red]]walls[[/col]]']) expect(check(RED, t), t).toEqual([['markup-count', 'warning']]);
  });
  it('not what is broken the same way in the original', () => {
    expect(check('[[col:red]]Iron walls', '[[col:red]]Steel walls')).toEqual([]);
    expect(check('Iron[[/col]] walls', 'Steel[[/col]] walls')).toEqual([]);
  });
  it('values and || missing, extra or swapped', () => {
    expect(check('Gain %n gold', 'Gain gold now')).toEqual([['placeholder-count', 'error']]);
    expect(check('%n of %d men', '%d of %n troops')).toEqual([['placeholder-order', 'error']]);
    expect(check('Title||Text', 'Title and||more||text')).toEqual([['placeholder-count', 'error']]);
  });
  it('not an empty translation', () => {
    expect(check('[[col:red]]Iron[[/col]] %n', '')).toEqual([['empty-target', 'warning']]);
  });
});

describe('accepted findings', () => {
  const ctx = qaContext({ targetLang: 'xx' });
  const bad = () => unit('Gain %n gold', 'Gain gold');
  const accept = (u: Unit, issues: QaIssue[] = checkUnit(u, ctx)) => acceptIssues(u, issues, ctx);

  it('stop counting, and count again when taken back', () => {
    const ok = accept(bad());
    expect(checkUnit(ok, ctx)).toEqual([]);
    expect(acceptedIssues(ok, ctx).map((i) => i.rule)).toEqual(['placeholder-count']);
    expect(checkUnit(unacceptIssues(ok), ctx)).toHaveLength(1);
    expect(unacceptIssues(ok, acceptedIssues(ok, ctx)).flags).toEqual([]);
  });

  it('cover only what was accepted: another finding or a changed original asks again', () => {
    const ok = accept(bad());
    expect(checkUnit(editTarget(ok, 'Receive gold'), ctx)).toEqual([]);
    expect(checkUnit(editTarget(ok, 'Gain %+n gold'), ctx).map((i) => i.rule)).toEqual(['markup-count']);
    expect(checkUnit(editTarget(ok, 'Gain gold '), ctx).map((i) => i.rule)).toEqual(['space-trailing']);
    expect(checkUnit({ ...ok, source: 'Gain %n silver' }, ctx)).toHaveLength(1);
  });

  it('made with the older markup rule still hold, and can be taken back', () => {
    const old = (u: Unit, missing: string, extra: string) => ({ ...u, flags: [acceptFlag(u, { rule: 'markup-count', params: { missing, extra } })] });
    const lost = old(bad(), '%n', '—');
    const open = old(unit('[[a]]Iron[[/a]] %n', '[[a]]Steel'), '[[/a]] %n', '—');
    for (const u of [lost, open]) {
      expect(checkUnit(u, ctx)).toEqual([]);
      expect(unacceptIssues(u, acceptedIssues(u, ctx)).flags).toEqual([]);
    }
    expect(checkUnit(editTarget(open, 'Steel[[/a]]'), ctx).length).toBeGreaterThan(0);
  });

  it('never cover an empty translation, and go away with a cleared one', () => {
    expect(accept(unit('Iron', '')).flags).toEqual([]);
    expect(editTarget(accept(bad()), '').flags).toEqual([]);
  });

  it('survive a save of the work file', () => {
    const u = accept(bad());
    const { key, target, status, origin, sourceHash, note, prevSource, flags } = u;
    const back = readWorkFile(writeWorkFile([{ key, target, status, origin, sourceHash, note, prevSource, flags }]));
    expect(back[0]!.flags).toEqual(u.flags);
  });

  it('do not block export', async () => {
    const project = await loadProject(new MemFs(plantedFiles()));
    const c = projectQaContext(project);
    const before = checkProject(project, c).summary;
    for (const f of project.files) for (const u of f.units) Object.assign(u, acceptIssues(u, checkUnit(u, c), c));
    const after = checkProject(project, c).summary;
    expect(before.errors).toBeGreaterThan(1);
    expect([after.warnings, Object.keys(after.byRule)]).toEqual([1, ['empty-target']]);
  });
});
