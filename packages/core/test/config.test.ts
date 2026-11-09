import { describe, expect, it } from 'vitest';
import { parseProjectYaml, ProjectConfigError } from '../src/index.ts';

const FULL = `
game: attila-mk1212
languages:
  source: en
  reference:
    - { id: ru, lang: ru }
    - { id: ru_origin, lang: ru }
  target: uk
folders:
  - { path: text, adapter: tw-loc-tsv }
versions:
  - id: 2025-08
    sources: { en: versions/2025-08/sources/en }
    refs: { ru: versions/2025-08/refs/ru }
bases:
  - name: uk
    made_from: 2025-08
empty_policy: fill-source
credits:
  - { base: uk, author: Someone, licence: CC-BY-4.0 }
tm: { propose: 0.92 }
`;

const MINIMAL = `
game: g
languages: { source: en, target: uk }
folders: [{ path: text, adapter: tw-loc-tsv }]
`;

function problems(yaml: string): string[] {
  try {
    parseProjectYaml(yaml);
  } catch (e) {
    if (e instanceof ProjectConfigError) return e.problems;
    throw e;
  }
  return [];
}

describe('parseProjectYaml', () => {
  it('reads every field', () => {
    const c = parseProjectYaml(FULL);
    expect(c.game).toBe('attila-mk1212');
    expect(c.languages).toEqual({
      source: 'en',
      reference: [
        { id: 'ru', lang: 'ru' },
        { id: 'ru_origin', lang: 'ru' },
      ],
      target: 'uk',
    });
    expect(c.folders).toEqual([{ path: 'text', adapter: 'tw-loc-tsv' }]);
    expect(c.versions).toEqual([
      { id: '2025-08', sources: { en: 'versions/2025-08/sources/en' }, refs: { ru: 'versions/2025-08/refs/ru' } },
    ]);
    expect(c.bases).toEqual([{ name: 'uk', folder: 'bases/uk', madeFrom: '2025-08', tm: false }]);
    expect(c.emptyPolicy).toBe('fill-source');
    expect(c.credits).toEqual([{ base: 'uk', author: 'Someone', licence: 'CC-BY-4.0' }]);
    expect(c.tmSettings).toEqual({ propose: 0.92, suggest: 0.7, overlapBatch: 0.5, overlapLookup: 0.3 });
  });

  it('reads tm: true on a base, defaults to false, and refuses a non-boolean', () => {
    const c = parseProjectYaml(`${MINIMAL}\nbases: [{ name: a, tm: true }, { name: b }, { name: c, tm: false }]\n`);
    expect(c.bases.map((b) => [b.name, b.tm])).toEqual([
      ['a', true],
      ['b', false],
      ['c', false],
    ]);
    expect(problems(`${MINIMAL}\nbases: [{ name: a, tm: "yes" }]\n`)).toEqual([expect.stringMatching(/bases\[0\]\.tm must be true or false/)]);
    expect(problems(`${MINIMAL}\nbases: [{ name: a, colour: red }]\n`)).toEqual([expect.stringMatching(/bases\[0\]: unknown field "colour"/)]);
  });

  it('reads TM thresholds with spec defaults, and refuses values outside 0..1', () => {
    expect(parseProjectYaml(MINIMAL).tmSettings).toEqual({ propose: 0.9, suggest: 0.7, overlapBatch: 0.5, overlapLookup: 0.3 });
    expect(parseProjectYaml(`${MINIMAL}\ntm: { propose: 0.95, overlap_lookup: 0.25 }\n`).tmSettings).toEqual({
      propose: 0.95, suggest: 0.7, overlapBatch: 0.5, overlapLookup: 0.25,
    });
    expect(problems(`${MINIMAL}\ntm: { propose: 1.5 }\n`)).toEqual([expect.stringMatching(/tm\.propose must be a number from 0 to 1/)]);
    expect(problems(`${MINIMAL}\ntm: { propose: 0.6, suggest: 0.8 }\n`)).toEqual([expect.stringMatching(/tm\.suggest must not be above tm\.propose/)]);
    expect(problems(`${MINIMAL}\ntm: { fuzz: 1 }\n`)).toEqual([expect.stringMatching(/tm: unknown field "fuzz"/)]);
  });

  it('applies defaults', () => {
    const c = parseProjectYaml(MINIMAL);
    expect(c.languages.reference).toEqual([]);
    expect(c.bases).toEqual([]);
    expect(c.versions).toEqual([]);
    expect(c.emptyPolicy).toBe('fill-source');
    expect(c.credits).toEqual([]);
  });

  it('reads a version id written as a YAML date or number as text', () => {
    const c = parseProjectYaml(`${MINIMAL}\nversions: [{ id: 2025, sources: { en: v/en } }]\n`);
    expect(c.versions[0]!.id).toBe('2025');
  });

  it('reports every problem at once', () => {
    const p = problems(`
game: g
languages: { source: en, reference: [{ id: ru, lang: ru }, { id: ru, lang: ru }] }
folders: [{ path: text, adapter: no-such-adapter }]
bases: [{ name: uk, made_from: 1999 }]
empty_policy: guess
colour: blue
`);
    expect(p).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/languages\.target/),
        expect.stringMatching(/duplicate reference id "ru"/),
        expect.stringMatching(/unknown adapter "no-such-adapter"/),
        expect.stringMatching(/made_from "1999"/),
        expect.stringMatching(/empty_policy/),
        expect.stringMatching(/unknown field "colour"/),
      ]),
    );
  });

  it('requires a reference for fill-reference', () => {
    expect(problems(`${MINIMAL}\nempty_policy: fill-reference\n`)).toEqual([
      expect.stringMatching(/fill-reference needs a reference/),
    ]);
    expect(problems(`${MINIMAL}\nempty_policy: fill-reference\nempty_reference: zz\n`)).toEqual(
      expect.arrayContaining([expect.stringMatching(/empty_reference "zz"/)]),
    );
  });

  it('rejects paths that leave the project', () => {
    expect(problems(`${MINIMAL}\nbases: [{ name: uk, folder: ../elsewhere }]\n`)).toEqual([
      expect.stringMatching(/inside the project/),
    ]);
    expect(problems(`${MINIMAL}\nbases: [{ name: uk, folder: C:/abs }]\n`)).toEqual([
      expect.stringMatching(/inside the project/),
    ]);
  });

  it('rejects ids that are not safe folder names', () => {
    expect(problems(`game: g\nlanguages: { source: en, target: "../x" }\nfolders: [{ path: text, adapter: tw-loc-tsv }]\n`)).toEqual([
      expect.stringMatching(/languages\.target/),
    ]);
  });

  it('rejects invalid YAML', () => {
    expect(() => parseProjectYaml('game: [')).toThrow(ProjectConfigError);
  });
});
