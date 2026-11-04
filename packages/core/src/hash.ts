// Source hash for change detection (§3 `sourceHash`): FNV-1a 64 over the UTF-8 bytes,
// written as 16 lowercase hex digits. Not cryptographic; it only has to notice that the
// source text of one key changed. Pure TS, so it runs the same in Node and in the webview.

const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK_64 = 0xffffffffffffffffn;

export function sourceHash(text: string): string {
  let h = FNV_OFFSET;
  for (const b of new TextEncoder().encode(text)) {
    h = ((h ^ BigInt(b)) * FNV_PRIME) & MASK_64;
  }
  return h.toString(16).padStart(16, '0');
}
