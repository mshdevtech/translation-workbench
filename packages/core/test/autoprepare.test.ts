import { describe, expect, it } from 'vitest';
import {
  acceptRow,
  applyAutoprepare,
  billableChars,
  buildTm,
  fuzzyKey,
  loadProject,
  maskMarkup,
  normalizeForMatch,
  numbersDiffer,
  planAutoprepare,
  readWorkFile,
  similarity,
  skipReason,
  sourceHash,
  unmaskMarkup,
  useSuggestion,
} from '../src/index.ts';
import { MemFs } from './fs-helpers.ts';

describe('masking (§6 step 3)', () => {
  it('turns markup into numbered tags, \\n into a break tag and || into a separator, and back', () => {
    const t = '[[col:yellow]]Iron[[/col]] %n\\nmen||<p>Lead';
    const m = maskMarkup(t);
    expect(m.masked).toBe('<x id="1"/>Iron<x id="2"/> <x id="3"/><br id="4"/>men<sep id="5"/><x id="6"/>Lead');
    expect(m.tags).toEqual(['[[col:yellow]]', '[[/col]]', '%n', '\\n', '||', '<p>']);
    expect(unmaskMarkup(m.masked, m.tags)).toBe(t);
  });

  it('normalizes for matching: whitespace collapsed, lower case, markup kept as it is', () => {
    expect(normalizeForMatch('  The  [[col:Red]]Iron[[/col]]\tMen ')).toBe('the [[col:Red]]iron[[/col]] men');
    expect(normalizeForMatch('%N chiefs')).not.toBe(normalizeForMatch('%n chiefs'));
  });

  it('makes a fuzzy key where each tag counts as one character', () => {
    expect(fuzzyKey('[[col:yellow]]Iron[[/col]]  Men')).toBe('\u0001iron\u0001 men');
  });

  it('counts billable characters: trimmed text minus masked tag characters (DECISIONS M0)', () => {
    expect(billableChars('  Hello world  ')).toBe(11);
    expect(billableChars('[[col:yellow]]Iron[[/col]] men')).toBe(8);
    expect(billableChars('%n units')).toBe(6);
    expect(billableChars('Café')).toBe(4);
  });
});

describe('skip rules (§6 step 2)', () => {
  const u = (source: string, flags: string[] = []) => ({ source, flags });
  it('skips empty and whitespace-only rows, PLACEHOLDER in any case, rows with no letters, and keep-as-is rows', () => {
    expect(skipReason(u(''))).toBe('empty');
    expect(skipReason(u('  \t '))).toBe('empty');
    expect(skipReason(u('PLACEHOLDER'))).toBe('placeholder');
    expect(skipReason(u(' placeholder '))).toBe('placeholder');
    expect(skipReason(u('[[col:red]]%n[[/col]] 12, (3%) —'))).toBe('no-words');
    expect(skipReason(u('<p>||\\n'))).toBe('no-words');
    expect(skipReason(u('Iron men', ['keep-as-is']))).toBe('keep-as-is');
    expect(skipReason(u('Iron men'))).toBeUndefined();
    expect(skipReason(u('Placeholder text'))).toBeUndefined();
  });
});

describe('similarity and numbers-differ', () => {
  it('scores by normalized edit-distance ratio on the fuzzy key', () => {
    expect(similarity('Iron men', 'Iron men')).toBe(1);
    expect(similarity('Iron men', 'iron  MEN')).toBe(1);
    expect(similarity('Iron men', 'Iron man')).toBeCloseTo(1 - 1 / 8, 5);
  });
  it('flags texts that differ only in digits', () => {
    expect(numbersDiffer('Gain 5 gold per turn', 'Gain 10 gold per turn')).toBe(true);
    expect(numbersDiffer('Gain 5 gold per turn', 'Gain 5 iron per turn')).toBe(false);
    expect(numbersDiffer('Same', 'Same')).toBe(false);
  });
});

// A project: two bases (priority a, then b), one marked tm: true.
const loc = (name: string, rows: string[]) => ['key\ttext\ttooltip', `#Loc;1;text/db/${name}.loc\t\t`, ...rows].join('\n') + '\n';
const WORK = 'key\ttarget\tstatus\torigin\tsourceHash\tnote\tprevSource\tflags';
const w = (key: string, target: string, status: string, origin: string, source: string, flags = '') =>
  `${key}\t${target}\t${status}\t${origin}\t${source ? sourceHash(source) : ''}\t\t\t${flags}`;

function project(tmBase = true) {
  return new MemFs({
    'project.yaml': `game: t
languages: { source: en, target: xx }
folders: [{ path: text, adapter: tw-loc-tsv }]
bases:
  - { name: a, tm: ${tmBase} }
  - { name: b }
`,
    'sources/en/text/db/s.loc.tsv': loc('s', [
      'done1\tThe iron men march at dawn\ttrue', // reviewed: in the TM
      'done2\tGain 5 gold per turn\ttrue', // edited: in the TM
      'inh\tThe old road\ttrue', // inherited from base a: in the TM only when a has tm: true
      'mt1\tA machine draft\ttrue', // mt: never in the TM
      'dup\tthe iron men march at DAWN\ttrue', // TM exact (normalized)
      'fz\tThe iron men march at dawn.\ttrue', // fuzzy ≥ 0.90 (one character more)
      'num\tGain 10 gold per turn\ttrue', // fuzzy, only digits differ
      'sug\tThe iron men camp at dusk\ttrue', // 0.70–0.90: suggestion only
      'none\tCompletely different words\ttrue', // nothing
      'base1\tFrom a base\ttrue', // base a has text: inherited
      'base2\tTwo bases disagree\ttrue', // a and b differ: choose
      'old2\tThe old road\ttrue', // TM exact from the inherited row (tm: true)
      'ph\tPLACEHOLDER\ttrue',
      'empty\t\ttrue',
      'tags\t[[col:red]]%n[[/col]]\ttrue',
      'keep\tKeep this\ttrue',
      'filled\tThe iron men march at dawn\ttrue', // already has a target: never overwritten
    ]),
    'bases/a/text/db/s.loc.tsv': loc('s', ['base1\tBASE-A one\ttrue', 'base2\tBASE-A two\ttrue', 'inh\tOLD ROAD\ttrue']),
    'bases/b/text/db/s.loc.tsv': loc('s', ['base2\tBASE-B two\ttrue']),
    'work/xx/text/db/s.work.tsv': [
      WORK,
      ...[
        w('done1', 'IRON MEN MARCH', 'reviewed', 'manual', 'The iron men march at dawn'),
        w('done2', 'GAIN 5 GOLD', 'edited', 'deepl', 'Gain 5 gold per turn'),
        w('inh', 'OLD ROAD', 'inherited', 'base:a', 'The old road'),
        w('mt1', 'MACHINE', 'mt', 'deepl', 'A machine draft'),
        w('keep', '', 'untranslated', '', '', 'keep-as-is'),
        w('filled', 'MINE', 'edited', 'manual', 'The iron men march at dawn'),
      ].sort(),
      '',
    ].join('\n'),
  });
}

describe('buildTm (§6 TM rules)', () => {
  it('takes edited and reviewed rows, inherited rows of a tm: true base, never machine-only or empty rows', async () => {
    const tm = buildTm(await loadProject(project()));
    expect(tm.entries.map((e) => `${e.key}:${e.origin}`).sort()).toEqual(['done1:manual', 'done2:deepl', 'filled:manual', 'inh:base:a']);
    const noBase = buildTm(await loadProject(project(false)));
    expect(noBase.entries.map((e) => e.key).sort()).toEqual(['done1', 'done2', 'filled']);
  });

  it('finds exact matches by normalized source and fuzzy ones by trigram overlap and edit ratio', async () => {
    const tm = buildTm(await loadProject(project()));
    expect(tm.exact('THE IRON MEN  MARCH AT DAWN')?.target).toMatch(/IRON MEN MARCH|MINE/);
    const f = tm.fuzzy('The iron men march at dawn.', { overlap: 0.5, min: 0.7 });
    expect(f[0]!.entry.source).toBe('The iron men march at dawn');
    expect(f[0]!.score).toBeGreaterThanOrEqual(0.9);
    expect(tm.fuzzy('Completely different words', { overlap: 0.5, min: 0.7 })).toEqual([]);
  });

  it('a lower overlap cutoff finds more candidates (30% for a single-row lookup)', async () => {
    const tm = buildTm(await loadProject(project()));
    const strict = tm.fuzzy('The men march', { overlap: 0.5, min: 0 });
    const loose = tm.fuzzy('The men march', { overlap: 0.3, min: 0 });
    expect(loose.length).toBeGreaterThanOrEqual(strict.length);
  });
});

describe('planAutoprepare (§6)', () => {
  it('fills only empty, non-skipped rows: base first, then TM exact, then fuzzy ≥ 0.90', async () => {
    const p = await loadProject(project());
    const { report } = planAutoprepare(p);
    const units = new Map(p.files[0]!.units.map((u) => [u.key, u]));
    // Plan does not touch the project.
    expect(units.get('dup')!.target).toBe('');

    const plan = planAutoprepare(p);
    const after = new Map(plan.changes.get('text/db/s.loc.tsv')!.map((u) => [u.key, u]));
    expect(after.get('base1')).toMatchObject({ target: 'BASE-A one', status: 'inherited', origin: 'base:a', flags: [] });
    expect(after.get('base2')).toMatchObject({ target: 'BASE-A two', status: 'inherited', origin: 'base:a', flags: ['choose'] });
    expect(after.get('dup')).toMatchObject({ status: 'inherited', origin: 'tm', sourceHash: sourceHash('the iron men march at DAWN') });
    expect(after.get('old2')).toMatchObject({ target: 'OLD ROAD', status: 'inherited', origin: 'tm' });
    expect(after.get('fz')).toMatchObject({ status: 'needs-review', origin: 'tm' });
    expect(after.get('fz')!.flags[0]).toMatch(/^fuzzy:0\.9\d$/);
    expect(after.get('num')).toMatchObject({ target: 'GAIN 5 GOLD', status: 'needs-review', origin: 'tm' });
    expect(after.get('num')!.flags).toContain('numbers-differ');
    for (const k of ['sug', 'none', 'ph', 'empty', 'tags', 'keep']) expect(after.has(k), k).toBe(false);
    expect(after.has('filled')).toBe(false);

    expect(report.total).toMatchObject({
      rows: 17,
      skipped: 4,
      skippedBy: { empty: 1, placeholder: 1, 'no-words': 1, 'keep-as-is': 1 },
      fromBase: 2,
      fromTm: 2,
      fuzzy: 2,
      suggestions: 1,
      untranslated: 2,
    });
    // After the run: inherited = inh, base1, base2, dup, old2; fuzzy for review = fz, num.
    expect(report.total.inherited).toBe(5);
    expect(report.total.fuzzyForReview).toBe(2);
    // Billable: one row per group of the rows still untranslated: "The iron men camp at dusk" + "Completely different words".
    expect(report.total.billable).toBe('The iron men camp at dusk'.length + 'Completely different words'.length);
  });

  it('never proposes a fuzzy match whose markup differs from the source', async () => {
    const fs = project();
    fs.files.set(
      'sources/en/text/db/s.loc.tsv',
      new TextEncoder().encode(loc('s', ['done1\tThe iron men march at dawn\ttrue', 'q\t%n The iron men march at dawn\ttrue'])),
    );
    const p = await loadProject(fs);
    const after = planAutoprepare(p).changes.get('text/db/s.loc.tsv') ?? [];
    expect(after.find((u) => u.key === 'q')).toBeUndefined();
  });

  it('groups rows by normalized source and reports duplicates', async () => {
    const { report } = planAutoprepare(await loadProject(project()));
    // Non-skipped rows: 13; normalized groups: done1/dup/filled share one text, inh/old2 another.
    expect(report.groups).toMatchObject({ rows: 13, groups: 10, duplicateRows: 3 });
  });

  it('applyAutoprepare writes the planned rows to the work files', async () => {
    const fs = project();
    const p = await loadProject(fs);
    const plan = planAutoprepare(p);
    const r = await applyAutoprepare(fs, p, plan);
    expect(r).toEqual({ files: 1, rows: 6 });
    const rows = new Map(readWorkFile(fs.files.get('work/xx/text/db/s.work.tsv')!).map((x) => [x.key, x]));
    expect(rows.get('base2')!.flags).toEqual(['choose']);
    expect(rows.get('num')!.flags.some((f) => f.startsWith('fuzzy:'))).toBe(true);
    expect(rows.get('filled')!.target).toBe('MINE');
    // A second plan finds nothing new to fill.
    const again = planAutoprepare(await loadProject(fs));
    expect(again.report.total.fromBase + again.report.total.fromTm + again.report.total.fuzzy).toBe(0);
  });
});

describe('accepting pipeline proposals', () => {
  it('Accept clears fuzzy, numbers-differ and choose; useSuggestion sets the text as edited from the TM', async () => {
    const p = await loadProject(project());
    const after = new Map(planAutoprepare(p).changes.get('text/db/s.loc.tsv')!.map((u) => [u.key, u]));
    expect(acceptRow(after.get('num')!)).toMatchObject({ status: 'reviewed', flags: [] });
    expect(acceptRow(after.get('base2')!).flags).toEqual([]);
    const sug = p.files[0]!.units.find((u) => u.key === 'sug')!;
    expect(useSuggestion(sug, 'IRON MEN CAMP')).toMatchObject({ target: 'IRON MEN CAMP', status: 'edited', origin: 'tm', sourceHash: sourceHash(sug.source) });
  });
});
