// A project's Lua scripts as a whole (SPEC §5, `lua`): which of their strings are listed for
// translation, and what a comparison with text on the screen has to say in the built mod.
import { luaAdapter, type LuaEnvelope } from './adapters/lua.ts';
import type { Adapter } from './adapter.ts';
import { luaUse } from './luaflow.ts';
import type { SourceRow } from './model.ts';

/**
 * - `shown`: the player sees it, or the code searches for it in text on the screen;
 * - `screen`: the code compares it with text read from the screen, so it must equal the game's text;
 * - `decides`: the code compares it or looks something up by it; translating it breaks the script;
 * - `other`: a log line, a path, or text no script shows.
 */
export type StringKind = 'shown' | 'screen' | 'decides' | 'other';

interface ReadFile {
  path: string;
  adapter: Adapter;
  envelope: unknown;
  rows: readonly SourceRow[];
}

export const isScript = (f: Pick<ReadFile, 'adapter'>): boolean => f.adapter.id === luaAdapter.id;

export interface ScriptStrings {
  /** The kind of every string by file and key. */
  kinds: Map<string, Map<string, StringKind>>;
  /** Keys of strings a script searches for in text on the screen, by file. */
  sought: Map<string, Set<string>>;
}

/** What the strings of the scripts are for. */
export function scriptStrings(files: readonly ReadFile[]): ScriptStrings {
  const scripts = files.filter(isScript).map((f) => ({ path: f.path, envelope: f.envelope as LuaEnvelope }));
  const use = luaUse(scripts.map((s) => ({ path: s.path, bytes: s.envelope.bytes })));
  const offset = (s: LuaEnvelope['spans'][number]) => s.start - (s.delim === 'long' ? s.level + 2 : 1);
  const sought = new Map(scripts.map(({ path, envelope }) => [path, new Set(envelope.spans.filter((s) => use?.get(path)?.sought.has(offset(s))).map((s) => s.key))]));
  const kinds = new Map(
    scripts.map(({ path, envelope }): [string, Map<string, StringKind>] => {
      const u = use?.get(path);
      return [
        path,
        new Map(
          envelope.spans.map((s): [string, StringKind] => {
            if (s.screen) return [s.key, 'screen'];
            // Without any call that shows text there is nothing to judge by: every string is listed.
            if (!u) return [s.key, 'shown'];
            const at = offset(s);
            // Half of a colour code (`[[rgba:`) put together in the script.
            if (!/\p{L}/u.test(s.text.replace(/\[\[[^\]]*(?:\]\])?|\\./g, ''))) return [s.key, 'other'];
            return [s.key, u.decides.has(at) ? 'decides' : u.shown.has(at) || u.sought.has(at) ? 'shown' : 'other'];
          }),
        ),
      ];
    }),
  );
  return { kinds, sought };
}

/** What a comparison with the screen is compared with: the translations of the same original text. */
export class ScreenTexts {
  private readonly texts = new Map<string, Map<string, number>>();

  add(source: string, target: string): void {
    const m = this.texts.get(source) ?? new Map<string, number>();
    m.set(target, (m.get(target) ?? 0) + 1);
    this.texts.set(source, m);
  }

  /** The most used translation of `source`; undefined while it has none. */
  get(source: string): string | undefined {
    let best: [string, number] | undefined;
    for (const e of this.texts.get(source) ?? []) if (!best || e[1] > best[1]) best = e;
    return best?.[0];
  }
}
