// Pairing the strings of two versions of one Lua script by the code around them (SPEC §5, `lua`).
//
// The keys of strings in code (`Check#4`) and of list items (`LIST[3].name`) are places in an
// order. A translated script is often made from an older original: a line added since then moves
// every later number, so equal keys no longer mean the same line. The code itself does not get
// translated, so the two scripts are lined up by it: statements by what they define, and inside
// them the tokens. A string is paired only when the code on both sides of it is the same;
// otherwise it is left out, never guessed.
import type { LuaEnvelope } from './adapters/lua.ts';
import { positionalScope, scopeCounts } from './align.ts';
import { luaCode, luaTokens, parseLua } from './luasyntax.ts';

/** True for a key that names a place in an order rather than a fixed name. */
export const isOrderKey = (key: string): boolean => /#\d+$|\[\d+\]/.test(key);

/** Codes such as `[[rgba:255:0:0:150]]` are the same in every language and tell similar lines apart. */
const codes = (text: string): string => (text.match(/\[\[[^\]]*\]\]/g) ?? []).sort().join('');

interface Token {
  /** What must be equal in both scripts; for a text string, only its colour and other codes. */
  code: string;
  /** Row key, for a text string. */
  key?: string;
  text?: string;
}

/** Tokens needed on each side of a string for a trusted pair. */
const CONTEXT = 4;
/** Table size limit of one comparison; a larger statement is left unpaired. */
const MAX_CELLS = 60_000_000;

/** The script's top-level statements as token lists, grouped by what they define. */
function statements({ bytes, spans }: LuaEnvelope): Map<string, Token[]> {
  const code = luaCode(bytes);
  const rows = new Map(spans.map((s) => [s.start - (s.delim === 'long' ? s.level + 2 : 1), s]));
  const tokens = luaTokens(code);
  const out = new Map<string, Token[]>();
  let at = 0;
  for (const s of parseLua(code).body as { type: string; range: [number, number] }[]) {
    const list: Token[] = [];
    let ordered = false;
    while (at < tokens.length && tokens[at]!.start < s.range[0]) at++;
    for (; at < tokens.length && tokens[at]!.start < s.range[1]; at++) {
      const t = tokens[at]!;
      const row = rows.get(t.start);
      if (row) {
        list.push({ code: `\0${codes(row.text)}`, key: row.key, text: row.text });
        ordered ||= isOrderKey(row.key);
      } else list.push({ code: code.slice(t.start, t.end) });
    }
    // Large tables with fixed names need no pairing.
    if (!ordered) continue;
    const name = nameOf(list);
    const group = out.get(name);
    if (group) for (const t of list) group.push(t);
    else out.set(name, list);
  }
  return out;
}

/** `function a.b(`, `local x =`, `cm:register(`: the start of the statement up to its first bracket or `=`. */
function nameOf(list: readonly Token[]): string {
  const end = list.findIndex((t) => t.code === '(' || t.code === '=' || t.code === '{');
  return list.slice(0, end === -1 ? 3 : end + 1).map((t) => t.code).join(' ');
}

/** Pairs of equal tokens, in order: a longest common subsequence of `a` and `b`. */
function common(a: readonly string[], b: readonly string[]): [number, number][] {
  const out: [number, number][] = [];
  let from = 0;
  while (from < a.length && from < b.length && a[from] === b[from]) out.push([from, from++]);
  let [ea, eb] = [a.length, b.length];
  while (ea > from && eb > from && a[ea - 1] === b[eb - 1]) (ea--, eb--);
  const [n, m] = [ea - from, eb - from];
  if (n > 0 && m > 0 && n * m <= MAX_CELLS) {
    const w = m + 1;
    const len = new Uint16Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        len[i * w + j] = a[from + i] === b[from + j] ? len[(i + 1) * w + j + 1]! + 1 : Math.max(len[(i + 1) * w + j]!, len[i * w + j + 1]!);
      }
    }
    for (let i = 0, j = 0; i < n && j < m; ) {
      if (a[from + i] === b[from + j]) out.push([from + i++, from + j++]);
      else if (len[(i + 1) * w + j]! >= len[i * w + j + 1]!) i++;
      else j++;
    }
  }
  for (let i = ea, j = eb; i < a.length; i++, j++) out.push([i, j]);
  return out;
}

/** Items of a plain list of texts (`LIST[3]`) by list: nothing in the code tells them apart. */
function listSizes(spans: LuaEnvelope['spans']): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of spans) {
    const list = /^(.*)\[\d+\]$/.exec(s.key)?.[1];
    if (list !== undefined) out.set(list, (out.get(list) ?? 0) + 1);
  }
  return out;
}

/**
 * Pairs the order keys of `other` with those of `source`: the key in `other` with the key in
 * `source`. A key that is missing has no pair.
 * @param sameLanguage both scripts are in one language, so equal text is a pair as well
 */
export function pairLua(source: LuaEnvelope, other: LuaEnvelope, sameLanguage = false): Map<string, string> {
  const keys = new Map<string, string>();
  const a = statements(source);
  const b = statements(other);
  const [sizeA, sizeB] = [listSizes(source.spans), listSizes(other.spans)];
  const taken = new Set<string>();
  for (const [name, x] of a) {
    const y = b.get(name);
    if (!y) continue;
    const add = (s: Token, o: Token) => {
      if (s.key === undefined || o.key === undefined || !isOrderKey(o.key) || keys.has(o.key) || taken.has(s.key)) return;
      keys.set(o.key, s.key);
      taken.add(s.key);
    };
    if (sameLanguage) {
      const exact = (t: Token) => (t.key === undefined ? t.code : `\0${t.text!}`);
      for (const [i, j] of common(x.map(exact), y.map(exact))) add(x[i]!, y[j]!);
    }
    const pairs = common(x.map((t) => t.code), y.map((t) => t.code));
    // The length of unbroken equal code before and after each pair.
    const before: number[] = [];
    pairs.forEach(([i, j], n) => {
      const p = pairs[n - 1];
      before.push(p && p[0] === i - 1 && p[1] === j - 1 ? before[n - 1]! + 1 : i === 0 && j === 0 ? CONTEXT : 0);
    });
    let after = 0;
    for (let n = pairs.length - 1; n >= 0; n--) {
      const [i, j] = pairs[n]!;
      const p = pairs[n + 1];
      after = p && p[0] === i + 1 && p[1] === j + 1 ? after + 1 : i === x.length - 1 && j === y.length - 1 ? CONTEXT : 0;
      if (before[n]! < CONTEXT || after < CONTEXT) continue;
      const list = /^(.*)\[\d+\]$/.exec(y[j]!.key ?? '')?.[1];
      if (list !== undefined && sizeA.get(list) !== sizeB.get(list)) continue;
      add(x[i]!, y[j]!);
    }
  }
  // What the code did not line up stays paired by number where the function holds as many strings.
  const [countA, countB] = [scopeCounts(source.spans.map((s) => s.key)), scopeCounts(other.spans.map((s) => s.key))];
  const textA = new Map(source.spans.map((s) => [s.key, s.text]));
  for (const { key, text } of other.spans) {
    const scope = positionalScope(key);
    if (scope === undefined || keys.has(key) || taken.has(key) || countA.get(scope) !== countB.get(scope)) continue;
    const was = textA.get(key);
    if (was !== undefined && codes(was) === codes(text)) (keys.set(key, key), taken.add(key));
  }
  return keys;
}
