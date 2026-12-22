// `lua` adapter, SPEC §5 (M6). Game text inside Lua scripts, read with a real Lua parser
// (luaparse) and written back by byte offsets: only the bytes inside a changed string literal are
// replaced, so comments, code, line endings and PLACEHOLDER values stay as they are, and an
// untouched file is byte-identical.
//
// Which strings are rows (owner decisions, DECISIONS 2026-12-14):
//  - values in tables and list items, and values assigned to a table field (`a.b = "…"`): keyed
//    by their path, e.g. `REGIONS_NAMES_LOCALISATION.att_reg_x`, `achievement.name`, `LIST[3]`;
//  - text in code (a variable's value, a `..` piece, a return value, a function argument with
//    spaces): keyed by the enclosing named function and its order there, e.g. `Check#4`
//    (`main` for top-level code; anonymous functions count in the function around them);
//  - never table keys, indexes, comparisons, or code names (`mk_fact_x`, `FactionTurnStart`,
//    paths); one lowercase word only as a table value or list item ("noble"), never in code.
//  - Strings holding a real line break or tab are left out (a work file cannot store them).
// The row text is the string's content as written, escapes included (`\n` stays two
// characters, like in .loc files), so markup and QA work the same way for both formats.
//  - one comparison is a row: with text read from the screen (`x:GetStateText() == "Accept"`),
//    keyed `Check=#1`, because it must say what the game says (scripts.ts).
// Which of these rows a project lists is decided over all its scripts together (luaflow.ts).
import { type Adapter, FormatError } from '../adapter.ts';
import { isNode, putsOnScreen, luaCode, type LuaNode, parseLua } from '../luasyntax.ts';
import type { SourceRow } from '../model.ts';
import { blankMarkup } from '../replace.ts';

interface Span {
  key: string;
  /** Byte offsets of the string's content (inside the quotes or brackets). */
  start: number;
  end: number;
  delim: '"' | "'" | 'long';
  /** `=` count of a long bracket, `[==[ … ]==]`. */
  level: number;
  text: string;
  /** Compared with text on the screen. */
  screen: boolean;
}

export interface LuaEnvelope {
  bytes: Uint8Array;
  spans: Span[];
}

type Role = 'value' | 'code' | 'arg' | 'skip';

/** A call that reads text from the screen. */
const readsScreen = (n: LuaNode): boolean =>
  n.type === 'CallExpression' && (n.base as LuaNode).type === 'MemberExpression' && /^Get(?:State|Tooltip)Text$/.test(((n.base as LuaNode).identifier as LuaNode).name as string);
/** Markup and escapes removed: what is left must hold a letter to be text. */
const words = (raw: string) => blankMarkup(raw).replace(/\\(?:x[0-9A-Fa-f]{2}|[0-9]{1,3}|.)/g, ' ');

function identifierLike(t: string, lowerIsText: boolean): boolean {
  if (/\s/.test(t) || /[^\x00-\x7F]/.test(t)) return false;
  // One lowercase word is text only as a table value, and only a real word: letters only, at
  // least 3 ("noble", "war"); hex bytes kept as strings ("4d", "ff") are data.
  if (/^[a-z0-9]+$/.test(t)) return !(lowerIsText && /^[a-z]{3,}$/.test(t));
  return /[_/.]/.test(t) || /[a-z][A-Z]/.test(t) || (/^[A-Z0-9]+$/.test(t) && t.length > 1);
}

function isText(raw: string, role: Role): boolean {
  if (role === 'skip' || /[\n\r\t]/.test(raw)) return false;
  if (!/\p{L}/u.test(words(raw))) return false;
  if (role === 'arg') return /\S\s+\S/.test(raw) || /[^\x00-\x7F]/.test(raw);
  return !identifierLike(raw, role === 'value');
}

/**
 * Text that `isText` takes for a code name: "[[/rgba]]\\n\\nEffects:", "County/Duchy", and one word
 * put straight on the screen. In code these are numbered apart (`Check+#1`), so that finding them
 * does not move the numbers existing work is stored under.
 */
function isHiddenText(raw: string, role: Role, onScreen: boolean): boolean {
  if (role === 'skip' || (role === 'arg' && !onScreen) || /[\n\r\t]/.test(raw)) return false;
  const plain = words(raw).replaceAll('\u0001', ' ').trim();
  if (!/\p{L}{2}/u.test(plain)) return false;
  return /^\p{Lu}\p{Ll}+\/\p{Lu}\p{Ll}+$/u.test(plain) || ((onScreen || plain !== raw) && /^\p{Lu}\p{Ll}+:?$/u.test(plain));
}

export const luaAdapter: Adapter<LuaEnvelope> = {
  id: 'lua',
  detect: (path) => path.toLowerCase().endsWith('.lua'),

  read(bytes) {
    const code = luaCode(bytes);
    let ast: LuaNode;
    try {
      ast = parseLua(code);
    } catch (e) {
      const err = e as { message?: string; line?: number };
      throw new FormatError('format.luaSyntax', { detail: String(err.message ?? e) }, `Lua syntax: ${String(err.message ?? e)}`, err.line);
    }
    const decoder = new TextDecoder();
    const found: (Omit<Span, 'key'> & { path: string | undefined; scope: string })[] = [];

    const literal = (n: LuaNode, role: Role, scope: string, path: string | undefined, screen = false, onScreen = false) => {
      const [s, e] = n.range;
      const long = /^\[(=*)\[/.exec(code.slice(s, s + 64));
      const open = long ? long[0].length : 1;
      const start = s + open;
      const end = e - open;
      const raw = decoder.decode(bytes.subarray(start, end));
      if (!isText(raw, role)) {
        if (!isHiddenText(raw, role, onScreen)) return;
        scope += '+';
      }
      found.push({ start, end, delim: long ? 'long' : (code[s] as '"' | "'"), level: long ? long[1]!.length : 0, text: raw, path, scope, screen });
    };

    const pathOf = (n: unknown): string | undefined => {
      if (!isNode(n)) return undefined;
      if (n.type === 'Identifier') return n.name as string;
      if (n.type === 'MemberExpression') {
        const base = pathOf(n.base);
        return base === undefined ? undefined : `${base}${n.indexer as string}${(n.identifier as { name: string }).name}`;
      }
      if (n.type === 'IndexExpression') {
        const base = pathOf(n.base);
        const index = n.index as LuaNode;
        if (base === undefined) return undefined;
        if (index.type === 'StringLiteral') return `${base}.${code.slice(index.range[0] + 1, index.range[1] - 1)}`;
        if (index.type === 'NumericLiteral') return `${base}[${index.raw as string}]`;
      }
      return undefined;
    };

    const table = (n: LuaNode, scope: string, path: string | undefined) => {
      let list = 0;
      for (const f of n.fields as LuaNode[]) {
        let child: string | undefined;
        if (f.type === 'TableValue') child = path === undefined ? undefined : `${path}[${++list}]`;
        else if (f.type === 'TableKeyString') child = path === undefined ? undefined : `${path}.${(f.key as { name: string }).name}`;
        else {
          const key = f.key as LuaNode;
          visit(key, 'skip', scope);
          child =
            path === undefined
              ? undefined
              : key.type === 'StringLiteral'
                ? `${path}.${code.slice(key.range[0] + 1, key.range[1] - 1)}`
                : key.type === 'NumericLiteral'
                  ? `${path}[${key.raw as string}]`
                  : undefined;
        }
        value(f.value as LuaNode, scope, child);
      }
    };

    /**
     * A table value or an assigned value: tables and strings keep their path. A string in a table
     * with no name (one passed to a function, such as `find_uicomponent_by_table(root, {"docker",
     * "maps"})`) is judged like code: a single lowercase word there is a name, not text.
     */
    const value = (n: LuaNode, scope: string, path: string | undefined) => {
      if (n.type === 'TableConstructorExpression') table(n, scope, path);
      else if (n.type === 'StringLiteral') literal(n, path === undefined ? 'code' : 'value', scope, path);
      else visit(n, 'code', scope);
    };

    const visit = (n: unknown, role: Role, scope: string): void => {
      if (Array.isArray(n)) return n.forEach((c) => visit(c, role, scope));
      if (!isNode(n)) return;
      switch (n.type) {
        case 'StringLiteral':
          return literal(n, role, scope, undefined);
        case 'FunctionDeclaration': {
          const name = n.identifier ? pathOf(n.identifier) : undefined;
          return visit(n.body, 'code', name ?? scope);
        }
        case 'LocalStatement':
        case 'AssignmentStatement': {
          const vars = n.variables as LuaNode[];
          const init = (n.init as LuaNode[]) ?? [];
          vars.forEach((v) => visit(v, 'skip', scope));
          init.forEach((x, i) => {
            const target = vars[i];
            const path = target ? pathOf(target) : undefined;
            if (x.type === 'TableConstructorExpression') table(x, scope, path);
            else if (x.type === 'StringLiteral' && target && target.type !== 'Identifier' && path !== undefined) literal(x, 'value', scope, path);
            else visit(x, 'code', scope);
          });
          return;
        }
        case 'TableConstructorExpression':
          return table(n, scope, undefined);
        case 'CallExpression':
        case 'StringCallExpression':
        case 'TableCallExpression':
          visit(n.base, 'skip', scope);
          if (n.type === 'CallExpression' && putsOnScreen(n.base as LuaNode)) {
            const [first, ...rest] = n.arguments as LuaNode[];
            if (first?.type === 'StringLiteral') literal(first, 'arg', scope, undefined, false, true);
            else visit(first, 'arg', scope);
            return visit(rest, 'arg', scope);
          }
          if (n.type === 'TableCallExpression') return table(n.arguments as LuaNode, scope, undefined);
          return visit(n.type === 'StringCallExpression' ? n.argument : n.arguments, 'arg', scope);
        case 'BinaryExpression': {
          const [l, r] = [n.left as LuaNode, n.right as LuaNode];
          const text = l.type === 'StringLiteral' && readsScreen(r) ? l : r.type === 'StringLiteral' && readsScreen(l) ? r : undefined;
          if (text && (n.operator === '==' || n.operator === '~=')) return literal(text, 'code', `${scope}=`, undefined, true);
          return visit([n.left, n.right], n.operator === '..' ? 'code' : 'skip', scope);
        }
        case 'IndexExpression':
          visit(n.base, role, scope);
          return visit(n.index, 'skip', scope);
        case 'IfClause':
        case 'ElseifClause':
        case 'WhileStatement':
        case 'RepeatStatement':
          visit(n.condition, 'skip', scope);
          return visit(n.body, 'code', scope);
        case 'ReturnStatement':
          return visit(n.arguments, 'code', scope);
        default:
          for (const [k, v] of Object.entries(n)) if (k !== 'range' && k !== 'loc' && k !== 'type') visit(v, role, scope);
      }
    };

    visit(ast, 'code', 'main');

    found.sort((a, b) => a.start - b.start);
    const seen = new Map<string, number>();
    const order = new Map<string, number>();
    const spans: Span[] = found.map(({ path, scope, ...span }) => {
      let key: string;
      if (path !== undefined) key = path;
      else {
        const n = (order.get(scope) ?? 0) + 1;
        order.set(scope, n);
        key = `${scope}#${n}`;
      }
      const times = (seen.get(key) ?? 0) + 1;
      seen.set(key, times);
      return { ...span, key: times === 1 ? key : `${key}#${times}` };
    });
    return { envelope: { bytes, spans }, rows: spans.map((s): SourceRow => ({ key: s.key, text: s.text, extra: {} })) };
  },

  write(envelope, rows) {
    const texts = new Map(rows.map((r) => [r.key, r.text]));
    const encoder = new TextEncoder();
    const parts: Uint8Array[] = [];
    let at = 0;
    for (const s of envelope.spans) {
      const text = texts.get(s.key);
      if (text === undefined || text === s.text) continue;
      if (/[\n\r\t]/.test(text)) throw new FormatError('format.luaLineBreak', { key: s.key }, `"${s.key}": a Lua string here cannot hold a line break or tab; write \\n instead`);
      let out = text;
      if (s.delim === 'long') {
        if (text.includes(`]${'='.repeat(s.level)}]`)) {
          throw new FormatError('format.luaLongClose', { key: s.key }, `"${s.key}": the text would close its long string early`);
        }
      } else {
        // Escape a delimiter quote that is not escaped already.
        out = '';
        let backslashes = 0;
        for (const c of text) {
          if (c === s.delim && backslashes % 2 === 0) out += '\\';
          out += c;
          backslashes = c === '\\' ? backslashes + 1 : 0;
        }
      }
      parts.push(envelope.bytes.subarray(at, s.start), encoder.encode(out));
      at = s.end;
    }
    if (at === 0) return envelope.bytes;
    parts.push(envelope.bytes.subarray(at));
    const total = parts.reduce((n, p) => n + p.length, 0);
    const result = new Uint8Array(total);
    let o = 0;
    for (const p of parts) {
      result.set(p, o);
      o += p.length;
    }
    return result;
  },
};
