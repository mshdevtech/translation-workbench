import { describe, expect, it } from 'vitest';
import { checkUnit, editTarget, issueMarks, linkedRows, linkKey, loadProject, luaUse, projectQaContext } from '../src/index.ts';
import { MemFs } from './fs-helpers.ts';

const enc = (s: string) => new TextEncoder().encode(s);
const loc = (rows: [string, string][]) => `key\ttext\ttooltip\n#Loc;1;text/db/a.loc\t\t\n${rows.map(([k, t]) => `${k}\t${t}\ttrue`).join('\n')}\n`;

const LISTS = 'REGIONS = { ["att_reg_leon"] = "Leon", ["att_reg_rome"] = "Rome" };\nUI = { ["crusade_title_prefix"] = "Crusade for", ["other"] = "Not searched for" };';
const UI = `
function Open(uic)
  local text = uic:GetStateText();
  if string.find(text, UI["crusade_title_prefix"]) then uic:SetStateText(UI["other"]) end
  if string.find(uic:GetStateText(), REGIONS[SELECTED]) then uic:SetTooltipText(REGIONS[SELECTED]) end
  if string.find(context.string, "button name") then return end
end`;

async function project() {
  const fs = new MemFs({
    'project.yaml': 'game: t\nlanguages: { source: en, reference: [], target: uk }\nfolders:\n  - { path: scripts, adapter: lua }\n  - { path: text, adapter: tw-loc-tsv }\nempty_policy: fill-source\n',
    'sources/en/scripts/lists.lua': LISTS,
    'sources/en/scripts/ui.lua': UI,
    'sources/en/text/db/a.loc.tsv': loc([
      ['missions_title_1', 'Crusade for Cairo'],
      ['missions_title_2', 'A Crusade for Cairo'],
      ['regions_onscreen_att_reg_leon', 'Leon'],
      ['regions_battle_name_att_reg_leon', 'Leon'],
      ['names_1', 'Leon'],
      ['text_1', 'Rome was not built in a day.'],
    ]),
  });
  const p = await loadProject(fs);
  const unit = (key: string) => p.files.flatMap((f) => f.units).find((u) => u.key.includes(key))!;
  const set = (key: string, target: string) => Object.assign(unit(key), editTarget(unit(key), target));
  return { p, unit, set };
}

describe('texts a script searches for on the screen', () => {
  it('finds them through variables and tables, and only for text read from the screen', () => {
    const use = luaUse([{ path: 'l', bytes: enc(LISTS) }, { path: 'u', bytes: enc(UI) }])!;
    const at = (path: string, s: string) => [...use.get(path)!.sought].map((o) => /^"(.*?)"/.exec(s.slice(o))![1]).sort();
    expect(at('l', LISTS)).toEqual(['Crusade for', 'Leon', 'Rome']);
    expect(at('u', UI)).toEqual([]);
  });

  it('links the row with the same id, or texts that start with a phrase', async () => {
    const { p } = await project();
    expect([...linkedRows(p.files).values()].map((r) => r.unit.key).sort()).toEqual(['missions_title_1', 'regions_onscreen_att_reg_leon']);
  });

  it('warns while the translations differ, also after the text in the script changed', async () => {
    const { p, unit, set } = await project();
    const ctx = projectQaContext(p);
    const found = (key: string) => checkUnit(unit(key), ctx).filter((i) => i.rule === 'script-text').map((i) => i.params);
    expect(ctx.links!.get(linkKey(unit('title_1')))!.texts).toHaveLength(1);
    set('title_1', 'Хрестовий похід на Каїр');
    // The script's text is not translated yet, so the mod has the original.
    expect(found('title_1')).toEqual([{ text: 'Crusade for', expected: 'Crusade for' }]);
    set('title_prefix', 'Хрестовий похід на');
    expect(found('title_1')).toEqual([]);
    set('title_prefix', 'Похід за');
    expect(found('title_1')).toEqual([{ text: 'Crusade for', expected: 'Похід за' }]);
    expect(issueMarks(unit('title_1'), checkUnit(unit('title_1'), ctx)).source).toMatchObject([{ start: 0, end: 11 }]);
    set('names_1', 'Лев');
    expect(found('names_1')).toEqual([]);
  });
});
