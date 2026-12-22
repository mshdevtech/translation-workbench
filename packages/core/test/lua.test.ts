// M6: the `lua` adapter (SPEC §5). Written before the adapter (CLAUDE.md): round trips first, then
// which strings become rows and how they are keyed (owner decisions, DECISIONS 2026-12-14).
import { describe, expect, it } from 'vitest';
import { luaAdapter } from '../src/index.ts';

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);
const rowsOf = (s: string) => luaAdapter.read(enc(s)).rows.map((r) => [r.key, r.text]);
const roundTrip = (s: string) => {
  const { envelope, rows } = luaAdapter.read(enc(s));
  return dec(luaAdapter.write(envelope, rows));
};

const ACHIEVEMENT = [
  '-----------------------------------------------------------------',
  '-- 	MEDIEVAL KINGDOMS 1212 - IRONMAN: ACHIEVEMENT - AN EARLY UNION',
  '-----------------------------------------------------------------',
  '',
  'local achievement = {};',
  '',
  'achievement.name = "An Early Union";',
  'achievement.description = "As the Kingdom of Poland, have the Grand Duchy of Lithuania as a vassal.";',
  'achievement.manual = false; -- Is unlocked during achievement turn start check.',
  'achievement.requiredfactions = {"mk_fact_lesserpoland"}; -- The player must be one of these factions.',
  'achievement.unlocktime = "";',
  '',
  'return achievement;',
  '',
].join('\r\n');

const LISTS = `--[[ Localisation in these lists may turn into question marks. ]]--
REGIONS_NAMES_LOCALISATION = {
	att_reg_aegyptus_alexandria = "Alexandria",
	["att_reg_africa_carthago"] = "Tunis",
	att_reg_arabia_mahdiya = "Al-Mahdiya",
};
POP_CLASSES = {"noble", "burgher", "peasant", "mk_class_hidden"};
UNIT_INFO = {
	mk_unit_spearmen = {name = "Spearmen", text = "Cheap and steady.", icon = "ui/units/spear.png", [2] = "Second"},
};
`;

const CODE = `function Byzantium_Reconquest_Check(context)
	local faction = context:faction();
	if faction:name() == "mk_fact_byzantium" and mode ~= "Some Mode" then
		local conditionstring = "Conditions:\\n\\n([[rgba:8:201:27:150]]Y[[/rgba]]) - Is the Byzantine Empire.\\n";
		conditionstring = conditionstring.."([[rgba:8:201:27:150]]Y[[/rgba]]) - Own the region of "..REGIONS["x"]..".\\n";
		cm:apply_effect_bundle("mk_bundle_reconquest", faction:name(), 0);
		ShowMessage("A message with spaces", 'it\\'s quoted');
		Log("FactionTurnStart");
		local t = {["Key With Spaces"] = 1};
		core:add_listener("X", "FactionTurnStart", true, function(c) out("Inside a listener") end, true);
		for i = 1, 2 do
			if x then
				break;
			end
		end
	end
end

function MOD:Banner()
	return "Banner text";
end

local title = [[Long string text]];
local other = [==[Level two ]] still inside]==];
`;

describe('lua: round trip (§5: untouched files are byte-identical)', () => {
  it('writes every fixture back byte for byte, CRLF and LF, comments and code kept', () => {
    for (const s of [ACHIEVEMENT, LISTS, CODE, ACHIEVEMENT.replace(/\r\n/g, '\n'), '', '-- only a comment\r\n', 'x = 1']) expect(roundTrip(s)).toBe(s);
  });

  it('reads Lua 5.1 code that ends a block with "break;"', () => {
    expect(() => luaAdapter.read(enc('for i = 1, 2 do\n  if i then break; end\nend\n'))).not.toThrow();
  });

  it('keeps a broken escape such as "\\п" (a Cyrillic letter after the backslash) as text, so QA can flag it', () => {
    const s = 'x = {text = "Недоступно:\\пАннексування"}\n';
    expect(rowsOf(s)).toEqual([['x.text', 'Недоступно:\\пАннексування']]);
    expect(roundTrip(s)).toBe(s);
  });
});

describe('lua: which strings are rows, and their keys', () => {
  it('table values get their path; code names, empty strings and lists of code names do not', () => {
    expect(rowsOf(ACHIEVEMENT)).toEqual([
      ['achievement.name', 'An Early Union'],
      ['achievement.description', 'As the Kingdom of Poland, have the Grand Duchy of Lithuania as a vassal.'],
    ]);
  });

  it('localisation tables: fields, string keys, nested tables, list items (lowercase words too), index keys', () => {
    expect(rowsOf(LISTS)).toEqual([
      ['REGIONS_NAMES_LOCALISATION.att_reg_aegyptus_alexandria', 'Alexandria'],
      ['REGIONS_NAMES_LOCALISATION.att_reg_africa_carthago', 'Tunis'],
      ['REGIONS_NAMES_LOCALISATION.att_reg_arabia_mahdiya', 'Al-Mahdiya'],
      ['POP_CLASSES[1]', 'noble'],
      ['POP_CLASSES[2]', 'burgher'],
      ['POP_CLASSES[3]', 'peasant'],
      ['UNIT_INFO.mk_unit_spearmen.name', 'Spearmen'],
      ['UNIT_INFO.mk_unit_spearmen.text', 'Cheap and steady.'],
      ['UNIT_INFO.mk_unit_spearmen[2]', 'Second'],
    ]);
  });

  it('strings in code: function name and order; never keys, comparisons, code names or one-word arguments', () => {
    expect(rowsOf(CODE)).toEqual([
      ['Byzantium_Reconquest_Check#1', 'Conditions:\\n\\n([[rgba:8:201:27:150]]Y[[/rgba]]) - Is the Byzantine Empire.\\n'],
      ['Byzantium_Reconquest_Check#2', '([[rgba:8:201:27:150]]Y[[/rgba]]) - Own the region of '],
      ['Byzantium_Reconquest_Check#3', 'A message with spaces'],
      ['Byzantium_Reconquest_Check#4', "it\\'s quoted"],
      ['Byzantium_Reconquest_Check#5', 'Inside a listener'],
      ['MOD:Banner#1', 'Banner text'],
      ['main#1', 'Long string text'],
      ['main#2', 'Level two ]] still inside'],
    ]);
  });

  it('never takes interface element names from a table passed to a function; text in it stays', () => {
    const code = [
      'function ChangeCampaignMenu()',
      '  local a = find_uicomponent_by_table(m_root, {"sp_grand_campaign", "docker", "details_panel", "maps", "frame"});',
      '  local b = Find_Path(root, {"layout", "hud_center_docker"});',
      '  show({"Victory", "A message with spaces", "Перемога"});',
      'end',
      'NAMES = {"noble", "burgher"};',
    ].join('\n');
    expect(rowsOf(code)).toEqual([
      ['ChangeCampaignMenu#1', 'Victory'],
      ['ChangeCampaignMenu#2', 'A message with spaces'],
      ['ChangeCampaignMenu#3', 'Перемога'],
      ['NAMES[1]', 'noble'],
      ['NAMES[2]', 'burgher'],
    ]);
  });

  it('finds text that looks like a code name, numbered apart so older keys keep their numbers', () => {
    const code = 'function F(u)\n u:SetStateText("Faction");\n Log("Faction");\n local s = "[[/rgba]]\\n\\nEffects:"..x.."two words"..".lua";\nend\nT = { county = "County/Duchy", icon = "ui/icon" };';
    expect(rowsOf(code)).toEqual([
      ['F+#1', 'Faction'],
      ['F+#2', '[[/rgba]]\\n\\nEffects:'],
      ['F#1', 'two words'],
      ['T.county', 'County/Duchy'],
    ]);
  });

  it('gives a repeated path a numbered key', () => {
    expect(rowsOf('a.name = "One";\nif x then a.name = "Two"; end\n')).toEqual([
      ['a.name', 'One'],
      ['a.name#2', 'Two'],
    ]);
  });

  it('keeps keys when code without strings changes around them', () => {
    const before = rowsOf(CODE).map(([k]) => k);
    const after = rowsOf(CODE.replace('local faction = context:faction();', 'local faction = context:faction();\n\tlocal n = 1 + 2;\n\tprint(n);')).map(([k]) => k);
    expect(after).toEqual(before);
  });
});

describe('lua: writing translations back by byte offsets', () => {
  it('replaces only the text inside the quotes, and escapes a quote that would end the string', () => {
    const { envelope, rows } = luaAdapter.read(enc(ACHIEVEMENT));
    const out = dec(
      luaAdapter.write(
        envelope,
        rows.map((r) => (r.key === 'achievement.name' ? { ...r, text: 'Рання "унія"' } : r)),
      ),
    );
    expect(out).toBe(ACHIEVEMENT.replace('"An Early Union"', '"Рання \\"унія\\""'));
    expect(luaAdapter.read(enc(out)).rows[0]).toMatchObject({ key: 'achievement.name', text: 'Рання \\"унія\\"' });
  });

  it('keeps an escaped quote as it is, and escapes a bare one in a single-quoted string', () => {
    const s = "x = {a = 'Don\\'t', b = 'Plain text'}\n";
    const { envelope, rows } = luaAdapter.read(enc(s));
    const out = dec(luaAdapter.write(envelope, rows.map((r) => ({ ...r, text: r.key === 'x.b' ? "It's new" : r.text }))));
    expect(out).toBe("x = {a = 'Don\\'t', b = 'It\\'s new'}\n");
  });

  it('refuses a translation that cannot be stored: a line break, or the closing bracket of a long string', () => {
    const { envelope, rows } = luaAdapter.read(enc('x = {a = "Text here"}\ny = [[Long text]]\n'));
    expect(() => luaAdapter.write(envelope, rows.map((r) => (r.key === 'x.a' ? { ...r, text: 'two\nlines' } : r)))).toThrow(/line break/);
    expect(() => luaAdapter.write(envelope, rows.map((r) => (r.key === 'main#1' ? { ...r, text: 'ends ]] early' } : r)))).toThrow(/long string/);
  });

  it('detects .lua files', () => {
    expect(luaAdapter.detect('campaigns/main_attila/x.lua')).toBe(true);
    expect(luaAdapter.detect('text/db/x.loc.tsv')).toBe(false);
  });
});
