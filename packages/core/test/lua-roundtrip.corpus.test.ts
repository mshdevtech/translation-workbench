// M6 acceptance for the lua adapter (SPEC §11: "each new adapter passes the round-trip test"): every
// .lua file under data/ (sources, references, bases, versions) is read and written back byte for
// byte. Also reports how the rows of the English source and the Ukrainian base pair up by key.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { luaAdapter } from '../src/index.ts';
import { DATA_DIR, walk } from './corpus.ts';

const hasLua = fs.existsSync(path.join(DATA_DIR, 'sources'));
const luaFiles = hasLua
  ? ['sources', 'refs', 'bases', 'versions'].flatMap((d) => (fs.existsSync(path.join(DATA_DIR, d)) ? walk(path.join(DATA_DIR, d)).filter((f) => f.endsWith('.lua')) : []))
  : [];

describe.skipIf(luaFiles.length === 0)('lua round trip on data/', { timeout: 300_000 }, () => {
  it('reads and writes every Lua file byte for byte', () => {
    let rows = 0;
    const failed: string[] = [];
    for (const f of luaFiles) {
      const bytes = new Uint8Array(fs.readFileSync(f));
      try {
        const { envelope, rows: r } = luaAdapter.read(bytes);
        rows += r.length;
        const out = luaAdapter.write(envelope, r);
        if (Buffer.compare(Buffer.from(out), Buffer.from(bytes)) !== 0) failed.push(`${path.relative(DATA_DIR, f)}: bytes differ`);
        // Writing every row back with its own text must also be identical (the export path).
        const again = luaAdapter.write(envelope, r.map((x) => ({ ...x })));
        if (Buffer.compare(Buffer.from(again), Buffer.from(bytes)) !== 0) failed.push(`${path.relative(DATA_DIR, f)}: rewrite differs`);
      } catch (e) {
        failed.push(`${path.relative(DATA_DIR, f)}: ${(e as Error).message}`);
      }
    }
    console.log(`lua round trip: ${luaFiles.length} files, ${rows} rows`);
    expect(failed).toEqual([]);
  });

  it('pairs the English source and the Ukrainian base by key', () => {
    const base = path.join(DATA_DIR, 'bases/uk');
    if (!fs.existsSync(base)) return;
    let files = 0, enRows = 0, both = 0, translated = 0, onlyBase = 0;
    for (const f of walk(base).filter((x) => x.endsWith('.lua'))) {
      const rel = path.relative(base, f);
      const en = path.join(DATA_DIR, 'sources/en', rel);
      if (!fs.existsSync(en)) continue;
      files++;
      const e = new Map(luaAdapter.read(new Uint8Array(fs.readFileSync(en))).rows.map((r) => [r.key, r.text]));
      const u = luaAdapter.read(new Uint8Array(fs.readFileSync(f))).rows;
      enRows += e.size;
      for (const r of u) {
        if (!e.has(r.key)) onlyBase++;
        else {
          both++;
          if (e.get(r.key) !== r.text) translated++;
        }
      }
    }
    console.log(`lua pairing: ${files} files, ${enRows} English rows, ${both} keys in both, ${translated} of them translated, ${onlyBase} base-only keys`);
    expect(both).toBeGreaterThan(0);
  });
});
