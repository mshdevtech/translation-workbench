// File access that core needs, implemented by the shell: Tauri commands in the desktop app,
// node:fs in the CLI and tests. Every path is relative to the project root and uses '/'.

export interface ProjectFs {
  /**
   * All files under `dir`, recursively, as paths relative to `dir` with '/' separators.
   * A missing directory gives an empty list.
   */
  list(dir: string): Promise<string[]>;
  read(path: string): Promise<Uint8Array>;
  /** Writes the whole file, creating parent folders. Implementations should write atomically. */
  write(path: string, bytes: Uint8Array): Promise<void>;
}

/** Joins path parts with '/', dropping empty parts. */
export function joinPath(...parts: string[]): string {
  return parts
    .flatMap((p) => p.split('/'))
    .filter((p) => p !== '' && p !== '.')
    .join('/');
}
