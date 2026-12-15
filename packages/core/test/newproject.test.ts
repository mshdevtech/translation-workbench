// New project (SPEC §8 setup dialogs): folders detected from the game files, project.yaml written
// for them, and only the files an adapter reads copied in. English examples only.
import { describe, expect, it } from 'vitest';
import {
  copyTranslatable,
  detectFolders,
  loadProject,
  NEW_PROJECT_FILES,
  newProjectYaml,
  parseProjectYaml,
  validateNewProject,
} from '../src/index.ts';
import { MemFs } from './fs-helpers.ts';

const loc = (name: string) => ['key\ttext\ttooltip', `#Loc;1;text/db/${name}.loc\t\t`, `${name}_1\tHello ${name}\ttrue`, ''].join('\n');

describe('detecting folders', () => {
  it('gives each top folder the adapter of its files, and splits a folder that mixes formats', () => {
    expect(
      detectFolders([
        'text/db/a.loc.tsv',
        'text/db/b.loc.tsv',
        'campaigns/main/x.lua',
        'lua_scripts/y.lua',
        'mixed/text/c.loc.tsv',
        'mixed/scripts/z.lua',
        'models/unit.rigid_model_v2',
        'readme.txt',
      ]),
    ).toEqual([
      { path: 'campaigns', adapter: 'lua' },
      { path: 'lua_scripts', adapter: 'lua' },
      { path: 'mixed/scripts', adapter: 'lua' },
      { path: 'mixed/text', adapter: 'tw-loc-tsv' },
      { path: 'text', adapter: 'tw-loc-tsv' },
    ]);
  });
});

describe('project.yaml for a new project', () => {
  const options = {
    game: 'my-mod',
    source: 'en',
    target: 'fr',
    references: [{ id: 'de', lang: 'de' }],
    base: { name: 'fr-old', madeFrom: '2025-01' },
    emptyPolicy: 'fill-source' as const,
    folders: [{ path: 'text', adapter: 'tw-loc-tsv' }],
  };

  it('writes a project.yaml the app reads back as written', () => {
    const c = parseProjectYaml(newProjectYaml(options));
    expect(c.game).toBe('my-mod');
    expect(c.languages).toEqual({ source: 'en', reference: [{ id: 'de', lang: 'de' }], target: 'fr' });
    expect(c.folders).toEqual([{ path: 'text', adapter: 'tw-loc-tsv' }]);
    expect(c.versions).toEqual([{ id: '2025-01', sources: { en: 'versions/2025-01/sources/en' }, refs: {} }]);
    expect(c.bases).toMatchObject([{ name: 'fr-old', folder: 'bases/fr-old', madeFrom: '2025-01' }]);
    expect(c.emptyPolicy).toBe('fill-source');
    const plain = parseProjectYaml(newProjectYaml({ ...options, references: [], base: undefined }));
    expect(plain.versions).toEqual([]);
    expect(plain.bases).toEqual([]);
  });

  it('reports every problem in the form as a code', () => {
    expect(validateNewProject({ ...options, game: '', source: 'English', target: 'English', references: [{ id: 'bad id', lang: 'de' }], base: { name: 'x', madeFrom: 'a b' }, folders: [] }).map((m) => m.code)).toEqual([
      'newProject.game',
      'newProject.language',
      'newProject.sameLanguage',
      'newProject.referenceId',
      'newProject.versionId',
      'newProject.noFiles',
    ]);
    expect(validateNewProject(options)).toEqual([]);
  });
});

describe('copying game files in', () => {
  it('copies only the files an adapter reads, keeping their paths, and the project opens', async () => {
    const game = new MemFs({
      'text/db/a.loc.tsv': loc('a'),
      'campaigns/x.lua': 'x = {name = "Hello there"}\n',
      'models/unit.bin': 'binary',
      'notes.txt': 'notes',
    });
    const project = new MemFs();
    const copied = await copyTranslatable(game, project, 'sources/en');
    expect(copied).toBe(2);
    expect(await project.list('sources/en')).toEqual(['campaigns/x.lua', 'text/db/a.loc.tsv']);
    const folders = detectFolders(await game.list(''));
    await project.write('project.yaml', new TextEncoder().encode(newProjectYaml({ game: 'g', source: 'en', target: 'fr', references: [], emptyPolicy: 'fill-source', folders })));
    for (const [path, text] of Object.entries(NEW_PROJECT_FILES)) await project.write(path, new TextEncoder().encode(text));
    const p = await loadProject(project);
    expect(p.files.map((f) => [f.path, f.units.map((u) => u.source)])).toEqual([
      ['campaigns/x.lua', ['Hello there']],
      ['text/db/a.loc.tsv', ['Hello a']],
    ]);
    expect(p.glossary).toEqual([]);
    expect(p.report.warnings).toEqual([]);
  });

  it('reports progress per file', async () => {
    const game = new MemFs({ 'text/db/a.loc.tsv': loc('a'), 'text/db/b.loc.tsv': loc('b') });
    const seen: [number, number][] = [];
    await copyTranslatable(game, new MemFs(), 'refs/de', (done, total) => seen.push([done, total]));
    expect(seen).toEqual([
      [1, 2],
      [2, 2],
    ]);
  });
});
