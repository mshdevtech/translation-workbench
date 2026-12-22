// M9 step 3: installed games and mods from Steam's own files (no network).
import { describe, expect, it } from 'vitest';
import { installedMods, parseVdf, scanPack, steamGame, suggestOriginals, groupMods, sharedFiles, buildPack, bytesSource, writeLoc, type ScannedMod } from '../src/index.ts';

const MANIFEST = `"AppState"\n{\n\t"appid"\t\t"325610"\n\t"name"\t\t"Total War: ATTILA"\n\t"installdir"\t\t"Total War Attila"\n}\n`;
const ACF = `"AppWorkshop"
{
	"WorkshopItemsInstalled"
	{
		"42" { "size" "1" "timeupdated" "1000" }
		"43" { "timeupdated" "2000" }
	}
	"WorkshopItemDetails"
	{
		"42" { "timeupdated" "1000" "latest_timeupdated" "1500" }
		"43" { "timeupdated" "2000" "latest_timeupdated" "2000" }
	}
}`;
const LAUNCHER = '\ufeff' + JSON.stringify([
  { name: 'Big Mod', packfile: 'C:/Steam/steamapps/workshop/content/325610/42/big.pack', game: 'attila' },
  { name: 'Local Mod', packfile: 'C:/Steam/steamapps/common/Total War Attila/data/local.pack', game: 'attila' },
  { name: 7 },
]);
const pack = (place: string, modified = 5) => ({ place, size: 10, modified });

describe('Steam files', () => {
  it('reads VDF, with escapes and comments, and survives a broken file', () => {
    expect(parseVdf('"a" { "b" "x\\\\y \\"q\\"" // note\n "c" { } }')).toEqual({ a: { b: 'x\\y "q"', c: {} } });
    expect(parseVdf('"a" { "b" ')).toEqual({ a: {} });
    expect(parseVdf('')).toEqual({});
  });

  it('names a game from its manifest', () => {
    expect(steamGame(MANIFEST)).toEqual({ appId: '325610', name: 'Total War: ATTILA', folder: 'Total War Attila' });
    expect(steamGame('garbage')).toBeUndefined();
  });

  it('lists installed packs with title, date and a waiting update, newest first', () => {
    const mods = installedMods({
      workshop: ACF,
      launcher: [LAUNCHER, 'not json'],
      packs: [pack('workshop:42/big.pack'), pack('workshop:43/other_mod.pack'), pack('data:Total War Attila/local.pack', 7), pack('workshop:44/unknown.pack')],
    });
    expect(mods.map((m) => [m.title, m.updated, m.waiting])).toEqual([
      ['other_mod', 2000, undefined],
      ['Big Mod', 1000, 1500],
      ['Local Mod', 7, undefined],
      ['unknown', 5, undefined],
    ]);
  });
});

const table = (...keys: string[]) => writeLoc(keys.map((key) => ({ key, text: key, extra: { tooltip: 'true' } })));
const mod = async (title: string, files: Record<string, Uint8Array>, type: 'mod' | 'release' = 'mod'): Promise<ScannedMod> => {
  const bytes = buildPack({ type, dependencies: [], timestamp: 1 }, Object.entries(files).map(([path, b]) => ({ path, bytes: b })));
  return { place: `workshop:1/${title}.pack`, file: `${title}.pack`, title, size: bytes.length, updated: 1, waiting: undefined, ...(await scanPack(bytesSource(bytes))) };
};

describe('mods that hold text', () => {
  it('scans a pack from its index: text files, and whether it is the game itself', async () => {
    const m = await mod('m', { 'text/db/a.loc': table('a'), 'text/db/empty.loc': table(), 'lua_scripts/x.lua': new Uint8Array([32]), 'ui/a.png': new Uint8Array(9) });
    expect(m.text).toEqual(['lua_scripts/x.lua', 'text/db/a.loc']);
    expect(m.official).toBe(false);
    expect((await mod('g', {}, 'release')).official).toBe(true);
    expect(await scanPack(bytesSource(new Uint8Array(50)))).toEqual({ text: [], textSize: 0, official: false, problem: 'pack.notPack' });
  });

  it('suggests only the mods whose files a translation holds, never by name', async () => {
    const all = await Promise.all([
      mod('Kingdoms of War 12 Base', { 'text/db/a.loc': table('a'), 'text/db/b.loc': table('b'), 'text/db/c.loc': table('c') }),
      mod('Kingdoms of War 12 Scripts', { 'text/db/d.loc': table('d'), 'lua_scripts/x.lua': new Uint8Array([32]) }),
      mod('Small fix', { 'text/db/a.loc': table('a') }),
      mod('Kingdoms of War 12 Extra', { 'text/db/z.loc': table('z') }),
      mod('Translation', { 'text/db/a.loc': table('a'), 'text/db/b.loc': table('b'), 'text/db/c.loc': table('c'), 'text/db/d.loc': table('d') }),
      mod('The game', { 'text/db/a.loc': table('a'), 'text/db/b.loc': table('b') }, 'release'),
    ]);
    const [base, scripts, , , translation] = all;
    const titles = (l: ScannedMod[]) => l.map((m) => m.title);
    expect(titles(suggestOriginals(all, [], translation!))).toEqual([base!.title, scripts!.title]);
    expect(titles(suggestOriginals(all, [base!], translation!))).toEqual([scripts!.title]);
    expect(suggestOriginals(all, [base!, scripts!], translation!)).toEqual([]);
    expect(sharedFiles(translation!, [base!, scripts!])).toBe(4);
    expect(sharedFiles(translation!, [scripts!])).toBe(1);
  });
});

describe('groupMods', () => {
  const m = (title: string, files: number, file = `${title}.pack`, official = false): ScannedMod => ({
    place: `workshop:1/${file}`, file, title, size: 1, updated: 1, waiting: undefined, text: Array.from({ length: files }, (_, i) => `text/${title}${i}.loc`), textSize: 1, official,
  });

  it('puts the packs of one mod together and tells main parts, add-ons and translations apart', () => {
    const groups = groupMods([
      m('Medieval Kingdoms 1212 AD Base Pack - Campaign Alpha', 140),
      m('Medieval Kingdoms 1212 AD Scripts', 175),
      m('Medieval Kingdoms 1212AD Models Pack 9', 0),
      m('Medieval Kingdoms 1212 AD Supply System [FIXED]', 23),
      m('Medieval Kingdoms 1212 AD Mercenaries Submod', 90),
      m('Kingdom of Heaven Units for MK1212', 1, 'kohmk2.pack'),
      m('Русская локализация Medieval Kingdoms 1212 AD', 65, 'mk1212_russian.pack'),
      m('MK1212AD_Ukrainization', 218),
      m('Lex Reformata', 4),
      m('data', 100, 'data.pack', true),
    ]);
    expect(groups.map((g) => [g.name, g.mods.map((x) => `${x.kind} ${x.mod.file}`)])).toEqual([
      ['Medieval Kingdoms 1212', [
        'main Medieval Kingdoms 1212 AD Scripts.pack',
        'main Medieval Kingdoms 1212 AD Base Pack - Campaign Alpha.pack',
        'addon Medieval Kingdoms 1212 AD Mercenaries Submod.pack',
        'addon Medieval Kingdoms 1212 AD Supply System [FIXED].pack',
        'addon kohmk2.pack',
        'translation MK1212AD_Ukrainization.pack',
        'translation mk1212_russian.pack',
      ]],
      ['', ['game data.pack', 'main Lex Reformata.pack']],
    ]);
  });

  it('knows a translation by its title or the end of its file name', () => {
    const kind = (title: string, file?: string) => groupMods([m(title, 5, file)])[0]!.mods[0]!.kind;
    expect(kind('Polish translation of X')).toBe('translation');
    expect(kind('X', 'x_german.pack')).toBe('translation');
    expect(kind('Realistic German units')).toBe('main');
  });
});
