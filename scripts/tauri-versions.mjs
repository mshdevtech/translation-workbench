// Tauri CLI refuses to build when an npm package and its Rust crate differ in major.minor.
// Usage:
//   node scripts/tauri-versions.mjs check   # compares node_modules with Cargo.lock, exit 1 on mismatch
//   node scripts/tauri-versions.mjs print   # prints "pkg@~X.Y.0 ..." to align the npm side with Cargo.lock
import { readFileSync, existsSync } from 'node:fs';

const desktop = 'apps/desktop';
const lock = readFileSync(`${desktop}/src-tauri/Cargo.lock`, 'utf8');
const crates = new Map();
for (const m of lock.matchAll(/\[\[package\]\]\r?\nname = "([^"]+)"\r?\nversion = "([^"]+)"/g)) crates.set(m[1], m[2]);

const pkg = JSON.parse(readFileSync(`${desktop}/package.json`, 'utf8'));
const deps = { ...pkg.dependencies, ...pkg.devDependencies };
const mm = (v) => v.split('.').slice(0, 2).join('.');
const crateFor = (name) => {
  if (name === '@tauri-apps/api') return 'tauri';
  if (name === '@tauri-apps/cli') return 'tauri';
  const p = name.match(/^@tauri-apps\/plugin-(.+)$/);
  return p ? `tauri-plugin-${p[1]}` : null;
};

const mode = process.argv[2] ?? 'check';
const wanted = [];
let bad = 0;
for (const name of Object.keys(deps).filter((n) => n.startsWith('@tauri-apps/'))) {
  const crate = crateFor(name);
  const rust = crate && crates.get(crate);
  if (!rust) { console.log(`skip ${name}: no crate ${crate} in Cargo.lock`); continue; }
  wanted.push(`${name}@~${mm(rust)}.0`);
  if (mode !== 'check') continue;
  const f = `${desktop}/node_modules/${name}/package.json`;
  if (!existsSync(f)) { console.log(`missing ${f}`); bad++; continue; }
  const npm = JSON.parse(readFileSync(f, 'utf8')).version;
  const ok = mm(npm) === mm(rust);
  console.log(`${ok ? 'ok      ' : 'MISMATCH'} ${name} ${npm}  vs  ${crate} ${rust}`);
  if (!ok) bad++;
}
if (mode === 'print') console.log(wanted.join(' '));
if (bad) { console.error('\nUpdate the npm and Rust sides together (see scripts/tauri-versions.mjs print).'); process.exit(1); }
