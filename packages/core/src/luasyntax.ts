// Parsing Lua for the `lua` adapter and for following its strings (luaflow.ts).
//
// Lua 5.2 grammar (the Lua 5.1 mode of luaparse rejects `break;`, which Lua 5.1 accepts), on a
// copy where escapes that Lua 5.2 refuses (such as `\п`, a Cyrillic letter typed for `\n`) are
// blanked, same length; positions always refer to the original bytes.
/// <reference path="./luaparse.d.ts" />
import luaparse from 'luaparse';

export interface LuaNode {
  type: string;
  range: [number, number];
  [k: string]: unknown;
}

export const isNode = (v: unknown): v is LuaNode => typeof v === 'object' && v !== null && typeof (v as LuaNode).type === 'string';

/** The function of a call that puts its first argument on the screen. */
export const putsOnScreen = (base: LuaNode): boolean =>
  base.type === 'MemberExpression' && /^Set(?:State|Tooltip)Text$/.test((base.identifier as LuaNode).name as string);

/** A call that reads text from the screen. */
export const readsScreen = (n: LuaNode): boolean =>
  n.type === 'CallExpression' && (n.base as LuaNode).type === 'MemberExpression' && /^Get(?:State|Tooltip)Text$/.test(((n.base as LuaNode).identifier as LuaNode).name as string);

/** Bytes to a string with one character per byte, so string positions are byte offsets. */
export function luaCode(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 8192) out += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return out;
}

/** Blanks backslashes Lua 5.2 refuses as escapes, same length, for the parser only. */
function parseable(code: string): string {
  const chars = code.split('');
  for (let i = 0; i < chars.length; i++) {
    if (chars[i] !== '\\') continue;
    const next = chars[i + 1] ?? '';
    if (/[abfnrtv"'\\\n\r0-9]/.test(next) || (next === 'x' && /^[0-9A-Fa-f]{2}$/.test(code.slice(i + 2, i + 4)))) {
      i++;
      continue;
    }
    if (next === 'z') {
      i++;
      continue;
    }
    chars[i] = ' ';
  }
  return chars.join('');
}

/** The syntax tree of `luaCode` text; throws the parser's error. */
export function parseLua(code: string): LuaNode {
  return luaparse.parse(parseable(code), { ranges: true, luaVersion: '5.2', encodingMode: 'pseudo-latin1', comments: false, scope: false }) as unknown as LuaNode;
}

/** Every token of the code with its byte offsets. */
export function luaTokens(code: string): { start: number; end: number }[] {
  const parser = luaparse.parse(parseable(code), { wait: true, ranges: true, luaVersion: '5.2', encodingMode: 'pseudo-latin1', comments: false, scope: false }) as unknown as {
    lex(): { type: number; range: [number, number] };
  };
  const out: { start: number; end: number }[] = [];
  // Type 1 is the end of the file.
  for (let t = parser.lex(); t.type !== 1; t = parser.lex()) out.push({ start: t.range[0], end: t.range[1] });
  return out;
}
