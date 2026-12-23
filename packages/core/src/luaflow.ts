// Which strings of a mod's Lua scripts the player sees (SPEC §5, `lua`; M9).
//
// Most strings in scripts are not game text: log lines, file paths, names of windows, states and
// events. A string counts as shown only when it can be followed to a call that puts text on the
// screen (`SetStateText`, `SetTooltipText`): through variables, table fields, `..`, function
// arguments and results, across all scripts of the mod, because a table of names usually lives in
// one file and is shown by another.
//
// The same walk finds strings the code *decides by*: a value compared with a string of the code, or
// used to look something up in a table that has it as a key. Translating those breaks the script.
/// <reference path="./luaparse.d.ts" />
import { type LuaNode, isNode, putsOnScreen, readsScreen, luaCode, parseLua } from './luasyntax.ts';

export interface LuaScript {
  path: string;
  bytes: Uint8Array;
}

/** Byte offsets of string literals (of the opening quote), per script. */
export interface LuaUse {
  shown: Set<number>;
  /** Strings the code compares or looks up by. */
  decides: Set<number>;
  /** Strings the code searches for in text read from the screen: the game's text must hold them. */
  sought: Set<number>;
}

type Path = readonly string[];
const ANY = '*';
/** The result of calling a function kept in a variable or a field. */
const CALL = '()';
interface Place {
  root: string;
  path: Path;
}
interface Def {
  path: Path;
  expr: LuaNode;
  /** Added in front of what is asked of `expr`: `*` for a loop over a table. */
  into: Path;
}
interface Param {
  /** Every name the function was given. */
  names: string[];
  index: number;
}

/** Library calls whose result holds the text of these arguments. */
const TEXT_ARGS: Record<string, readonly number[]> = {
  tostring: [0],
  'string.gsub': [0, 2],
  'string.format': [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  'string.sub': [0],
  'string.upper': [0],
  'string.lower': [0],
  'string.rep': [0],
  'string.match': [0],
};
const MAX_DEPTH = 8;

const keyOf = (p: Place) => [p.root, ...p.path].join('\0');

/** Undefined when no script puts text on the screen, so there is nothing to follow. */
export function luaUse(scripts: readonly LuaScript[]): Map<string, LuaUse> | undefined {
  const places = new WeakMap<LuaNode, Place>();
  const defs = new Map<string, Def[]>();
  const params = new Map<string, Param>();
  const returns = new Map<LuaNode | string, LuaNode[]>();
  const modules: string[] = [];
  const keys = new Set<string>();
  const calls = new Map<string, LuaNode[][]>();
  const literals = new Map<LuaNode, { file: string; text: string }>();
  const screen: LuaNode[] = [];
  const compared = new Map<string, LuaNode[]>();
  const lookups: LuaNode[] = [];
  const searches: { text: LuaNode; pattern: LuaNode }[] = [];
  let locals = 0;

  const push = <K, V>(map: Map<K, V[]>, key: K, v: V) => {
    const list = map.get(key);
    if (list) list.push(v);
    else map.set(key, [v]);
  };

  type Scope = Map<string, Place>;
  const readScript = (file: string, bytes: Uint8Array) => {
    const code = luaCode(bytes);
    const content = (n: LuaNode) => code.slice(...n.range).replace(/^(?:["']|\[=*\[)|(?:["']|\]=*\])$/g, '');

    const lookup = (name: string, scopes: readonly Scope[]): Place => {
      for (let i = scopes.length - 1; i >= 0; i--) {
        const p = scopes[i]!.get(name);
        if (p) return p;
      }
      return { root: name, path: [] };
    };
    const declare = (name: string, scopes: readonly Scope[]): Place => {
      const p = { root: `${name}@${++locals}`, path: [] };
      scopes[scopes.length - 1]!.set(name, p);
      return p;
    };
    const segment = (n: LuaNode): string => (n.type === 'StringLiteral' ? content(n) : n.type === 'NumericLiteral' ? String(n.value) : ANY);

    /** The variable and fields an expression names; undefined when it starts with a call. */
    const place = (n: LuaNode, scopes: readonly Scope[]): Place | undefined => {
      if (n.type === 'Identifier') return lookup(n.name as string, scopes);
      if (n.type !== 'MemberExpression' && n.type !== 'IndexExpression') return undefined;
      const base = place(n.base as LuaNode, scopes);
      if (!base) return undefined;
      const seg = n.type === 'MemberExpression' ? ((n.identifier as LuaNode).name as string) : segment(n.index as LuaNode);
      return { root: base.root, path: [...base.path, seg] };
    };

    const func = (n: LuaNode, name: Place | undefined, method: Place | undefined, scopes: readonly Scope[]) => {
      if (name) push(defs, name.root, { path: name.path, expr: n, into: [] });
      const names = name ? [keyOf(name)] : [];
      const inner = [...scopes, new Map<string, Place>()];
      if (method) inner[inner.length - 1]!.set('self', method);
      (n.parameters as LuaNode[]).forEach((p, index) => {
        if (p.type === 'Identifier') params.set(declare(p.name as string, inner).root, { names, index });
      });
      block(n.body as LuaNode[], inner, n);
    };

    const block = (body: readonly LuaNode[], scopes: readonly Scope[], fn: LuaNode | string) => {
      const inner = [...scopes, new Map<string, Place>()];
      for (const s of body) visit(s, inner, fn);
    };

    const assign = (target: Place | undefined, expr: LuaNode | undefined, into: Path, scopes: readonly Scope[], fn: LuaNode | string) => {
      if (!expr) return;
      if (expr.type === 'FunctionDeclaration') func(expr, target, undefined, scopes);
      else {
        visit(expr, scopes, fn);
        if (target) push(defs, target.root, { path: target.path, expr, into });
      }
    };

    const visit = (n: unknown, scopes: readonly Scope[], fn: LuaNode | string): void => {
      if (Array.isArray(n)) return n.forEach((x) => visit(x, scopes, fn));
      if (!isNode(n)) return;
      switch (n.type) {
        case 'StringLiteral':
          literals.set(n, { file, text: content(n) });
          return;
        case 'Identifier':
          places.set(n, lookup(n.name as string, scopes));
          return;
        case 'MemberExpression':
        case 'IndexExpression': {
          const p = place(n, scopes);
          if (p) places.set(n, p);
          visit(n.base, scopes, fn);
          if (n.type === 'IndexExpression') {
            if ((n.index as LuaNode).type === 'StringLiteral') keys.add(content(n.index as LuaNode));
            visit(n.index, scopes, fn);
            if ((n.index as LuaNode).type !== 'NumericLiteral' && (n.index as LuaNode).type !== 'StringLiteral') lookups.push(n.index as LuaNode);
          }
          return;
        }
        case 'LocalStatement':
        case 'AssignmentStatement': {
          const vars = n.variables as LuaNode[];
          const init = n.init as LuaNode[];
          // `local x = x`: the value is read before the new name exists.
          const targets = n.type === 'AssignmentStatement' ? vars.map((v) => (visit(v, scopes, fn), place(v, scopes))) : vars.map((v) => ({ root: `${v.name as string}@${++locals}`, path: [] }));
          init.forEach((x, i) => assign(targets[i], x, [], scopes, fn));
          if (n.type === 'LocalStatement') vars.forEach((v, i) => scopes[scopes.length - 1]!.set(v.name as string, targets[i]!));
          return;
        }
        case 'FunctionDeclaration': {
          const id = n.identifier as LuaNode | null;
          if (!id) return func(n, undefined, undefined, scopes);
          const name = n.isLocal ? declare(id.name as string, scopes) : place(id, scopes);
          const method = id.type === 'MemberExpression' && id.indexer === ':' ? place(id.base as LuaNode, scopes) : undefined;
          return func(n, name, method, scopes);
        }
        case 'ForGenericStatement': {
          const iter = (n.iterators as LuaNode[])[0];
          visit(n.iterators, scopes, fn);
          const inner = [...scopes, new Map<string, Place>()];
          const vars = (n.variables as LuaNode[]).map((v) => declare(v.name as string, inner));
          const over = iter?.type === 'CallExpression' ? (iter.arguments as LuaNode[])[0] : undefined;
          if (over && vars[1]) push(defs, vars[1].root, { path: [], expr: over, into: [ANY] });
          return block(n.body as LuaNode[], inner, fn);
        }
        case 'ForNumericStatement': {
          visit([n.start, n.end, n.step], scopes, fn);
          const inner = [...scopes, new Map<string, Place>()];
          declare((n.variable as LuaNode).name as string, inner);
          return block(n.body as LuaNode[], inner, fn);
        }
        case 'RepeatStatement':
        case 'WhileStatement':
        case 'IfClause':
        case 'ElseifClause':
          visit(n.condition, scopes, fn);
          return block(n.body as LuaNode[], scopes, fn);
        case 'ElseClause':
        case 'DoStatement':
          return block(n.body as LuaNode[], scopes, fn);
        case 'TableKeyString':
          keys.add((n.key as LuaNode).name as string);
          return visit(n.value, scopes, fn);
        case 'TableKey':
          visit([n.key, n.value], scopes, fn);
          if ((n.key as LuaNode).type === 'StringLiteral') keys.add(content(n.key as LuaNode));
          return;
        case 'ReturnStatement':
          visit(n.arguments, scopes, fn);
          for (const a of n.arguments as LuaNode[]) push(returns, fn, a);
          return;
        case 'BinaryExpression': {
          visit([n.left, n.right], scopes, fn);
          if (n.operator !== '==' && n.operator !== '~=') return;
          const [l, r] = [n.left as LuaNode, n.right as LuaNode];
          if (r.type === 'StringLiteral') push(compared, content(r), l);
          if (l.type === 'StringLiteral') push(compared, content(l), r);
          return;
        }
        case 'CallExpression':
        case 'StringCallExpression':
        case 'TableCallExpression': {
          const args = n.type === 'CallExpression' ? (n.arguments as LuaNode[]) : [(n.argument ?? n.arguments) as LuaNode];
          visit(n.base, scopes, fn);
          visit(args, scopes, fn);
          const base = n.base as LuaNode;
          if (putsOnScreen(base) && args[0]) screen.push(args[0]);
          const p = place(base, scopes);
          const name = p ? [p.root, ...p.path].join('.') : '';
          if ((name === 'string.find' || name === 'string.match') && args[0] && args[1]) searches.push({ text: args[0], pattern: args[1] });
          else if (base.type === 'MemberExpression' && base.indexer === ':' && ['find', 'match'].includes((base.identifier as LuaNode).name as string) && args[0]) searches.push({ text: base.base as LuaNode, pattern: args[0] });
          if (!p) return;
          push(calls, keyOf(p), args);
          if (p.root === 'table' && p.path[0] === 'insert' && args.length > 1) {
            const list = place(args[0]!, scopes);
            if (list) push(defs, list.root, { path: [...list.path, ANY], expr: args[args.length - 1]!, into: [] });
          }
          return;
        }
        default:
          for (const [k, v] of Object.entries(n)) if (k !== 'range' && k !== 'type') visit(v, scopes, fn);
      }
    };
    modules.push(file);
    block(parseLua(code).body as LuaNode[], [], `file:${file}`);
  };

  for (const s of scripts) {
    try {
      readScript(s.path, s.bytes);
    } catch {
      // A script the parser refuses is reported by the adapter; the others are still followed.
    }
  }

  if (screen.length === 0) return undefined;

  /** Follows expressions back to every string literal they can hold. */
  const follow = (start: readonly LuaNode[], found: (n: LuaNode) => void, called?: (n: LuaNode) => void) => {
    const done = new Set<string>();
    const exprs = new Map<LuaNode, Set<string>>();
    const queue: [LuaNode, Path][] = start.map((n) => [n, []]);
    const variable = (p: Place, rest: Path) => {
      const want = [...p.path, ...rest];
      if (want.length > MAX_DEPTH) return;
      const id = keyOf({ root: p.root, path: want });
      if (done.has(id)) return;
      done.add(id);
      for (const d of defs.get(p.root) ?? []) {
        if (d.path.length > want.length) continue;
        if (d.path.every((s, i) => s === ANY || want[i] === ANY || s === want[i])) queue.push([d.expr, [...d.into, ...want.slice(d.path.length)]]);
      }
      const param = params.get(p.root);
      if (param) for (const name of param.names) for (const args of calls.get(name) ?? []) if (args[param.index]) queue.push([args[param.index]!, want]);
    };
    for (let item = queue.pop(); item; item = queue.pop()) {
      const [n, rest] = item;
      const seen = exprs.get(n) ?? new Set<string>();
      const id = rest.join('\0');
      if (seen.has(id)) continue;
      exprs.set(n, seen.add(id));
      switch (n.type) {
        case 'StringLiteral':
          if (rest.length === 0) found(n);
          break;
        case 'Identifier': {
          variable(places.get(n)!, rest);
          break;
        }
        case 'MemberExpression':
        case 'IndexExpression': {
          const p = places.get(n);
          if (p) variable(p, rest);
          else {
            const index = n.index as LuaNode | undefined;
            const seg = n.type === 'MemberExpression' ? ((n.identifier as LuaNode).name as string) : index!.type === 'StringLiteral' ? literals.get(index!)!.text : ANY;
            queue.push([n.base as LuaNode, [seg, ...rest]]);
          }
          break;
        }
        case 'BinaryExpression':
          if (n.operator === '..') queue.push([n.left as LuaNode, []], [n.right as LuaNode, []]);
          break;
        case 'LogicalExpression':
          // `a and b` gives b (or a false value); `a or b` gives either.
          if (n.operator === 'or') queue.push([n.left as LuaNode, rest]);
          queue.push([n.right as LuaNode, rest]);
          break;
        case 'FunctionDeclaration':
          if (rest[0] === CALL) for (const r of returns.get(n) ?? []) queue.push([r, rest.slice(1)]);
          break;
        case 'TableConstructorExpression': {
          if (rest.length === 0) break;
          let list = 0;
          for (const f of n.fields as LuaNode[]) {
            const key = f.key as LuaNode | undefined;
            const seg =
              f.type === 'TableValue' ? String(++list) : f.type === 'TableKeyString' ? (key!.name as string) : key!.type === 'StringLiteral' ? literals.get(key!)!.text : key!.type === 'NumericLiteral' ? String(key!.value) : ANY;
            if (seg === rest[0] || seg === ANY || rest[0] === ANY) queue.push([f.value as LuaNode, rest.slice(1)]);
          }
          break;
        }
        case 'CallExpression':
        case 'StringCallExpression': {
          called?.(n);
          const args = n.type === 'CallExpression' ? (n.arguments as LuaNode[]) : [n.argument as LuaNode];
          const base = n.base as LuaNode;
          const p = places.get(base);
          const name = p ? [p.root, ...p.path].join('.') : '';
          if (name === 'table.concat') {
            if (args[0]) queue.push([args[0], [ANY]]);
            if (args[1]) queue.push([args[1], []]);
          } else if (Object.hasOwn(TEXT_ARGS, name)) {
            for (const i of TEXT_ARGS[name]!) if (args[i]) queue.push([args[i]!, []]);
          } else if (name === 'require' || name === 'dofile') {
            const file = args[0]?.type === 'StringLiteral' ? literals.get(args[0])!.text.replaceAll('.', '/').toLowerCase() : undefined;
            for (const m of modules) if (file === undefined || m.toLowerCase().replace(/\.lua$/, '').endsWith(file)) for (const r of returns.get(`file:${m}`) ?? []) queue.push([r, rest]);
          } else if (base.type === 'MemberExpression' && base.indexer === ':' && Object.hasOwn(TEXT_ARGS, `string.${(base.identifier as LuaNode).name as string}`)) {
            queue.push([base.base as LuaNode, []]);
            for (const i of TEXT_ARGS[`string.${(base.identifier as LuaNode).name as string}`]!) if (i > 0 && args[i - 1]) queue.push([args[i - 1]!, []]);
          } else queue.push([base, [CALL, ...rest]]);
          break;
        }
      }
    }
  };

  const out = new Map(scripts.map((s): [string, LuaUse] => [s.path, { shown: new Set(), decides: new Set(), sought: new Set() }]));
  const at = (n: LuaNode) => out.get(literals.get(n)!.file)!;
  follow(screen, (n) => at(n).shown.add(n.range[0]));
  const decides = (n: LuaNode) => at(n).decides.add(n.range[0]);
  follow(lookups, (n) => {
    if (keys.has(literals.get(n)!.text)) decides(n);
  });
  for (const [text, exprs] of compared) {
    follow(exprs, (n) => {
      if (literals.get(n)!.text === text) decides(n);
    });
  }
  for (const { text, pattern } of searches) {
    let onScreen = false;
    follow([text], () => {}, (n) => (onScreen ||= readsScreen(n)));
    if (onScreen) follow([pattern], (n) => at(n).sought.add(n.range[0]));
  }
  return out;
}
