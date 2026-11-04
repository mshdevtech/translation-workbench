// Core compiles without DOM or Node types, so that a `node:` import or a DOM call fails the
// typecheck. These two Web APIs exist in every runtime core targets (Node, WebView2, browsers),
// so they are declared here, minimally.

declare class TextEncoder {
  encode(input?: string): Uint8Array;
}

declare class TextDecoder {
  constructor(label?: string, options?: { fatal?: boolean; ignoreBOM?: boolean });
  decode(input?: Uint8Array): string;
}
