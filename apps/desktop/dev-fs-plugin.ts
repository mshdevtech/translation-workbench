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

function listIn(base: string): string[] {
  if (!fs.existsSync(base)) return [];
  return (fs.readdirSync(base, { recursive: true, withFileTypes: true }) as fs.Dirent[])
    .filter((e) => e.isFile())
    .map((e) => path.relative(base, path.join(e.parentPath, e.name)).split(path.sep).join('/'))
    .sort();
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
  return {
    name: 'tw-dev-fs',
    apply: 'serve',
    configResolved(config) {
      if (config.mode !== 'web') return;
      // TW_DEV_PROJECT from the environment or from .env.web.local (git-ignored).
      const fromFile = loadEnv(config.mode, config.root, 'TW_').TW_DEV_PROJECT;
      root = path.resolve(process.env.TW_DEV_PROJECT ?? fromFile ?? path.join(config.root, '../../data'));
    },
    configureServer(server) {
      if (!root) return;
      server.middlewares.use('/__tw', (req: IncomingMessage, res: ServerResponse) => {
        void (async () => {
          try {
            const url = new URL(req.url ?? '/', 'http://localhost');
            const p = url.searchParams.get('path') ?? url.searchParams.get('dir') ?? '';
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
