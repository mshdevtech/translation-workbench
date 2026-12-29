// Core compiles without DOM or Node types, so that a `node:` import or a DOM call fails the
// typecheck. These Web APIs exist in every runtime core targets (Node, WebView2, browsers),
// so they are declared here, minimally.

declare class TextEncoder {
  encode(input?: string): Uint8Array;
}

declare class TextDecoder {
  constructor(label?: string, options?: { fatal?: boolean; ignoreBOM?: boolean });
  decode(input?: Uint8Array): string;
}

/** Timers exist in every runtime core targets; used only for the DeepL retry backoff (M5). */
declare function setTimeout(handler: () => void, ms?: number): unknown;

/** Packing and hashing of backups (zip.ts, backup.ts). */
interface StreamPair {
  readonly writable: { getWriter(): { write(chunk: Uint8Array): Promise<void>; close(): Promise<void> } };
  readonly readable: { getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }> } };
}
declare class CompressionStream implements StreamPair {
  constructor(format: 'deflate-raw');
  readonly writable: StreamPair['writable'];
  readonly readable: StreamPair['readable'];
}
declare class DecompressionStream implements StreamPair {
  constructor(format: 'deflate-raw');
  readonly writable: StreamPair['writable'];
  readonly readable: StreamPair['readable'];
}
declare const crypto: { readonly subtle: { digest(algorithm: 'SHA-256', data: Uint8Array): Promise<ArrayBuffer> } };
