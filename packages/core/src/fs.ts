// File access that core needs, implemented by the shell: Tauri commands in the desktop app,
// node:fs in the CLI and tests. Every path is relative to the project root and uses '/'.

/** Read access to a folder, e.g. a new source version outside the project (§10 update). */
export interface ReadFs {
  /**
   * All files under `dir`, recursively, as paths relative to `dir` with '/' separators.
   * A missing directory gives an empty list.
   */
  list(dir: string): Promise<string[]>;
  read(path: string): Promise<Uint8Array>;
}

export interface ProjectFs extends ReadFs {
  /** Writes the whole file, creating parent folders. Implementations should write atomically. */
  write(path: string, bytes: Uint8Array): Promise<void>;
  /** Deletes a file. A missing file is not an error. */
  remove(path: string): Promise<void>;
}

/** Joins path parts with '/', dropping empty parts. */
export function joinPath(...parts: string[]): string {
  return parts
    .flatMap((p) => p.split('/'))
    .filter((p) => p !== '' && p !== '.')
    .join('/');
}
