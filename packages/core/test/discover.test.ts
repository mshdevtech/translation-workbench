import { describe, expect, it } from 'vitest';
import { defaultStemLength, discoverForms, loadProject, suggestReplacement } from '../src/index.ts';
import { MemFs } from './fs-helpers.ts';

const loc = (name: string, rows: string[]) => ['key\ttext\ttooltip', `#Loc;1;text/db/${name}.loc\t\t`, ...rows].join('\n') + '\n';
const WORK = 'key\ttarget\tstatus\torigin\tsourceHash\tnote\tprevSource\tflags';

function project() {
  const keys = ['chief_key', 'r2', 'r3', 'r4', 'r5'];
  return new MemFs({
    'project.yaml': 'game: t\nlanguages: { source: en, target: xx }\nfolders: [{ path: text, adapter: tw-loc-tsv }]\n',
    'sources/en/text/db/a.loc.tsv': loc('a', keys.map((k) => `${k}\tS ${k}\ttrue`)),
    'sources/en/text/db/b.loc.tsv': loc('b', ['b1\tS\ttrue', 'b2\tS\ttrue']),
    'work/xx/text/db/a.work.tsv': [
      WORK,
      'chief_key\tThe chief speaks to the CHIEF.\tedited\tmanual\t\t\t\t',
      "r2\tA chief's banner. Chiefs gather.\tinherited\tbase:x\t\t\t\t",
      'r3\tMischief in the chiefdom [[url:chiefs]]x[[/url]] <color=chief>\tedited\tmanual\t\t\t\t',
      'r4\t\tuntranslated\t\t\t\t\t',
      'r5\tThe chieftain and the Chief\treviewed\tmanual\t\t\t\t',
      '',
    ].join('\n'),
    'work/xx/text/db/b.work.tsv': [WORK, 'b1\tchiefs\\nchief\tedited\tmanual\t\t\t\t', 'b2\tnothing here\tedited\tmanual\t\t\t\t', ''].join('\n'),
  });
}

describe('defaultStemLength', () => {
  it('is the word minus its last character, but never under 3 characters', () => {
    expect(defaultStemLength('chief')).toBe(4);
    expect(defaultStemLength('king')).toBe(3);
    expect(defaultStemLength('war')).toBe(3);
    expect(defaultStemLength('ox')).toBe(2);
  });
});

describe('discoverForms', () => {
  it('lists every distinct word that starts with the stem, with counts, rows, case variants and examples', async () => {
    const p = await loadProject(project());
    const { stem, forms } = discoverForms(p, 'chief');
    expect(stem).toBe('chie');
    expect(forms.map((f) => [f.form, f.count, f.rows])).toEqual([
      ['chief', 4, 3],
      ['chiefs', 2, 2],
      ["chief's", 1, 1],
      ['chiefdom', 1, 1],
      ['chieftain', 1, 1],
    ]);
    expect(forms[0]!.variants).toEqual({ chief: 2, CHIEF: 1, Chief: 1 });
    expect(forms[0]!.examples[0]).toEqual({ file: 'text/db/a.loc.tsv', key: 'chief_key', before: 'The ', match: 'chief', after: ' speaks to the CHIEF.' });
  });

  it('never lists words inside markup, in keys, in the middle of a word, or in untranslated rows', async () => {
    const p = await loadProject(project());
    const all = discoverForms(p, 'chief').forms;
    const total = all.reduce((n, f) => n + f.count, 0);
    expect(total).toBe(9);
    expect(all.some((f) => f.form.includes('mischief'))).toBe(false);
  });

  it('uses a longer or shorter stem when asked', async () => {
    const p = await loadProject(project());
    expect(discoverForms(p, 'chief', { stemLength: 5 }).forms.map((f) => f.form)).toEqual(['chief', 'chiefs', "chief's", 'chiefdom', 'chieftain']);
    expect(discoverForms(p, 'chiefs', { stemLength: 6 }).forms.map((f) => f.form)).toEqual(['chiefs']);
    expect(discoverForms(p, 'chief', { stemLength: 99 }).stem).toBe('chief');
  });

  it('respects the scope', async () => {
    const p = await loadProject(project());
    expect(discoverForms(p, 'chief', { scope: { files: ['text/db/b.loc.tsv'] } }).forms.map((f) => [f.form, f.count])).toEqual([
      ['chief', 1],
      ['chiefs', 1],
    ]);
    expect(discoverForms(p, 'chief', { scope: { statuses: ['reviewed'] } }).forms.map((f) => f.form)).toEqual(['chief', 'chieftain']);
  });

  it('keeps at most a few examples per form', async () => {
    const p = await loadProject(project());
    expect(discoverForms(p, 'chief', { maxExamples: 2 }).forms[0]!.examples).toHaveLength(2);
  });
});

describe('suggestReplacement', () => {
  it('puts the ending of a form after the replacement word, when the form starts with the typed word', () => {
    expect(suggestReplacement('chief', 'warlord', 'chiefs')).toBe('warlords');
    expect(suggestReplacement('chief', 'warlord', "chief's")).toBe("warlord's");
    expect(suggestReplacement('chief', 'warlord', 'chief')).toBe('warlord');
    expect(suggestReplacement('chief', 'warlord', 'chie')).toBe('');
    expect(suggestReplacement('chief', '', 'chiefs')).toBe('');
  });
});
