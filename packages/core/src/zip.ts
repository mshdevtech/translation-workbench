// Zip archives for backups: small, and any file manager opens them, so the work can be taken out
// even without this app. Only what a backup needs: deflate, UTF-8 names, no zip64. The packing
// itself is done by the platform (CompressionStream), off the main thread.
import { CoreError } from './messages.ts';

export interface ZipEntry {
  path: string;
  bytes: Uint8Array;
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, i) => {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function through(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  // A failure also ends the reading below, which reports it.
  writer.write(bytes as Uint8Array<ArrayBuffer>).catch(() => undefined);
  writer.close().catch(() => undefined);
  const reader = stream.readable.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    parts.push(value);
    size += value.length;
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const UTF8 = 0x0800;
const DEFLATE = 8;

export async function writeZip(entries: readonly ZipEntry[], at: Date): Promise<Uint8Array> {
  if (entries.length > 0xfffe) throw new CoreError('backup.tooLarge', {}, 'too many files for one archive');
  const time = (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1);
  const date = ((Math.max(1980, at.getFullYear()) - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  let centralSize = 0;
  for (const e of entries) {
    const name = new TextEncoder().encode(e.path);
    const data = await through(e.bytes, new CompressionStream('deflate-raw'));
    const crc = crc32(e.bytes);
    // The fields both headers share, from "version needed" to the name's length.
    const shared = (v: DataView, o: number) => {
      v.setUint16(o, 20, true);
      v.setUint16(o + 2, UTF8, true);
      v.setUint16(o + 4, DEFLATE, true);
      v.setUint16(o + 6, time, true);
      v.setUint16(o + 8, date, true);
      v.setUint32(o + 10, crc, true);
      v.setUint32(o + 14, data.length, true);
      v.setUint32(o + 18, e.bytes.length, true);
      v.setUint16(o + 22, name.length, true);
    };
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, LOCAL, true);
    shared(lv, 4);
    local.set(name, 30);
    const head = new Uint8Array(46 + name.length);
    const cv = new DataView(head.buffer);
    cv.setUint32(0, CENTRAL, true);
    cv.setUint16(4, 20, true);
    shared(cv, 6);
    cv.setUint32(42, offset, true);
    head.set(name, 46);
    parts.push(local, data);
    central.push(head);
    offset += local.length + data.length;
    centralSize += head.length;
    if (offset > 0x7fffffff) throw new CoreError('backup.tooLarge', {}, 'archive over 2 GB');
  }
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, END, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + centralSize + end.length);
  let to = 0;
  for (const p of [...parts, ...central, end]) {
    out.set(p, to);
    to += p.length;
  }
  return out;
}

const damaged = (why: string) => new CoreError('backup.damaged', { detail: why }, `damaged archive: ${why}`);

/** Every file of the archive (or only those `want` picks), each checked against its checksum. */
export async function readZip(bytes: Uint8Array, want: (path: string) => boolean = () => true): Promise<ZipEntry[]> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== END) end--;
  if (end < 0) throw damaged('no directory');
  const out: ZipEntry[] = [];
  try {
    const count = v.getUint16(end + 10, true);
    let at = v.getUint32(end + 16, true);
    for (let i = 0; i < count; i++) {
      if (v.getUint32(at, true) !== CENTRAL) throw damaged('directory');
      const method = v.getUint16(at + 10, true);
      const crc = v.getUint32(at + 16, true);
      const packed = v.getUint32(at + 20, true);
      const size = v.getUint32(at + 24, true);
      const nameLength = v.getUint16(at + 28, true);
      const path = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
      const local = v.getUint32(at + 42, true);
      at += 46 + nameLength + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
      if (!want(path)) continue;
      const from = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      const data = bytes.subarray(from, from + packed);
      if (method !== 0 && method !== DEFLATE) throw damaged(path);
      const plain = method === 0 ? data : await through(data, new DecompressionStream('deflate-raw'));
      if (plain.length !== size || crc32(plain) !== crc) throw damaged(path);
      out.push({ path, bytes: plain });
    }
  } catch (e) {
    throw e instanceof CoreError ? e : damaged(String(e));
  }
  return out;
}
