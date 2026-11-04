// Adapter contract, SPEC §5.
import type { SourceRow } from './model.ts';

export interface ReadResult<E> {
  envelope: E;
  rows: SourceRow[];
}

/**
 * Reads a game file into rows plus an envelope (header and metadata), and writes them
 * back so that an untouched file is byte-identical.
 */
export interface Adapter<E = unknown> {
  readonly id: string;
  /** True if this adapter handles the file at `path` (a relative or absolute path). */
  detect(path: string): boolean;
  read(bytes: Uint8Array): ReadResult<E>;
  write(envelope: E, rows: readonly SourceRow[]): Uint8Array;
}

/** Thrown when a file does not match the format an adapter expects. */
export class FormatError extends Error {
  readonly line: number | undefined;
  constructor(message: string, line?: number) {
    super(line === undefined ? message : `line ${line}: ${message}`);
    this.name = 'FormatError';
    this.line = line;
  }
}
