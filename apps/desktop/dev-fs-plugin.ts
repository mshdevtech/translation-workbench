// Dev only: serves one project folder to the UI over the Vite dev server, so the editor can run
// in a plain browser (for development and automated checks) with the same ProjectFs contract as
// the Tauri commands. Enabled only by `vite --mode web`; never part of a build.
// Root: $TW_DEV_PROJECT, default ../../data. Paths are confined to the root like the Rust side.
import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { loadEnv, type Plugin } from 'vite';

function resolveIn(root: string, rel: string): string {
  if (path.isAbsolute(rel) || /^[A-Za-z]:/.test(rel) || rel.split(/[\\/]/).includes('..')) {
    throw new Error(`path outside the project: ${rel}`);
  }
  return path.join(root, rel);
}

/** GET paths of core's DEEPL_PATHS (POST is only /v2/translate). Kept in sync by hand. */
const DEEPL_GET = /^\/v2\/usage$|^\/v2\/languages\?type=(?:source|target)$|^\/v3\/glossaries$|^\/v3\/glossaries\/[A-Za-z0-9-]+\/entries\?source_lang=[a-z-]+&target_lang=[a-z-]+$/;

let repoRoot = '';
/** Core's GEMINI_PATHS, by method. */
const GEMINI_ALLOWED: Record<string, RegExp> = { GET: /^\/v1beta\/models\?pageSize=1000$/, POST: /^\/v1beta\/models\/[a-z0-9.-]+:generateContent$/ };

type Service = 'DEEPL_API_KEY' | 'GEMINI_API_KEY';
/** Keys saved from Settings in the browser preview: kept in memory only (dev twin of the keychain). */
const savedKeys: Partial<Record<Service, string>> = {};
function keySource(name: Service): { source: string; key: string } | undefined {
  const fromEnv = process.env[name]?.trim();
  if (fromEnv) return { source: 'env', key: fromEnv };
  const saved = savedKeys[name];
  if (saved) return { source: 'keychain', key: saved };
  const fromFile = keyFromFile(name);
  return fromFile ? { source: 'project', key: fromFile } : undefined;
}
function keyFromFile(name: Service): string | undefined {
  try {
    const m = new RegExp(`^${name}=(.+)$`, 'm').exec(fs.readFileSync(path.join(repoRoot, '.env'), 'utf8'));
    return m?.[1]?.trim().replace(/^["']|["']$/g, '') || undefined;
  } catch {
    return undefined;
  }
}

function listIn(base: string): string[] {
  if (!fs.existsSync(base)) return [];
  return (fs.readdirSync(base, { recursive: true, withFileTypes: true }) as fs.Dirent[])
    .filter((e) => e.isFile())
    .map((e) => path.relative(base, path.join(e.parentPath, e.name)).split(path.sep).join('/'))
    .sort();
}

/** Steam's folder: $TW_STEAM_DIR, from the environment or .env.web.local. */
let steamDir = 'C:/Program Files (x86)/Steam';
let steamIsTest = false;

function steamLibraries(): string[] {
  const steam = steamDir;
  let vdf = '';
  try {
    vdf = fs.readFileSync(path.join(steam, 'steamapps/libraryfolders.vdf'), 'utf8');
  } catch {
    /* only the main folder then */
  }
  return [steam, ...[...vdf.matchAll(/"path"\s+"([^"]+)"/g)].map((m) => m[1]!.replaceAll('\\\\', '\\'))];
}

const filesIn = (dir: string): string[] => (fs.existsSync(dir) ? fs.readdirSync(dir).map((f) => path.join(dir, f)).filter((p) => fs.statSync(p).isFile()) : []);
const isPack = (p: string) => /\.pack$/i.test(p);
const readText = (p: string) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '');

/** Dev twins of steam_games and steam_packs in lib.rs. */
function steamGames(): string[] {
  const all = steamLibraries().flatMap((lib) =>
    filesIn(path.join(lib, 'steamapps'))
      .filter((p) => /appmanifest_\d+\.acf$/.test(p))
      .map(readText)
      .filter((m) => filesIn(path.join(lib, 'steamapps/common', /"installdir"\s+"([^"]+)"/.exec(m)?.[1] ?? '?', 'data')).some(isPack)),
  );
  return [...new Set(all)];
}

function steamPacks(appId: string, folder: string) {
  if (!/^\d+$/.test(appId) || /[\\/]|\.\./.test(folder)) throw new Error('not a game');
  const packs = new Map<string, { place: string; size: number; modified: number }>();
  let workshop = '';
  const add = (kind: string, dir: string, files: string[]) => {
    for (const p of files.filter(isPack)) {
      const s = fs.statSync(p);
      const place = `${kind}:${dir}/${path.basename(p)}`;
      packs.set(place, { place, size: s.size, modified: Math.floor(s.mtimeMs / 1000) });
    }
  };
  for (const lib of steamLibraries()) {
    const apps = path.join(lib, 'steamapps');
    workshop ||= readText(path.join(apps, `workshop/appworkshop_${appId}.acf`));
    add('data', folder, filesIn(path.join(apps, 'common', folder, 'data')));
    const content = path.join(apps, 'workshop/content', appId);
    if (fs.existsSync(content)) for (const id of fs.readdirSync(content)) add('workshop', id, filesIn(path.join(content, id)));
  }
  const launcher = filesIn(path.join(process.env.APPDATA ?? '', 'The Creative Assembly/Launcher')).filter((p) => p.endsWith('-moddata.dat')).map(readText);
  return { workshop, launcher, packs: [...packs.values()] };
}

/** Dev twin of find_pack in lib.rs: an installed pack by its place in project.yaml. */
function findPack(place: string): string {
  const [, kind, rest] = /^(workshop|data|file):(.+\.pack)$/i.exec(place) ?? [];
  const candidates: string[] = [];
  if (kind === 'file' && path.isAbsolute(rest!)) candidates.push(rest!);
  else if (rest && !rest.split(/[\\/]/).includes('..')) {
    for (const lib of steamLibraries()) {
      if (kind === 'data') candidates.push(path.join(lib, 'steamapps/common', rest.replace('/', '/data/')));
      const content = path.join(lib, 'steamapps/workshop/content');
      if (kind === 'workshop' && fs.existsSync(content)) candidates.push(...fs.readdirSync(content).map((game) => path.join(content, game, rest)));
    }
  }
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) throw new Error(`pack not found: ${place}`);
  return found;
}

function body(req: IncomingMessage): Promise<Buffer> {
  return new Promise((ok, fail) => {
    const parts: Buffer[] = [];
    req.on('data', (c: Buffer) => parts.push(c));
    req.on('end', () => ok(Buffer.concat(parts)));
    req.on('error', fail);
  });
}

export function devFs(): Plugin {
  let root = '';
  let external = '';
  return {
    name: 'tw-dev-fs',
    apply: 'serve',
    configResolved(config) {
      if (config.mode !== 'web') return;
      // TW_DEV_PROJECT / TW_DEV_NEW_SOURCE from the environment or .env.web.local (git-ignored).
      const env = loadEnv(config.mode, config.root, 'TW_');
      repoRoot = path.resolve(config.root, '../..');
      root = path.resolve(process.env.TW_DEV_PROJECT ?? env.TW_DEV_PROJECT ?? path.join(config.root, '../../data'));
      steamIsTest = Boolean(process.env.TW_STEAM_DIR ?? env.TW_STEAM_DIR);
      steamDir = process.env.TW_STEAM_DIR ?? env.TW_STEAM_DIR ?? steamDir;
      const ext = process.env.TW_DEV_NEW_SOURCE ?? env.TW_DEV_NEW_SOURCE;
      if (ext) external = path.resolve(ext);
    },
    configureServer(server) {
      if (!root) return;
      server.middlewares.use('/__tw', (req: IncomingMessage, res: ServerResponse) => {
        void (async () => {
          try {
            const url = new URL(req.url ?? '/', 'http://localhost');
            const p = url.searchParams.get('path') ?? url.searchParams.get('dir') ?? '';
            // New project (dev twin of create_project): a new or empty folder becomes the root.
            if (url.pathname === '/create' && req.method === 'POST') {
              const dir = path.resolve(p);
              fs.mkdirSync(dir, { recursive: true });
              if (fs.readdirSync(dir).length > 0) throw new Error(`${dir}: the folder is not empty`);
              root = dir;
              res.setHeader('content-type', 'application/json');
              return res.end(JSON.stringify({ root }));
            }
            // A folder to read from (dev twin of open_external), outside the project.
            if (url.pathname === '/ext-open' && req.method === 'POST') {
              const dir = path.resolve(p);
              if (!fs.statSync(dir).isDirectory()) throw new Error(`${dir}: not a folder`);
              external = dir;
              res.setHeader('content-type', 'application/json');
              return res.end(JSON.stringify({ root: external }));
            }
            if (url.pathname === '/steam-games' || url.pathname === '/steam-packs') {
              const found = url.pathname === '/steam-games' ? steamGames() : steamPacks(url.searchParams.get('app') ?? '', url.searchParams.get('folder') ?? '');
              res.setHeader('content-type', 'application/json');
              return res.end(JSON.stringify(found));
            }
            if (url.pathname === '/pack-size') {
              res.setHeader('content-type', 'application/json');
              return res.end(JSON.stringify(fs.statSync(findPack(url.searchParams.get('place') ?? '')).size));
            }
            if (url.pathname === '/pack-read') {
              const num = (k: string) => Number(url.searchParams.get(k));
              const file = await fs.promises.open(findPack(url.searchParams.get('place') ?? ''), 'r');
              try {
                const buffer = Buffer.alloc(num('length'));
                const { bytesRead } = await file.read(buffer, 0, buffer.length, num('offset'));
                return res.end(buffer.subarray(0, bytesRead));
              } finally {
                await file.close();
              }
            }
            // Dev twin of install_mod. Only with TW_STEAM_DIR set, so a check never writes into the real game.
            if (url.pathname === '/install' && req.method === 'POST') {
              if (!steamIsTest) throw new Error('set TW_STEAM_DIR to a test folder to install from the browser');
              const { from, place, known } = JSON.parse((await body(req)).toString('utf8')) as { from: string; place: string; known: [number, number] | null };
              const [, folder, name] = /^data:([^/\\]+)\/([^/\\:]+\.pack)$/i.exec(place) ?? [];
              const data = path.join(steamDir, 'steamapps/common', folder ?? '?', 'data');
              if (!name || folder === '..') throw new Error(`not a data folder: ${place}`);
              if (readText(path.join(data, 'manifest.txt')).toLowerCase().split(/\r?\n/).some((l) => l.split('\t')[0] === name.toLowerCase())) throw new Error(`${name} is part of the game`);
              const target = path.join(data, name);
              const stamp = (): [number, number] => [fs.statSync(target).size, Math.floor(fs.statSync(target).mtimeMs / 1000)];
              const backup = fs.existsSync(target) && stamp().join() !== known?.join() ? `${target}.backup-${Math.floor(Date.now() / 1000)}` : null;
              if (backup) fs.renameSync(target, backup);
              fs.writeFileSync(target, fs.readFileSync(resolveIn(root, from)));
              const [size, modified] = stamp();
              res.setHeader('content-type', 'application/json');
              return res.end(JSON.stringify({ path: target, size, modified, backup }));
            }
            if (url.pathname === '/info') {
              res.setHeader('content-type', 'application/json');
              return res.end(JSON.stringify({ root }));
            }
            if (url.pathname === '/list') {
              res.setHeader('content-type', 'application/json');
              return res.end(JSON.stringify(listIn(resolveIn(root, p))));
            }
            if (url.pathname === '/read') return res.end(fs.readFileSync(resolveIn(root, p)));
            if (url.pathname === '/write' && req.method === 'POST') {
              const full = resolveIn(root, p);
              fs.mkdirSync(path.dirname(full), { recursive: true });
              fs.writeFileSync(`${full}.tmp-dev`, await body(req));
              fs.renameSync(`${full}.tmp-dev`, full);
              return res.end('ok');
            }
            if (url.pathname === '/remove' && req.method === 'POST') {
              fs.rmSync(resolveIn(root, p), { force: true });
              return res.end('ok');
            }
            // The keys from Settings (dev twin of deepl_key_status / _save / _clear, and Gemini's).
            if (url.pathname === '/deepl-key' || url.pathname === '/gemini-key') {
              const name: Service = url.pathname === '/deepl-key' ? 'DEEPL_API_KEY' : 'GEMINI_API_KEY';
              if (req.method === 'POST') {
                const key = (await body(req)).toString('utf8').trim();
                if (!key || /\s/.test(key)) throw new Error('the key must be one word without spaces');
                savedKeys[name] = key;
              } else if (req.method === 'DELETE') delete savedKeys[name];
              const found = keySource(name);
              res.setHeader('content-type', 'application/json');
              return res.end(JSON.stringify({ source: found?.source ?? 'none', hint: found ? found.key.slice(-4) : null }));
            }
            // DeepL (§7), the dev twin of the deepl_request Rust command: same allowed paths, and the
            // key stays on the server side (DEEPL_API_KEY from the environment or the repo's .env).
            if (url.pathname === '/deepl' && req.method === 'POST') {
              const { method, path: apiPath, body: apiBody } = JSON.parse((await body(req)).toString('utf8')) as { method: string; path: string; body?: string };
              const allowed = (method === 'POST' && apiPath === '/v2/translate') || (method === 'GET' && DEEPL_GET.test(apiPath));
              if (!allowed) throw new Error(`DeepL path not allowed: ${method} ${apiPath}`);
              const key = keySource('DEEPL_API_KEY')?.key;
              if (!key) throw new Error('no DeepL key: set DEEPL_API_KEY in the environment or in .env');
              const host = key.endsWith(':fx') ? 'https://api-free.deepl.com' : 'https://api.deepl.com';
              const r = await fetch(host + apiPath, {
                method,
                headers: { Authorization: `DeepL-Auth-Key ${key}`, ...(apiBody ? { 'Content-Type': 'application/json' } : {}) },
                ...(apiBody ? { body: apiBody } : {}),
              });
              res.setHeader('content-type', 'application/json');
              return res.end(JSON.stringify({ status: r.status, body: await r.text() }));
            }
            // Gemini (§8), the dev twin of gemini_request.
            if (url.pathname === '/gemini' && req.method === 'POST') {
              const { method, path: apiPath, body: apiBody } = JSON.parse((await body(req)).toString('utf8')) as { method: string; path: string; body?: string };
              if (!GEMINI_ALLOWED[method]?.test(apiPath)) throw new Error(`Gemini path not allowed: ${method} ${apiPath}`);
              const key = keySource('GEMINI_API_KEY')?.key;
              if (!key) throw new Error('no Gemini key: add it in Settings, or set GEMINI_API_KEY');
              const r = await fetch(`https://generativelanguage.googleapis.com${apiPath}`, {
                method,
                headers: { 'x-goog-api-key': key, ...(apiBody ? { 'Content-Type': 'application/json' } : {}) },
                ...(apiBody ? { body: apiBody } : {}),
              });
              res.setHeader('content-type', 'application/json');
              return res.end(JSON.stringify({ status: r.status, body: await r.text() }));
            }
            // A new source version to update from (read-only), the dev twin of open_external.
            if (url.pathname === '/ext-info') {
              res.setHeader('content-type', 'application/json');
              return res.end(JSON.stringify({ root: external || null }));
            }
            if (url.pathname === '/ext-list' && external) {
              res.setHeader('content-type', 'application/json');
              return res.end(JSON.stringify(listIn(resolveIn(external, p))));
            }
            if (url.pathname === '/ext-read' && external) return res.end(fs.readFileSync(resolveIn(external, p)));
            res.statusCode = 404;
            res.end('not found');
          } catch (e) {
            res.statusCode = 400;
            res.end((e as Error).message);
          }
        })();
      });
      server.config.logger.info(`  tw dev project: ${root}`);
    },
  };
}
