// Choices remembered per project (M7): the file kind and filter, hidden columns per view.
// Kept in localStorage under the project's folder path; a failing storage only means "not remembered".

export interface PrefStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const storage = (): PrefStore | undefined => {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
};

export const prefKey = (project: string, name: string) => `tw.p:${project}:${name}`;

export function loadPref<T>(project: string, name: string, fallback: T, valid: (v: unknown) => v is T, store = storage()): T {
  try {
    const raw = store?.getItem(prefKey(project, name));
    if (raw === null || raw === undefined) return fallback;
    const v: unknown = JSON.parse(raw);
    return valid(v) ? v : fallback;
  } catch {
    return fallback;
  }
}

export function savePref(project: string, name: string, value: unknown, store = storage()): void {
  try {
    store?.setItem(prefKey(project, name), JSON.stringify(value));
  } catch {
    /* not remembered: the choice still applies now */
  }
}

export const isStringList = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
export function oneOf<T extends string>(list: readonly T[]): (v: unknown) => v is T {
  return (v: unknown): v is T => typeof v === 'string' && (list as readonly string[]).includes(v);
}
export const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
export const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
