// M9 step 2: connect a project to the packs of its mods, and build the translation mod.
import { describe, expect, it } from 'vitest';
import {
  buildMod,
  buildPack,
  bytesSource,
  connectPacks,
  addReferences,
  createModProject,
  planModProject,
  packOrder,
  updateFromPacks,
  editTarget,
  loadProject,
  messageOf,
  type OpenPack,
  packFileName,
  type PackFileData,
  packPlace,
  parseProjectYaml,
  type Project,
  readLoc,
  readPackFile,
  readPackIndex,
  setYamlBlock,
  writeLoc,
} from '../src/index.ts';
import { MemFs } from './fs-helpers.ts';

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);
const table = (rows: Record<string, string>) => writeLoc(Object.entries(rows).map(([key, text]) => ({ key, text, extra: { tooltip: 'true' } })));
const pack = (files: Record<string, Uint8Array>) => buildPack({ dependencies: [], timestamp: 1 }, Object.entries(files).map(([path, bytes]) => ({ path, bytes })));

const YAML = `# my project
game: mk
languages: { source: en, target: uk }
folders:
  - { path: text, adapter: tw-loc-tsv }
  - { path: lua_scripts, adapter: lua }
bases:
  - { name: uk, folder: bases/uk }

# spending
deepl:
  caps: { run: 1 }
`;
const tsv = (path: string, rows: Record<string, string>) =>
  `key\ttext\ttooltip\n#Loc;1;${path}\t\t\n${Object.entries(rows).map(([k, t]) => `${k}\t${t}\ttrue\n`).join('')}`;

const PLACES = { main: 'workshop:1/main.pack', extra: 'workshop:2/extra.pack', uk: 'workshop:3/Ukr.pack' };
const PACKS: Record<string, Uint8Array> = {
  [PLACES.main]: pack({
    'text/db/units.loc': table({ u1: 'Knight', u2: 'Archer' }),
    'text/db/both.loc': table({ b: 'old' }),
    'text/db/empty.loc': table({}),
    'text/db/scripts.loc': table({ s: 'Hello there' }),
    'ui/icon.png': enc('png'),
    'lua_scripts/none.lua': enc('x = 1\n'),
  }),
  [PLACES.extra]: pack({ 'text/db/both.loc': table({ b: 'new' }) }),
  [PLACES.uk]: pack({
    'text/db/units.loc': table({ u1: 'Лицар' }),
    'text/db/scripts.loc': table({ s: 'Привіт' }),
    'text/db/gone.loc': table({ g: 'Старе' }),
    'font/a.cuf': enc('font'),
    'campaign_maps/map.png': enc('map'),
  }),
};
const open: OpenPack = async (place) => {
  const b = PACKS[place];
  if (!b) throw new Error(`no pack ${place}`);
  return bytesSource(b);
};

const newFs = () =>
  new MemFs({
    'project.yaml': YAML,
    'sources/en/text/db/scripts.loc.tsv': tsv('text/db/scripts.loc', { s: 'Hello' }),
    'work/uk/text/db/scripts.work.tsv': '',
    'bases/uk/text/db/units.loc.tsv': tsv('text/db/units.loc', { u1: 'Лицар' }),
    'bases/uk/text/db/scripts.loc.tsv': tsv('text/db/scripts.loc', { s: 'Вітаю' }),
  });

async function start() {
  const fs = newFs();
  await fs.remove('work/uk/text/db/scripts.work.tsv');
  const project = await loadProject(fs);
  return { fs, project };
}
const CONFIG = { source: [PLACES.main, PLACES.extra], references: {}, target: PLACES.uk };
const unit = (p: Project, file: string, key: string) => p.files.find((f) => f.path === file)!.units.find((u) => u.key === key)!;
const read = async (bytes: Uint8Array): Promise<Map<string, PackFileData>> => {
  const src = bytesSource(bytes);
  const index = await readPackIndex(src);
  return new Map(await Promise.all(index.files.map(async (f) => [f.path, { path: f.path, bytes: await readPackFile(src, f) }] as const)));
};

describe('pack places', () => {
  it('are the same on every computer for the game and the Workshop', () => {
    expect(packPlace('C:\\Games\\Steam\\steamapps\\workshop\\content\\325610\\1934544571\\1-1212scripts.pack')).toBe('workshop:1934544571/1-1212scripts.pack');
    expect(packPlace('D:/SteamLibrary/steamapps/common/Total War Attila/data/local_en.pack')).toBe('data:Total War Attila/local_en.pack');
    expect(packPlace('D:\\mods\\my.pack')).toBe('file:D:/mods/my.pack');
    expect(packPlace('workshop:1/a.pack')).toBe('workshop:1/a.pack');
    expect(packFileName('data:Total War Attila/local_en.pack')).toBe('local_en.pack');
  });

  it('are checked in project.yaml', () => {
    const c = parseProjectYaml(`${YAML}packs:\n  source: ["workshop:1/a.pack"]\n  target: "data:Game/b.pack"\n`);
    expect(c.packs).toEqual({ source: ['workshop:1/a.pack'], references: {}, target: 'data:Game/b.pack' });
    expect(parseProjectYaml(YAML).packs).toBeUndefined();
    for (const p of ['workshop:../a.pack', 'a.pack', 'workshop:1/a.exe', 'data:x/../../b.pack']) {
      expect(() => parseProjectYaml(`${YAML}packs: { source: ["${p}"] }\n`)).toThrow(/packs/);
    }
    expect(() => parseProjectYaml(`${YAML}packs: { source: [] }\n`)).toThrow(/packs/);
    expect(() => parseProjectYaml(`${YAML}packs: { source: ["workshop:1/a.pack"], references: { fr: ["workshop:1/a.pack"] } }\n`)).toThrow(/fr/);
  });

  it('setYamlBlock adds or replaces one field and keeps the rest', () => {
    const added = setYamlBlock(YAML, 'packs', 'packs:\n  source: []\n');
    expect(added.startsWith(YAML)).toBe(true);
    const swapped = setYamlBlock(YAML, 'bases', 'bases: []\n');
    expect(swapped).toBe(YAML.replace('bases:\n  - { name: uk, folder: bases/uk }\n', 'bases: []\n'));
    expect(setYamlBlock('a: 1\r\nb: 2\r\n', 'a', 'a: 3\n')).toBe('a: 3\r\nb: 2\r\n');
  });
});

describe('connectPacks', () => {
  it('adds the missing tables, fills them from the base and leaves existing files alone', async () => {
    const { fs, project } = await start();
    const { project: p, report } = await connectPacks(fs, project, CONFIG, open);
    expect(p.files.map((f) => f.path)).toEqual(['text/db/both.loc.tsv', 'text/db/scripts.loc.tsv', 'text/db/units.loc.tsv']);
    expect(unit(p, 'text/db/both.loc.tsv', 'b').source).toBe('new'); // the later pack wins
    expect(unit(p, 'text/db/units.loc.tsv', 'u1')).toMatchObject({ source: 'Knight', target: 'Лицар', status: 'inherited' });
    expect(unit(p, 'text/db/units.loc.tsv', 'u2').status).toBe('untranslated');
    expect(unit(p, 'text/db/scripts.loc.tsv', 's').source).toBe('Hello');
    expect(report).toMatchObject({ added: ['text/db/both.loc.tsv', 'text/db/units.loc.tsv'], addedRows: 3, changed: ['text/db/scripts.loc.tsv'] });
    expect(p.config.packs).toEqual(CONFIG);
    expect(fs.text('project.yaml').startsWith(YAML)).toBe(true);
  });

  it('keeps what the app does not translate, once', async () => {
    const { fs, project } = await start();
    const first = await connectPacks(fs, project, CONFIG, open);
    expect(first.report.kept).toEqual(['campaign_maps/map.png', 'font/a.cuf', 'text/db/gone.loc']);
    await fs.write('pack/font/a.cuf', enc('my font'));
    const again = await connectPacks(fs, first.project, CONFIG, open);
    expect(again.report).toMatchObject({ added: [], kept: [], imported: undefined });
    expect(fs.text('pack/font/a.cuf')).toBe('my font');
  });

  it('never touches work that is already there', async () => {
    const { fs, project } = await start();
    const u = unit(project, 'text/db/scripts.loc.tsv', 's');
    Object.assign(u, editTarget(u, 'Моє'));
    const { saveWorkFile } = await import('../src/index.ts');
    await saveWorkFile(fs, project.config, project.files[0]!);
    const before = fs.text('work/uk/text/db/scripts.work.tsv');
    const { project: p } = await connectPacks(fs, project, CONFIG, open);
    expect(fs.text('work/uk/text/db/scripts.work.tsv')).toBe(before);
    expect(unit(p, 'text/db/scripts.loc.tsv', 's').target).toBe('Моє');
  });

  it('without a base, takes the translation from the mod itself', async () => {
    const fs = newFs();
    for (const f of [...fs.files.keys()]) if (/^(bases|work)\//.test(f)) await fs.remove(f);
    await fs.write('project.yaml', enc(setYamlBlock(YAML, 'bases', '')));
    const { project: p } = await connectPacks(fs, await loadProject(fs), CONFIG, open);
    expect(p.config.bases.map((b) => b.name)).toEqual(['uk']);
    expect(unit(p, 'text/db/units.loc.tsv', 'u1').target).toBe('Лицар');
    expect(unit(p, 'text/db/scripts.loc.tsv', 's').target).toBe('Привіт');
  });

  it('writes nothing when a pack cannot be read', async () => {
    const { fs, project } = await start();
    fs.writes = [];
    await expect(connectPacks(fs, project, { ...CONFIG, target: 'workshop:9/none.pack' }, open)).rejects.toThrow(/no pack/);
    expect(fs.writes).toEqual([]);
  });
});

describe('a project made from installed mods', () => {
  const RU = 'workshop:4/ru.pack';
  const all: OpenPack = async (place) => (place === RU ? bytesSource(pack({ 'text/localisation.loc': table({ u1: 'Рыцарь', b: 'новое' }) })) : open(place));
  const options = { game: 'mk', source: 'en', target: 'uk', references: [{ id: 'ru', lang: 'ru' }], emptyPolicy: 'fill-source' as const, packs: { ...CONFIG, references: { ru: [RU] } } };

  it('is filled from the packs alone', async () => {
    const fs = new MemFs();
    const plan = await planModProject(options, all);
    expect(plan.problems).toEqual([]);
    expect(fs.writes).toEqual([]);
    const { project: p, report } = await createModProject(fs, plan.options, options.packs, all);
    expect(p.files.map((f) => f.path)).toEqual(['text/db/both.loc.tsv', 'text/db/scripts.loc.tsv', 'text/db/units.loc.tsv']);
    expect(unit(p, 'text/db/units.loc.tsv', 'u1')).toMatchObject({ target: 'Лицар', refs: { ru: 'Рыцарь' }, status: 'inherited' });
    expect(p.config.packs).toEqual(options.packs);
    expect(report.kept).toEqual(['campaign_maps/map.png', 'font/a.cuf', 'text/db/gone.loc']);
    expect((await buildMod(fs, p, 1)).path).toBe('export/Ukr.pack');
  });

  it('needs text in the chosen packs, and a filled form', async () => {
    const plan = await planModProject({ ...options, target: 'en', packs: { source: ['workshop:5/x.pack'], references: {} } }, async () => bytesSource(pack({ 'ui/a.png': enc('x') })));
    expect(plan.problems.map((m) => m.code)).toEqual(['newProject.sameLanguage', 'newProject.noFiles']);
  });

  it('puts the pack the game prefers last', () => {
    expect(packOrder(['workshop:2/1-scripts.pack', 'workshop:1/1212base.pack', 'data:Game/local_en.pack'])).toEqual(['data:Game/local_en.pack', 'workshop:1/1212base.pack', 'workshop:2/1-scripts.pack']);
  });

  it('adds a reference to a project, and names source files of a mod that is not chosen any more', async () => {
    const fs = new MemFs();
    const { project: p } = await createModProject(fs, (await planModProject({ ...options, references: [] }, all)).options, CONFIG, all);
    expect(p.config.languages.reference).toEqual([]);
    const packs = { ...options.packs, source: [PLACES.extra] };
    const { project: q, report } = await connectPacks(fs, p, packs, all, [{ id: 'ru', lang: 'ru' }]);
    expect(q.config.languages.reference).toEqual([{ id: 'ru', lang: 'ru' }]);
    expect(unit(q, 'text/db/units.loc.tsv', 'u1').refs).toEqual({ ru: 'Рыцарь' });
    expect(report.extra).toContain('text/db/units.loc.tsv');
    // Taking the chosen packs drops those files; their translations stay in work/_obsolete/.
    const { project: r } = await updateFromPacks(fs, q, all);
    expect(r.files.map((f) => f.path)).not.toContain('text/db/units.loc.tsv');
    expect((await fs.list('work/_obsolete')).some((f) => f.includes('units'))).toBe(true);
  });

  it('declares references without touching the rest of project.yaml', () => {
    const yaml = (refs: string) => `game: x # my note\nlanguages:\n  source: en\n${refs}  target: uk\nfolders:\n  - { path: text, adapter: tw-loc-tsv }\n`;
    const ru = [{ id: 'ru', lang: 'ru' }];
    const one = '  reference:\n    - { id: ru, lang: ru }\n';
    expect(addReferences(yaml(one), ru)).toBe(yaml(one));
    expect(addReferences(yaml(''), ru)).toContain('languages:\n  reference:\n    - { id: ru, lang: ru }\n  source: en');
    expect(addReferences(yaml('  reference: []\n'), ru)).toBe(yaml(one));
    expect(addReferences(yaml(one), [...ru, { id: 'de', lang: 'de' }])).toContain('    - { id: de, lang: de }\n    - { id: ru, lang: ru }\n');
    expect(() => addReferences(yaml('  reference: [{ id: ru, lang: ru }]\n'), [{ id: 'de', lang: 'de' }])).toThrow();
  });

  it('takes a new version of the original: changed rows go to review, the rest stays', async () => {
    const fs = new MemFs();
    const { project: p } = await createModProject(fs, (await planModProject(options, all)).options, options.packs, all);
    const newer: OpenPack = async (place) =>
      place === PLACES.main ? bytesSource(pack({ 'text/db/units.loc': table({ u1: 'Heavy knight', u2: 'Archer', u3: 'Monk' }), 'text/db/scripts.loc': table({ s: 'Hello there' }) }))
      : place === RU ? bytesSource(pack({ 'text/new.loc': table({ u1: 'Тяжёлый рыцарь' }) }))
      : open(place);
    const { project: q, report } = await updateFromPacks(fs, p, newer);
    expect(report).toMatchObject({ changed: 1, added: 1, removed: 0 });
    expect(unit(q, 'text/db/units.loc.tsv', 'u1')).toMatchObject({ source: 'Heavy knight', prevSource: 'Knight', target: 'Лицар', status: 'needs-review', refs: { ru: 'Тяжёлый рыцарь' } });
    expect(unit(q, 'text/db/scripts.loc.tsv', 's').status).toBe('inherited');
    expect(await fs.list('refs/ru')).toEqual(['text/new.loc.tsv']);
  });
});

describe('buildMod', () => {
  it('updates the existing mod: translated files from the current source, everything else kept', async () => {
    const { fs, project } = await start();
    const { project: p } = await connectPacks(fs, project, CONFIG, open);
    const s = unit(p, 'text/db/units.loc.tsv', 'u2');
    Object.assign(s, editTarget(s, 'Лучник\nдругий рядок'));
    const summary = await buildMod(fs, p, 1000);
    expect(summary).toMatchObject({ path: 'export/Ukr.pack', files: 2, kept: 3, leftOut: 1, translated: 3 });
    const files = await read(await fs.read('export/Ukr.pack'));
    expect([...files.keys()]).toEqual(['campaign_maps/map.png', 'font/a.cuf', 'text/db/gone.loc', 'text/db/scripts.loc', 'text/db/units.loc']);
    // A line break typed in the editor is a real one in the game's table.
    expect(readLoc(files.get('text/db/units.loc')!.bytes).map((r) => r.text)).toEqual(['Лицар', 'Лучник\\\\nдругий рядок']);
    expect(dec(files.get('campaign_maps/map.png')!.bytes)).toBe('map');
  });

  it('from scratch: only the translated files, plus what the translator puts in pack/', async () => {
    const { fs, project } = await start();
    const { project: p } = await connectPacks(fs, project, { source: CONFIG.source, references: {} }, open);
    let summary = await buildMod(fs, p, 1000);
    expect(summary).toMatchObject({ path: 'export/mk_uk.pack', files: 2, kept: 0 });
    await fs.write('pack/font/new.cuf', enc('font'));
    summary = await buildMod(fs, p, 1000);
    expect([...(await read(await fs.read(summary.path))).keys()]).toEqual(['font/new.cuf', 'text/db/scripts.loc', 'text/db/units.loc']);
  });

  it('is blocked by QA errors and by having nothing to build', async () => {
    const { fs, project } = await start();
    const { project: p } = await connectPacks(fs, project, CONFIG, open);
    const u = unit(p, 'text/db/units.loc.tsv', 'u2');
    Object.assign(u, editTarget(u, '[[col:red]]Лучник'));
    fs.writes = [];
    expect(await buildMod(fs, p, 1).catch((e) => messageOf(e).code)).toBe('export.qaErrors');
    const empty = new MemFs({ 'project.yaml': setYamlBlock(YAML, 'bases', ''), 'sources/en/text/db/a.loc.tsv': tsv('text/db/a.loc', { a: 'A word' }) });
    expect(await buildMod(empty, await loadProject(empty), 1).catch((e) => messageOf(e).code)).toBe('mod.nothing');
    expect([...fs.writes, ...empty.writes]).toEqual([]);
  });
});
