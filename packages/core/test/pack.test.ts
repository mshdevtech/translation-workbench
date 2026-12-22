// SPEC §5, "Packs and binary loc tables" (M9): round trips on made-up packs. The real packs are
// checked in pack.corpus.test.ts.
import { describe, expect, it } from 'vitest';
import {
  buildPack,
  bytesSource,
  type ByteSource,
  isLocPath,
  locToTsv,
  messageOf,
  type PackFileData,
  readLoc,
  readPackFile,
  readPackIndex,
  tsvToLoc,
  twLocTsv,
  writeLoc,
} from '../src/index.ts';

const enc = (s: string) => new TextEncoder().encode(s);
const same = (a: Uint8Array, b: Uint8Array) => Buffer.from(a).equals(Buffer.from(b));

/** A loc table written by hand, so the reader is not tested only against our own writer. */
function rawLoc(rows: [string, string, number][]): Uint8Array {
  const parts: Buffer[] = [Buffer.from([0xff, 0xfe, 0x4c, 0x4f, 0x43, 0, 1, 0, 0, 0, rows.length, 0, 0, 0])];
  for (const [key, text, flag] of rows) {
    for (const s of [key, text]) {
      const len = Buffer.alloc(2);
      len.writeUInt16LE(s.length);
      parts.push(len, Buffer.from(s, 'utf16le'));
    }
    parts.push(Buffer.from([flag]));
  }
  return Buffer.concat(parts);
}

/** A PFH4 pack written by hand. */
function rawPack(files: [string, Uint8Array][], o: { magic?: string; flags?: number; deps?: string[] } = {}): Uint8Array {
  const u32 = (n: number) => {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(n);
    return b;
  };
  const deps = Buffer.from((o.deps ?? []).map((d) => `${d}\0`).join(''));
  const stamp = ((o.flags ?? 3) & 0x40) !== 0 ? [u32(77)] : [];
  const index = Buffer.concat(files.flatMap(([p, b]) => [u32(b.length), ...stamp, Buffer.from(`${p}\0`)]));
  return Buffer.concat([
    Buffer.from(o.magic ?? 'PFH4'), u32(o.flags ?? 3), u32(o.deps?.length ?? 0), u32(deps.length), u32(files.length), u32(index.length), u32(1234),
    deps, index, ...files.map(([, b]) => b),
  ]);
}

async function codeOf(fn: () => unknown): Promise<string | undefined> {
  try {
    await fn();
  } catch (e) {
    return messageOf(e).code;
  }
  return undefined;
}

const LOC = rawLoc([
  ['a_key', 'Hello [[col:red]]world[[/col]]', 1],
  ['b_key', '', 0],
  ['c_key', 'Рядок\n\nдругий\tтаб', 1],
  ['d_key', 'Team:\\\n\\\nEnd', 1],
  ['e_key', 'a literal \\n stays', 0],
]);

describe('binary loc tables', () => {
  it('reads rows in the form the TSV files have', () => {
    expect(readLoc(LOC)).toEqual([
      { key: 'a_key', text: 'Hello [[col:red]]world[[/col]]', extra: { tooltip: 'true' } },
      { key: 'b_key', text: '', extra: { tooltip: 'false' } },
      { key: 'c_key', text: 'Рядок\\\\n\\\\nдругий\\\\tтаб', extra: { tooltip: 'true' } },
      { key: 'd_key', text: 'Team:\\\\\\n\\\\\\nEnd', extra: { tooltip: 'true' } },
      { key: 'e_key', text: 'a literal \\n stays', extra: { tooltip: 'false' } },
    ]);
  });

  it('round trips: binary, rows and TSV', () => {
    expect(same(writeLoc(readLoc(LOC)), LOC)).toBe(true);
    const tsv = locToTsv('text/db/sample.loc', LOC);
    expect(new TextDecoder().decode(tsv).split('\n').slice(0, 2)).toEqual(['key\ttext\ttooltip', '#Loc;1;text/db/sample.loc\t\t']);
    expect(twLocTsv.read(tsv).rows).toEqual(readLoc(LOC));
    expect(same(tsvToLoc(tsv), LOC)).toBe(true);
    expect(same(writeLoc([]), rawLoc([]))).toBe(true);
  });

  it('refuses what it cannot keep', async () => {
    expect(await codeOf(() => readLoc(enc('key\ttext\n')))).toBe('format.notLoc');
    expect(await codeOf(() => readLoc(LOC.subarray(0, LOC.length - 3)))).toBe('format.cutShort');
    expect(await codeOf(() => readLoc(Buffer.concat([LOC, Buffer.from([0])])))).toBe('format.locExtraBytes');
    expect(await codeOf(() => readLoc(rawLoc([['k', 'two \\\\n back', 1]])))).toBe('format.locEscape');
    expect(await codeOf(() => readLoc(rawLoc([['k', 't', 2]])))).toBe('format.locFlag');
    expect(await codeOf(() => writeLoc([{ key: 'k', text: 'x'.repeat(65_536), extra: { tooltip: 'true' } }]))).toBe('format.locTooLong');
    expect(await codeOf(() => writeLoc([{ key: 'k', text: 'x', extra: { tooltip: 'yes' } }]))).toBe('format.locFlag');
  });

  it('knows loc paths', () => {
    expect(isLocPath('text\\db\\Names.LOC')).toBe(true);
    expect(isLocPath('text/db/names.loc.tsv')).toBe(false);
  });
});

describe('packs', () => {
  const files: [string, Uint8Array][] = [
    ['campaigns\\main\\a.lua', enc('x = 1')],
    ['font\\la_gioconda.cuf', new Uint8Array([0, 1, 2, 255])],
    ['text\\db\\sample.loc', LOC],
    ['ui\\empty.png', new Uint8Array(0)],
  ];
  const load = async (raw: Uint8Array) => {
    const src = bytesSource(raw);
    const pack = await readPackIndex(src);
    const data: PackFileData[] = [];
    for (const f of pack.files) data.push({ path: f.path, bytes: await readPackFile(src, f), timestamp: f.timestamp });
    return { pack, data };
  };

  it('reads the index and the files', async () => {
    const { pack, data } = await load(rawPack(files, { deps: ['base.pack', 'other.pack'] }));
    expect(pack.type).toBe('mod');
    expect(pack.dependencies).toEqual(['base.pack', 'other.pack']);
    expect(data.map((f) => [f.path, f.bytes.length])).toEqual(files.map(([p, b]) => [p.replaceAll('\\', '/'), b.length]));
    expect(same(data[2]!.bytes, LOC)).toBe(true);
  });

  it('rebuilds the same bytes, also with file dates in the index', async () => {
    for (const o of [{}, { deps: ['base.pack'] }, { flags: 0x43 }, { flags: 1 }]) {
      const raw = rawPack(files, o);
      const { pack, data } = await load(raw);
      expect(same(buildPack(pack, data), raw)).toBe(true);
    }
  });

  it('builds a new pack sorted by lower-case path, whatever the input order', async () => {
    const out = buildPack({ dependencies: [], timestamp: 5 }, [
      { path: 'text/db/b.loc', bytes: LOC },
      { path: 'Text/db/A.loc', bytes: enc('A') },
      { path: 'campaigns/x.lua', bytes: enc('B') },
    ]);
    const { pack, data } = await load(out);
    expect([pack.type, pack.timestamp]).toEqual(['mod', 5]);
    expect(data.map((f) => f.path)).toEqual(['campaigns/x.lua', 'Text/db/A.loc', 'text/db/b.loc']);
    expect(same(data[2]!.bytes, LOC)).toBe(true);
  });

  it('does not read the files to get the index', async () => {
    const raw = rawPack([...files, ['zz\\big.bin', new Uint8Array(500_000)]]);
    let read = 0;
    const src: ByteSource = {
      size: raw.length,
      read: async (offset, length) => {
        read += length;
        return raw.subarray(offset, offset + length);
      },
    };
    await readPackIndex(src);
    expect(read).toBeLessThan(1000);
  });

  it('refuses packs it cannot read or write', async () => {
    const idx = (raw: Uint8Array) => codeOf(() => readPackIndex(bytesSource(raw)));
    expect(await idx(enc('not a pack, but long enough for a header'))).toBe('pack.notPack');
    expect(await idx(new Uint8Array(3))).toBe('pack.notPack');
    expect(await idx(rawPack(files, { magic: 'PFH5' }))).toBe('pack.version');
    for (const flags of [0x13, 0x83, 0x103]) expect(await idx(rawPack(files, { flags }))).toBe('pack.encrypted');
    const raw = rawPack(files);
    expect(await idx(raw.subarray(0, raw.length - 1))).toBe('pack.damaged');
    expect(await idx(raw.subarray(0, 60))).toBe('pack.damaged');
    const twice = ['text/db/a.loc', 'text/DB/a.loc'].map((path) => ({ path, bytes: LOC }));
    expect(await codeOf(() => buildPack({ dependencies: [], timestamp: 0 }, twice))).toBe('pack.samePath');
    expect(await codeOf(() => buildPack({ dependencies: [], timestamp: 0 }, [{ path: '', bytes: LOC }]))).toBe('pack.path');
  });
});
