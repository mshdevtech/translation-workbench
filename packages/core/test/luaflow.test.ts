// Which Lua strings the player sees, which ones the code decides by, pairing with a script made
// from another version of the original, and comparisons with text on the screen (M9).
import { describe, expect, it } from 'vitest';
import {
  carryWork,
  editTarget,
  exportFile,
  exportOptions,
  loadProject,
  luaAdapter,
  luaUse,
  pairLua,
  type Project,
  saveWorkFile,
  updateSource,
} from '../src/index.ts';
import { MemFs } from './fs-helpers.ts';

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);

/** The texts of a script's strings by use. */
function uses(files: Record<string, string>) {
  const use = luaUse(Object.entries(files).map(([path, s]) => ({ path, bytes: enc(s) })))!;
  const at = (path: string, set: Set<number>) => [...set].map((p) => /^(["'])(.*?)\1/.exec(files[path]!.slice(p))![2]!);
  return {
    shown: Object.keys(files).flatMap((p) => at(p, use.get(p)!.shown)).sort(),
    decides: Object.keys(files).flatMap((p) => at(p, use.get(p)!.decides)).sort(),
  };
}

describe('luaUse: strings that reach the screen', () => {
  it('follows variables, pieces, tables of another file, arguments and results', () => {
    const { shown } = uses({
      'lists.lua': 'NAMES = { a = "Rome", ["b"] = "Tunis" };\nUNUSED = { a = "Never shown" };\nINFO = { k = { name = "Knight", icon = "horse icon" } };',
      'ui.lua': `
local function Title(x) return "City of "..x end
function Open(uic, key)
  local text = "Info: ";
  text = text..NAMES[key];
  uic:SetStateText(text);
  uic:SetTooltipText(Title(NAMES[key]).."\\n"..INFO[key].name);
  Log("opened the panel");
end
function Put(uic, t) uic:SetStateText(string.format("%s left", t)) end
Put(x, "Two turns");`,
    });
    expect(shown).toEqual(['%s left', 'City of ', 'Info: ', 'Knight', 'Rome', 'Tunis', 'Two turns', '\\n'].sort());
  });

  it('follows loops, table.insert, functions kept in a table and modules', () => {
    const { shown } = uses({
      'a/one.lua': 'local m = {};\nm.name = "Module name";\nm.key = "module key";\nreturn m;',
      'ui.lua': `
LIST = {"First", "Second"};
REG = {};
function Register(key, tip) REG[key] = {tip = tip} end
Register("k", function() return "From a function" end);
MODS["x"] = require("a/"..name);
local extra = {};
table.insert(extra, "Inserted");
for i, v in ipairs(LIST) do u:SetStateText(v) end
for _, v in pairs(extra) do u:SetStateText(v) end
u:SetTooltipText(REG[key].tip() or "");
u:SetTooltipText(MODS[key].name);`,
    });
    expect(shown.filter((s) => s !== '')).toEqual(['First', 'From a function', 'Inserted', 'Module name', 'Second']);
  });

  it('keeps variables of the same name in different functions apart', () => {
    const { shown } = uses({ 'a.lua': 'function A(u) local t = "Shown"; u:SetStateText(t) end\nfunction B() local t = "Only logged"; Log(t) end' });
    expect(shown).toEqual(['Shown']);
  });

  it('finds strings the code compares or looks up by', () => {
    const { decides } = uses({
      'a.lua': `
STATE = { a = "loyal one", b = "calm" };
COST = { bishop = 1 };
P = { order = "bishop", title = "Rome" };
if STATE[k] == "loyal one" then go() end
u:SetStateText(STATE[k]..P.order..P.title);
local c = COST[P.order];
local d = COST[P.title];`,
    });
    expect(decides).toEqual(['bishop', 'loyal one']);
  });

  it('says nothing about scripts that never put text on the screen', () => {
    expect(luaUse([{ path: 'a.lua', bytes: enc('T = { a = "Some text" };') }])).toBeUndefined();
  });
});

describe('pairLua: a script made from another version', () => {
  const read = (s: string) => luaAdapter.read(enc(s)).envelope;
  const NEW = `function Check(c)
	local s = "Conditions:";
	if c.a then s = s.."Is not banned."; end
	if c.pope then s = s.."There is a Pope."; end
	if c.b then s = s.."Has money."; end
	return s;
end
LIST = {"One thing", "Two things", "Three things"};
ROWS = { {id = "row_a", name = "Alpha one"}, {id = "row_new", name = "New one"}, {id = "row_b", name = "Beta one"} };
`;
  const OLD = `function Check(c)
	local s = "Условия:";
	if c.a then s = s.."Не отлучён."; end
	if c.b then s = s.."Есть деньги."; end
	return s;
end
LIST = {"Раз", "Два"};
ROWS = { {id = "row_a", name = "Альфа"}, {id = "row_b", name = "Бета"} };
`;
  it('pairs by the code around a string, and leaves out what it cannot tell', () => {
    const pairs = pairLua(read(NEW), read(OLD));
    expect(Object.fromEntries(pairs)).toEqual({ 'Check#1': 'Check#1', 'Check#2': 'Check#2', 'Check#3': 'Check#4', 'ROWS[1].name': 'ROWS[1].name', 'ROWS[2].name': 'ROWS[3].name' });
  });

  it('tells similar lines apart by their colour codes', () => {
    const line = (a: string, b: string) => `function F(x)\n if x.q then s = s.."([[rgba:1]]${a}"; else s = s.."([[rgba:2]]${b}"; end\nend\n`;
    const pairs = pairLua(read(line('Yes it is', 'No it is')), read(line('Да', 'Нет')));
    expect(Object.fromEntries(pairs)).toEqual({ 'F#1': 'F#1', 'F#2': 'F#2' });
  });

  it('pairs equal text of two versions in one language', () => {
    const pairs = pairLua(read('L = {"New text", "Same text", "Other text"};'), read('L = {"Same text", "Other text"};'), true);
    expect([...pairs]).toEqual([['L[1]', 'L[2]'], ['L[2]', 'L[3]']]);
  });
});

const YAML = `game: mk
languages: { source: en, reference: [{ id: ru, lang: ru }], target: uk }
folders:
  - { path: text, adapter: tw-loc-tsv }
  - { path: lua, adapter: lua }
bases:
  - { name: uk, folder: bases/uk }
`;
const tsv = (rows: Record<string, string>) => `key\ttext\ttooltip\n#Loc;1;text/a.loc\t\t\n${Object.entries(rows).map(([k, t]) => `${k}\t${t}\ttrue\n`).join('')}`;
const UI = `function Hover(u)
	if title:GetStateText() == "Population of" then
		u:SetStateText("People: "..n);
		Log("hover on the panel");
	end
end
STATES = { a = "angry", b = "Old words" };
if STATES[x] == "angry" then u:SetTooltipText(STATES[x]) end
`;
const files = (extra: Record<string, string> = {}) =>
  new MemFs({ 'project.yaml': YAML, 'sources/en/text/a.loc.tsv': tsv({ pop: 'Population of', other: 'Other' }), 'sources/en/lua/ui.lua': UI, 'sources/en/lua/log.lua': 'Log("only a log line");\n', ...extra });
const lua = (p: Project) => p.files.find((f) => f.path === 'lua/ui.lua')!;

describe('a project with scripts', () => {
  it('lists only text the player sees, and no script without any', async () => {
    const p = await loadProject(files());
    expect(p.files.map((f) => f.path)).toEqual(['lua/ui.lua', 'text/a.loc.tsv']);
    expect(lua(p).units.map((u) => u.source)).toEqual(['People: ', 'Old words']);
    expect(p.report.scripts).toEqual({ hidden: 3, protected: 1 });
  });

  it('a string that has a translation already stays, unless the code decides by it', async () => {
    const uk = UI.replace('hover on the panel', 'наведення').replaceAll('angry', 'злий');
    const p = await loadProject(files({ 'bases/uk/lua/ui.lua': uk }));
    expect(lua(p).units.map((u) => u.source)).toEqual(['People: ', 'hover on the panel', 'Old words']);
  });

  it('shows no reference text where the reference only repeats the original', async () => {
    const p = await loadProject(files({ 'refs/ru/lua/ui.lua': UI.replace('People: ', 'Люди: ') }));
    expect(lua(p).units.map((u) => u.refs)).toEqual([{ ru: 'Люди: ' }, {}]);
  });

  it('never takes reference text of another script', async () => {
    const p = await loadProject(files({ 'refs/ru/lua/other.lua': 'function Hover(u)\n\tu:SetStateText("Другой текст");\nend\n' }));
    expect(lua(p).units.map((u) => u.refs)).toEqual([{}, {}]);
  });

  it('writes the translated game text into a comparison with the screen', async () => {
    const p = await loadProject(files());
    const text = p.files.find((f) => f.path === 'text/a.loc.tsv')!;
    text.units = text.units.map((u) => (u.key === 'pop' ? editTarget(u, 'Населення м.') : u));
    const out = dec(exportFile(lua(p), exportOptions(p)));
    expect(out).toBe(UI.replace('Population of', 'Населення м.'));
  });

  it('leaves the comparison alone while the game text is not translated', async () => {
    const p = await loadProject(files());
    expect(dec(exportFile(lua(p), exportOptions(p)))).toBe(UI);
  });

  it('lists a comparison with text that no game table has', async () => {
    const p = await loadProject(files({ 'sources/en/text/a.loc.tsv': tsv({ other: 'Other' }) }));
    expect(lua(p).units.map((u) => [u.key, u.source])[0]).toEqual(['Hover=#1', 'Population of']);
  });

  it('a new version of the script keeps each translation with its line', async () => {
    const fs = files({ 'sources/en/lua/ui.lua': 'function F(u)\n\tu:SetStateText("One line");\n\tu:SetTooltipText("Two line");\nend\n' });
    const p = await loadProject(fs);
    const f = lua(p);
    f.units = f.units.map((u) => editTarget(u, `UK ${u.source}`));
    await saveWorkFile(fs, p.config, f);
    const next = files({ 'sources/en/lua/ui.lua': 'function F(u)\n\tLog("added log line");\n\tu:SetStateText("Zero line");\n\tu:SetStateText("One line");\n\tu:SetTooltipText("Two line");\nend\n' });
    const incoming = { list: async () => next.list('sources/en'), read: async (x: string) => next.read(`sources/en/${x}`) };
    const { project } = await updateSource(fs, p, incoming);
    expect(lua(project).units.map((u) => [u.source, u.target, u.status])).toEqual([
      ['Zero line', '', 'untranslated'],
      ['One line', 'UK One line', 'edited'],
      ['Two line', 'UK Two line', 'edited'],
    ]);
  });
});

describe('carryWork: translations made in another project folder', () => {
  it('takes work of a person and DeepL, texts of the published mod only where there is none, and reviews a changed original', async () => {
    const old = files({ 'bases/uk/text/a.loc.tsv': tsv({ other: 'Інше' }) });
    old.files.set('.cache/deepl/cache.jsonl', enc('{"k":"1","b":"1","t":"так","n":1,"at":"x"}\n'));
    const o = await loadProject(old);
    for (const f of o.files) {
      f.units = f.units.map((u) => (u.key === 'other' ? { ...editTarget(u, 'Опубліковане'), status: 'inherited' as const, origin: 'base:uk' as const } : editTarget(u, `UK ${u.source}`)));
      await saveWorkFile(old, o.config, f);
    }
    const fs = files({ 'sources/en/lua/ui.lua': UI.replace('Old words', 'New words') });
    const { project, report } = await carryWork(fs, await loadProject(fs), old);
    const got = Object.fromEntries(project.files.flatMap((f) => f.units.map((u) => [u.source, [u.target, u.status]])));
    expect(got).toEqual({
      'Population of': ['UK Population of', 'edited'],
      Other: ['Опубліковане', 'inherited'],
      'People: ': ['UK People: ', 'edited'],
      'New words': ['UK Old words', 'needs-review'],
    });
    expect(report).toEqual({ taken: 3, review: 1, drafts: 1 });
    // A second run changes nothing.
    expect((await carryWork(fs, project, old)).report).toEqual({ taken: 0, review: 0, drafts: 0 });
  });
});
