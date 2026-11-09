// Messages from core, SPEC §8 "Interface language and help" (M3b).
//
// Core holds no interface text. Anything the UI shows comes from core as a code with parameters,
// and the UI translates it with its message catalogs. Errors also keep an English `.message`:
// that text is for developers (the CLI, logs, tests) and is never shown in the app.

export type MessageParams = Record<string, string | number>;

/** A message for the UI: a stable code and its parameters. */
export interface CoreMessage {
  code: string;
  params: MessageParams;
}

export const msg = (code: string, params: MessageParams = {}): CoreMessage => ({ code, params });

/** An error the UI can translate: `code` and `params`, plus English `.message` for developers. */
export class CoreError extends Error {
  readonly code: string;
  readonly params: MessageParams;
  constructor(code: string, params: MessageParams, developerMessage: string) {
    super(developerMessage);
    this.name = 'CoreError';
    this.code = code;
    this.params = params;
  }
}

/** The code and params of any thrown value, for the UI. Unknown errors get `error.unexpected`. */
export function messageOf(e: unknown): CoreMessage {
  if (e instanceof CoreError) return { code: e.code, params: e.params };
  return { code: 'error.unexpected', params: { detail: e instanceof Error ? e.message : String(e) } };
}
