import { describe, expect, it } from 'vitest';
import { editTarget, exportFile, exportOptions, exportProject, loadProject, setStatus } from '../src/index.ts';
import { MemFs } from './fs-helpers.ts';

const loc = (rows: string[], eol = '\n') =>
  ['key\ttext\ttooltip', '#Loc;1;text/db/a.loc\t\t', ...rows].join(eol) + eol;

const yaml = (policy: string) => `
game: test
languages: { source: en, reference: [{ id: ru, lang: ru }], target: uk }
folders: [{ path: text, adapter: tw-loc-tsv }]
empty_policy: ${policy}
`;

const SOURCE_A = loc(['a1\tApple\ttrue', 'a2\tAnt\tfalse', 'a3\tAxe\ttrue'], '\r\n');

function fs(policy = 'fill-source') {
  return new MemFs({
    'project.yaml': yaml(policy),
    'sources/en/text/db/a.loc.tsv': SOURCE_A,
    'sources/en/text/db/b.loc.tsv': loc(['b1\tBee\ttrue']),
    'refs/ru/text/db/a.loc.tsv': loc(['a1\tЯблоко\ttrue', 'a2\t\ttrue']),
  });
}

describe('exportFile', () => {
  it('writes an untouched file byte-identical to its source (fill-source)', async () => {
    const p = await loadProject(fs());
    expect(new TextDecoder().decode(exportFile(p.files[0]!, exportOptions(p.config)))).toBe(SOURCE_A);
  });

  it('writes the target of translated rows only, keeping order, tooltip and line endings', async () => {
    const p = await loadProject(fs());
    const f = p.files[0]!;
    f.units[1] = editTarget(f.units[1]!, 'Мураха');
    const out = new TextDecoder().decode(exportFile(f, exportOptions(p.config)));
    expect(out).toBe(loc(['a1\tApple\ttrue', 'a2\tМураха\tfalse', 'a3\tAxe\ttrue'], '\r\n'));
  });

  it('uses status, not text equality: a translated row equal to its source stays', async () => {
    const p = await loadProject(fs('keep-empty'));
    const f = p.files[0]!;
    f.units[0] = setStatus(editTarget(f.units[0]!, 'Apple'), 'reviewed');
    const out = new TextDecoder().decode(exportFile(f, exportOptions(p.config)));
    expect(out).toBe(loc(['a1\tApple\ttrue', 'a2\t\tfalse', 'a3\t\ttrue'], '\r\n'));
  });

  it('fill-reference falls back to the source where the reference has no text', async () => {
    const p = await loadProject(fs('fill-reference'));
    const out = new TextDecoder().decode(exportFile(p.files[0]!, exportOptions(p.config)));
    expect(out).toBe(loc(['a1\tЯблоко\ttrue', 'a2\tAnt\tfalse', 'a3\tAxe\ttrue'], '\r\n'));
  });
});

describe('exportProject', () => {
  it('writes every file under export/ at its source path and counts rows', async () => {
    const m = fs();
    const p = await loadProject(m);
    p.files[0]!.units[0] = editTarget(p.files[0]!.units[0]!, 'Яблуко');
    const s = await exportProject(m, p);
    expect(s).toEqual({
      files: 2,
      translated: 1,
      fallback: 3,
      written: ['export/text/db/a.loc.tsv', 'export/text/db/b.loc.tsv'],
    });
    expect(m.text('export/text/db/b.loc.tsv')).toBe(m.text('sources/en/text/db/b.loc.tsv'));
  });
});
