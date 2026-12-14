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
