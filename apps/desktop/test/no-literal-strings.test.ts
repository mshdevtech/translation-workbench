// M3b automated check: no user-visible string is written directly in the UI code (SPEC §8).
// Parses every .ts/.tsx file under src/ with @babel/parser (TypeScript 7 has no JS compiler API)
// and reports:
//  - JSX text containing a letter;
//  - string or template literals with a letter in user-visible JSX attributes (title,
//    placeholder, aria-label, alt, label, help, text) or object properties (headerName,
//    headerTooltip, label, title, placeholder, tooltip, help, text);
//  - `{'…'}` or `{`…`}` with a letter as JSX children;
//  - `new Error('…')` with a letter (the UI uses message codes);
// It also checks that every literal key passed to t() exists in en.json, that every <button>,
// <select>, <input> and <textarea> sits inside a <Tip> (or is our Button with a `help` prop), and
// that every grid column with a header has a header tooltip.
import { parse } from '@babel/parser';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '../src/i18n/en.json';

const SRC = path.resolve(import.meta.dirname, '../src');
const files = (fs.readdirSync(SRC, { recursive: true }) as string[])
  .map((f) => path.join(SRC, f))
  .filter((f) => /\.(ts|tsx)$/.test(f) && !f.endsWith('.d.ts'));

const LETTER = /\p{L}/u;
const USER_ATTRS = new Set(['title', 'placeholder', 'aria-label', 'alt', 'label', 'help', 'text']);
const USER_PROPS = new Set(['headerName', 'headerTooltip', 'label', 'title', 'placeholder', 'tooltip', 'help', 'text']);
const CONTROLS = new Set(['button', 'select', 'input', 'textarea']);
const CALLS_WITH_TEXT_OK = new Set(['t', 'includes', 'startsWith', 'endsWith', 'indexOf', 'split', 'replace', 'log', 'warn', 'error', 'debug']);

type Node = { type: string; loc?: { start: { line: number } }; [k: string]: unknown };
interface Finding {
  file: string;
  line: number;
  what: string;
}

const isNode = (v: unknown): v is Node => typeof v === 'object' && v !== null && typeof (v as Node).type === 'string';
const literalText = (e: unknown): string | undefined => {
  if (!isNode(e)) return undefined;
  if (e.type === 'StringLiteral') return e.value as string;
  if (e.type === 'TemplateLiteral') return (e.quasis as Node[]).map((q) => (q.value as { cooked: string }).cooked).join(' ');
  if (e.type === 'JSXExpressionContainer') return literalText(e.expression);
  return undefined;
};
const jsxName = (n: Node): string => {
  const name = n.name as Node;
  return name.type === 'JSXIdentifier' ? (name.name as string) : '';
};
const keyName = (k: unknown): string => (isNode(k) ? ((k.name as string) ?? (k.value as string) ?? '') : '');

export function scan(file: string, code = fs.readFileSync(file, 'utf8')) {
  const ast = parse(code, { sourceType: 'module', plugins: ['typescript', 'jsx'] });
  const rel = path.relative(SRC, file).split(path.sep).join('/');
  const literals: Finding[] = [];
  const keys: Finding[] = [];
  const noHelp: Finding[] = [];
  const line = (n: Node) => n.loc?.start.line ?? 0;

  const visit = (n: Node, parents: Node[]) => {
    switch (n.type) {
      case 'JSXText':
        if (LETTER.test(n.value as string)) literals.push({ file: rel, line: line(n), what: `JSX text "${(n.value as string).trim().slice(0, 40)}"` });
        break;
      case 'JSXExpressionContainer': {
        const parent = parents[parents.length - 1];
        if (parent && (parent.type === 'JSXElement' || parent.type === 'JSXFragment')) {
          const s = literalText(n.expression);
          if (s !== undefined && LETTER.test(s)) literals.push({ file: rel, line: line(n), what: `JSX literal "${s.slice(0, 40)}"` });
        }
        break;
      }
      case 'JSXAttribute': {
        const name = keyName(n.name);
        const s = literalText(n.value);
        if (USER_ATTRS.has(name) && s !== undefined && LETTER.test(s)) literals.push({ file: rel, line: line(n), what: `${name}="${s.slice(0, 40)}"` });
        break;
      }
      case 'ObjectProperty': {
        const name = keyName(n.key);
        const s = literalText(n.value);
        if (USER_PROPS.has(name) && s !== undefined && LETTER.test(s)) literals.push({ file: rel, line: line(n), what: `${name}: "${s.slice(0, 40)}"` });
        break;
      }
      case 'NewExpression': {
        const callee = n.callee as Node;
        const s = literalText((n.arguments as Node[])[0]);
        if (callee.type === 'Identifier' && callee.name === 'Error' && s !== undefined && LETTER.test(s)) {
          literals.push({ file: rel, line: line(n), what: `new Error("${s.slice(0, 40)}")` });
        }
        break;
      }
      case 'CallExpression': {
        const callee = n.callee as Node;
        const name = callee.type === 'Identifier' ? callee.name : callee.type === 'MemberExpression' ? keyName(callee.property) : '';
        const arg = (n.arguments as Node[])[0];
        if (name === 't' && arg?.type === 'StringLiteral' && !((arg.value as string) in en)) keys.push({ file: rel, line: line(n), what: `missing key "${arg.value}"` });
        // A phrase (letters and a space) passed to any other call may end up on screen, such as a
        // native dialog title. String tests and logging are allowed.
        if (!CALLS_WITH_TEXT_OK.has(name)) {
          for (const a of n.arguments as Node[]) {
            // A template is judged piece by piece: `versions/${id}/sources` is a path, not a phrase.
            const pieces = isNode(a) && a.type === 'TemplateLiteral' ? (a.quasis as Node[]).map((q) => (q.value as { cooked: string }).cooked) : [literalText(a)];
            const s = pieces.find((p) => p !== undefined && LETTER.test(p) && / /.test(p.trim()));
            if (s !== undefined) literals.push({ file: rel, line: line(n), what: `${name}("${s.slice(0, 40)}")` });
          }
        }
        break;
      }
      case 'JSXOpeningElement': {
        const tag = jsxName(n);
        const attrs = (n.attributes as Node[]).filter((a) => a.type === 'JSXAttribute').map((a) => keyName(a.name));
        if (CONTROLS.has(tag)) {
          const typeAttr = (n.attributes as Node[]).find((a) => a.type === 'JSXAttribute' && keyName(a.name) === 'type');
          const hidden = literalText(typeAttr?.value) === 'hidden';
          // parents: [..., JSXElement(Tip), JSXElement(this)]; look above our own element.
          const tipAbove = parents.slice(0, -1).some((p) => p.type === 'JSXElement' && jsxName(p.openingElement as Node) === 'Tip');
          if (!hidden && !tipAbove) noHelp.push({ file: rel, line: line(n), what: `<${tag}> without a Tip` });
        }
        if (tag === 'Button' && !attrs.includes('help')) noHelp.push({ file: rel, line: line(n), what: '<Button> without help' });
        break;
      }
      case 'ObjectExpression': {
        const names = (n.properties as Node[]).map((p) => keyName(p.key));
        if (names.includes('headerName') && !names.includes('headerTooltip')) noHelp.push({ file: rel, line: line(n), what: 'column without headerTooltip' });
        break;
      }
    }
    for (const [k, v] of Object.entries(n)) {
      if (k === 'loc' || k === 'leadingComments' || k === 'trailingComments' || k === 'extra') continue;
      if (Array.isArray(v)) for (const c of v) if (isNode(c)) visit(c, [...parents, n]);
      if (isNode(v)) visit(v, [...parents, n]);
    }
  };
  visit(ast.program as unknown as Node, []);
  return { literals, keys, noHelp };
}

const results = files.map((f) => scan(f));
const fmt = (list: Finding[]) => list.map((f) => `${f.file}:${f.line} ${f.what}`);

describe('UI code has no user-visible literal strings (M3b)', () => {
  it('scans the UI sources', () => {
    expect(files.length).toBeGreaterThan(10);
  });

  it('has no literal user-visible text', () => {
    expect(fmt(results.flatMap((r) => r.literals))).toEqual([]);
  });

  it('uses only keys that exist in en.json', () => {
    expect(fmt(results.flatMap((r) => r.keys))).toEqual([]);
  });

  it('gives every control and column a help popup', () => {
    expect(fmt(results.flatMap((r) => r.noHelp))).toEqual([]);
  });

  it('catches literals, missing keys and controls without help (self-test)', () => {
    const r = scan(
      path.join(SRC, 'probe.tsx'),
      'export const X = () => <div title="Hello">World{t("no.such.key")}<button>Go</button><Tip text={x}><button>{y}</button></Tip></div>;\nconst c = { headerName: "Name" };\npick("Open a folder", "ok"); s.includes("a b");\n',
    );
    expect(fmt(r.literals)).toEqual(['probe.tsx:1 title="Hello"', 'probe.tsx:1 JSX text "World"', 'probe.tsx:1 JSX text "Go"', 'probe.tsx:2 headerName: "Name"', 'probe.tsx:3 pick("Open a folder")']);
    expect(fmt(r.keys)).toEqual(['probe.tsx:1 missing key "no.such.key"']);
    expect(fmt(r.noHelp)).toEqual(['probe.tsx:1 <button> without a Tip', 'probe.tsx:2 column without headerTooltip']);
  });
});
