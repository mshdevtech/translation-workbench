// M9 step 1 acceptance on the installed game and mods, if there are any: every loc table comes back
// byte for byte, and a pack rebuilt from its files is the same file. Packs are only read.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildPack, bytesSource, isLocPath, locToTsv, readPackFile, readPackIndex, tsvToLoc } from '../src/index.ts';

const STEAM = process.env.TW_STEAM_DIR ?? 'C:/Games/Steam';
const MODS = path.join(STEAM, 'steamapps/workshop/content/325610');
const PACKS = [
  path.join(STEAM, 'steamapps/common/Total War Attila/data/local_en.pack'),
  ...['1934544571/1-1212scripts.pack', '2197042366/mk1212_russian.pack', '3514900256/MK1212AD_Ukrainization.pack', '3551440026/MK1212AD_Submods_Ukrainization.pack'].map((p) => path.join(MODS, p)),
];

describe('packs of the installed game and mods', () => {
  for (const file of PACKS) {
    it.skipIf(!fs.existsSync(file))(path.basename(file), async () => {
      const raw = fs.readFileSync(file);
      const src = bytesSource(raw);
      const pack = await readPackIndex(src);
      const files = await Promise.all(pack.files.map(async (f) => ({ ...f, bytes: await readPackFile(src, f) })));
      const changed = files.filter((f) => isLocPath(f.path) && !Buffer.from(tsvToLoc(locToTsv(f.path, f.bytes))).equals(Buffer.from(f.bytes)));
      expect(changed.map((f) => f.path)).toEqual([]);
      expect(Buffer.from(buildPack(pack, files)).equals(raw)).toBe(true);
    }, 60_000);
  }
});
