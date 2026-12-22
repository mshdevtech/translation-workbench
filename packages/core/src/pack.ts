// Total War packs, SPEC §5 "Packs and binary loc tables" (M9).
//
// Layout of PFH4 (little-endian): magic, flags (the low 4 bits are the pack type), number and size
// of the dependencies, number of files and size of the index, a date; then the dependencies
// (zero-ended names), the index (size, a date if flag 0x40 is set, zero-ended path) and the files'
// bytes in index order. A pack may hold gigabytes, so it is read in ranges.
import { CoreError } from './messages.ts';

/** Reads a range of a file. The shell implements it; `bytesSource` does it for bytes in memory. */
export interface ByteSource {
  readonly size: number;
  read(offset: number, length: number): Promise<Uint8Array>;
}

export const bytesSource = (bytes: Uint8Array): ByteSource => ({
  size: bytes.length,
  read: async (offset, length) => bytes.subarray(offset, offset + length),
});

export const PACK_TYPES = ['boot', 'release', 'patch', 'mod', 'movie'] as const;
export type PackType = (typeof PACK_TYPES)[number];

export interface PackFile {
  /** Path in the pack with '/' separators, in its own letter case. */
  path: string;
  offset: number;
  size: number;
  /** Only in packs that keep a date per file. */
  timestamp: number | undefined;
}

export interface PackHeader {
  /** Default `mod`. */
  type?: PackType;
  /** The header's flags without the type. Default 0. */
  flags?: number;
  dependencies: string[];
  /** Date in the header, in seconds since 1970. */
  timestamp: number;
}

export interface Pack extends Required<PackHeader> {
  files: PackFile[];
}

export interface PackFileData {
  path: string;
  bytes: Uint8Array;
  timestamp?: number | undefined;
}

const HEADER_SIZE = 28;
const MAGIC = 'PFH4';
const FILE_DATES = 0x40;
/** Encrypted index, encrypted files, and the longer header of encrypted packs. */
const UNSUPPORTED = 0x10 | 0x80 | 0x100;

const viewOf = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const damaged = (detail: string) => new CoreError('pack.damaged', {}, `damaged pack: ${detail}`);

/** The same file for the game, whatever the separators and letter case. */
export const packPathKey = (path: string): string => path.replaceAll('\\', '/').toLowerCase();

/** Reads the header and the index; the files themselves are not read. */
export async function readPackIndex(src: ByteSource): Promise<Pack> {
  if (src.size < HEADER_SIZE) throw new CoreError('pack.notPack', {}, 'not a pack: too short');
  const head = await src.read(0, HEADER_SIZE);
  const magic = String.fromCharCode(...head.subarray(0, 4));
  if (!/^PFH\d$/.test(magic)) throw new CoreError('pack.notPack', {}, 'not a pack: no PFH header');
  if (magic !== MAGIC) throw new CoreError('pack.version', { version: magic }, `pack version ${magic} is not supported`);
  const v = viewOf(head);
  const bits = v.getUint32(4, true);
  if ((bits & UNSUPPORTED) !== 0) throw new CoreError('pack.encrypted', {}, 'encrypted packs are not supported');
  const type = PACK_TYPES[bits & 15];
  if (type === undefined) throw damaged(`unknown type ${bits & 15}`);
  const flags = bits & ~15;
  const [depCount, depSize, fileCount, indexSize, timestamp] = [8, 12, 16, 20, 24].map((o) => v.getUint32(o, true)) as [number, number, number, number, number];

  let offset = HEADER_SIZE + depSize + indexSize;
  if (offset > src.size) throw damaged('the index is cut short');
  const body = await src.read(HEADER_SIZE, depSize + indexSize);
  if (body.length !== depSize + indexSize) throw damaged('the index is cut short');
  const bv = viewOf(body);
  let at = 0;
  const name = (end: number): string => {
    const stop = body.indexOf(0, at);
    if (stop === -1 || stop >= end) throw damaged('a name has no end');
    const text = new TextDecoder('utf-8').decode(body.subarray(at, stop));
    at = stop + 1;
    return text;
  };

  const dependencies: string[] = [];
  while (dependencies.length < depCount) dependencies.push(name(depSize));
  if (at !== depSize) throw damaged('the dependency list has the wrong size');

  const files: PackFile[] = [];
  const dated = (flags & FILE_DATES) !== 0;
  const fixed = dated ? 8 : 4;
  while (files.length < fileCount) {
    if (at + fixed > body.length) throw damaged('the index is cut short');
    const size = bv.getUint32(at, true);
    const date = dated ? bv.getUint32(at + 4, true) : undefined;
    at += fixed;
    files.push({ path: name(body.length).replaceAll('\\', '/'), offset, size, timestamp: date });
    offset += size;
  }
  if (at !== body.length) throw damaged('the index has the wrong size');
  if (offset !== src.size) throw damaged(`the files take ${offset} bytes, the pack has ${src.size}`);
  return { type, flags, dependencies, timestamp, files };
}

export async function readPackFile(src: ByteSource, file: PackFile): Promise<Uint8Array> {
  const bytes = await src.read(file.offset, file.size);
  if (bytes.length !== file.size) throw damaged(`${file.path} is cut short`);
  return bytes;
}

/** Builds a whole pack. Files are sorted by lower-case path, as in the game's own packs. */
export function buildPack(header: PackHeader, files: readonly PackFileData[]): Uint8Array {
  const flags = header.flags ?? 0;
  const dated = (flags & FILE_DATES) !== 0;
  const sorted = files
    .map((f) => ({ ...f, path: f.path.replaceAll('/', '\\') }))
    .map((f) => ({ ...f, key: f.path.toLowerCase() }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const encoder = new TextEncoder();
  const names = sorted.map((f, i) => {
    if (f.path === '' || f.path.includes('\0')) throw new CoreError('pack.path', { path: f.path }, `"${f.path}" is not a path a pack can hold`);
    if (f.key === sorted[i - 1]?.key) throw new CoreError('pack.samePath', { path: f.path }, `two files have the path ${f.path}`);
    return encoder.encode(f.path);
  });
  const deps = encoder.encode(header.dependencies.map((d) => `${d}\0`).join(''));
  const fixed = dated ? 8 : 4;
  const indexSize = names.reduce((n, b) => n + fixed + b.length + 1, 0);

  const out = new Uint8Array(HEADER_SIZE + deps.length + indexSize + sorted.reduce((n, f) => n + f.bytes.length, 0));
  const v = viewOf(out);
  out.set(encoder.encode(MAGIC), 0);
  [flags | PACK_TYPES.indexOf(header.type ?? 'mod'), header.dependencies.length, deps.length, sorted.length, indexSize, header.timestamp]
    .forEach((n, i) => v.setUint32(4 + i * 4, n, true));
  out.set(deps, HEADER_SIZE);
  let at = HEADER_SIZE + deps.length;
  sorted.forEach((f, i) => {
    v.setUint32(at, f.bytes.length, true);
    if (dated) v.setUint32(at + 4, f.timestamp ?? header.timestamp, true);
    out.set(names[i]!, at + fixed);
    at += fixed + names[i]!.length + 1;
  });
  for (const f of sorted) {
    out.set(f.bytes, at);
    at += f.bytes.length;
  }
  return out;
}
