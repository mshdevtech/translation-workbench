// What kind of code a piece of markup is, and which tags of a text are broken (§9). A finding blocks
// export only when the text itself is damaged: a tag left open, closed twice or cut, or a value
// (%n, %d) or a `||` that is missing, extra or moved. Another colour or link is only a warning.
import { protectedSpans } from './replace.ts';

export type Span = readonly [number, number];

/** `[[col:red]]`, `</b>`, and the brackets of `<Empty>`, whose word is ordinary text. */
export const isTag = (code: string) => code.startsWith('[[') || code.startsWith('<') || code === '>';
export const isValue = (code: string) => code.startsWith('%');
export const isSeparator = (code: string) => code === '||';
/** `%+n` and `%n` show the same value, with or without its sign. */
export const unsigned = (code: string) => code.replace(/^%[+-]/, '%');

const NO_PAIR = new Set(['br', 'img', 'p', 'li']);

/** Tags without their pair and pieces of cut tags, each with a name for comparing two texts. */
function unpaired(text: string): { name: string; span: Span }[] {
  const out: { name: string; span: Span }[] = [];
  const open: { tag: string; span: Span }[] = [];
  let rest = text;
  for (const span of protectedSpans(text)) {
    const code = text.slice(...span);
    rest = rest.slice(0, span[0]) + ' '.repeat(code.length) + rest.slice(span[1]);
    const m = /^(\[\[|<)(\/?)([^\]\s:=>/]+)/.exec(code);
    if (!isTag(code) || !m || code.endsWith('/>')) continue;
    const tag = m[1]! + m[3]!.toLowerCase();
    if (NO_PAIR.has(m[3]!.toLowerCase())) continue;
    if (!m[2]) open.push({ tag, span });
    else {
      const at = open.findLastIndex((o) => o.tag === tag);
      if (at === -1) out.push({ name: `close ${tag}`, span });
      else open.splice(at, 1);
    }
  }
  out.push(...open.map((o) => ({ name: `open ${o.tag}`, span: o.span })));
  for (const m of rest.matchAll(/\[\[|\]\]/g)) out.push({ name: m[0], span: [m.index, m.index + 2] });
  return out;
}

/** Broken tags of the translation, as ranges. What is broken in the original the same way is not counted. */
export function brokenTags(source: string, target: string): Span[] {
  const allowed = new Map<string, number>();
  for (const { name } of unpaired(source)) allowed.set(name, (allowed.get(name) ?? 0) + 1);
  return unpaired(target)
    .filter(({ name }) => {
      const left = allowed.get(name) ?? 0;
      allowed.set(name, left - 1);
      return left <= 0;
    })
    .map((x) => x.span)
    .sort((a, b) => a[0] - b[0]);
}
