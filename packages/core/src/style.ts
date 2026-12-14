// style.yaml, SPEC §4 ("QA toggles, quote and dash style, forbidden words") and §9 (M4).
//
// Every field is optional; a missing file means the defaults (from the language pack, if any).
//
//   pack: en              # language pack; default: the pack of the target language, if there
//                         # is one; "none" turns packs off
//   quotes: "“”"          # opening and closing quote; 4 characters add the inner pair: "“”‘’"
//   dash: "—"             # the dash between words (a spaced hyphen or another dash is flagged)
//   ellipsis: "…"         # "…" (one character) or "..." (three dots)
//   apostrophe: "’"       # the apostrophe inside words
//   length_ratio: 1.8     # warn when the target is longer than this ratio of the source
//   length_min_source: 10 # ... for sources of at least this many characters
//   rules:                # severity per rule id: error, warning or off
//     same-as-source: off
//   forbidden:            # words and phrases that must not appear in the target (error)
//     - { word: utilize, use: use }
//     - { word: in order to, use: to, exact: true }
//     - { word: utilize, use: use, allow: [utility] }
//
// Forbidden words match inflected forms (stem matching, terms.ts) unless `exact: true`. `allow`
// lists forms the stem also catches but that are correct words; they are never flagged.
// A pack's own forbidden words are kept, and the file's are added to them.
import { parse } from 'yaml';
import { CoreError, type CoreMessage, type MessageParams } from './messages.ts';

export const STYLE_FILE = 'style.yaml';

export type RuleSetting = 'error' | 'warning' | 'off';

export interface ForbiddenWord {
  word: string;
  /** The wanted replacement; may be empty. */
  use: string;
  /** Match the word only as written (no inflected forms). */
  exact?: boolean;
  /** Forms the stem also catches that are correct words; never flagged (case is ignored). */
  allow?: string[];
}

/** Typography and length settings; undefined means the check is off. */
export interface StyleSettings {
  quotes?: string;
  dash?: string;
  ellipsis?: string;
  apostrophe?: string;
  lengthRatio?: number;
  lengthMinSource?: number;
}

export interface StyleConfig extends StyleSettings {
  /** Pack id; undefined: by target language; 'none': no pack. */
  pack?: string;
  rules: Record<string, RuleSetting>;
  forbidden: ForbiddenWord[];
}

export const EMPTY_STYLE: StyleConfig = { rules: {}, forbidden: [] };

/** style.yaml problems, as codes for the UI and English for developers (like ProjectConfigError). */
export class StyleError extends CoreError {
  readonly issues: CoreMessage[];
  constructor(problems: string[], issues: CoreMessage[]) {
    super('style.invalid', { count: issues.length }, `style.yaml: ${problems.join('; ')}`);
    this.name = 'StyleError';
    this.issues = issues;
  }
}

const FIELDS = ['pack', 'quotes', 'dash', 'ellipsis', 'apostrophe', 'length_ratio', 'length_min_source', 'rules', 'forbidden'];
const SETTINGS: RuleSetting[] = ['error', 'warning', 'off'];
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Parses style.yaml. `known` lists the rule ids a `rules:` entry and the packs `pack:` may name. */
export function parseStyleYaml(text: string, known: { rules: readonly string[]; packs: readonly string[] }): StyleConfig {
  let doc: unknown;
  try {
    doc = parse(text);
  } catch (e) {
    const detail = (e as Error).message.split('\n')[0] ?? '';
    throw new StyleError([`not valid YAML: ${detail}`], [{ code: 'style.invalidYaml', params: { detail } }]);
  }
  if (doc === null || doc === undefined) return { ...EMPTY_STYLE, rules: {}, forbidden: [] };
  const problems: string[] = [];
  const issues: CoreMessage[] = [];
  const bad = (code: string, params: MessageParams, msg: string) => {
    problems.push(msg);
    issues.push({ code, params });
  };
  if (!isObj(doc)) throw new StyleError(['the file must be a mapping of fields'], [{ code: 'style.notMapping', params: { field: 'style.yaml' } }]);
  for (const k of Object.keys(doc)) if (!FIELDS.includes(k)) bad('style.unknownField', { field: k }, `unknown field "${k}"`);

  const out: StyleConfig = { rules: {}, forbidden: [] };
  const text1 = (field: string, lengths: number[]): string | undefined => {
    const v = doc[field];
    if (v === undefined || v === null) return undefined;
    if (typeof v !== 'string' || !lengths.includes([...v].length)) {
      bad('style.chars', { field, count: lengths.join(', ') }, `${field} must be text of ${lengths.join(' or ')} characters`);
      return undefined;
    }
    return v;
  };
  const pack = doc.pack;
  if (pack !== undefined && pack !== null) {
    if (typeof pack !== 'string' || pack.trim() === '') bad('style.notText', { field: 'pack' }, 'pack must be text');
    else if (pack.trim() !== 'none' && !known.packs.includes(pack.trim())) {
      bad('style.unknownPack', { value: pack.trim(), values: ['none', ...known.packs].join(', ') }, `unknown pack "${pack.trim()}"`);
    } else out.pack = pack.trim();
  }
  const quotes = text1('quotes', [2, 4]);
  if (quotes !== undefined) out.quotes = quotes;
  const dash = text1('dash', [1]);
  if (dash !== undefined) out.dash = dash;
  const ellipsis = text1('ellipsis', [1, 3]);
  if (ellipsis !== undefined) {
    if (ellipsis !== '…' && ellipsis !== '...') bad('style.ellipsis', {}, 'ellipsis must be "…" or "..."');
    else out.ellipsis = ellipsis;
  }
  const apostrophe = text1('apostrophe', [1]);
  if (apostrophe !== undefined) out.apostrophe = apostrophe;
  for (const [field, key, min] of [['length_ratio', 'lengthRatio', 1], ['length_min_source', 'lengthMinSource', 0]] as const) {
    const v = doc[field];
    if (v === undefined || v === null) continue;
    if (typeof v !== 'number' || !(v >= min)) bad('style.number', { field, min }, `${field} must be a number of at least ${min}`);
    else out[key] = v;
  }
  if (doc.rules !== undefined && doc.rules !== null) {
    if (!isObj(doc.rules)) bad('style.notMapping', { field: 'rules' }, 'rules must be a mapping');
    else {
      for (const [id, v] of Object.entries(doc.rules)) {
        if (!known.rules.includes(id)) bad('style.unknownRule', { field: `rules.${id}` }, `rules: unknown rule "${id}"`);
        else if (typeof v !== 'string' || !SETTINGS.includes(v as RuleSetting)) {
          bad('style.oneOf', { field: `rules.${id}`, values: SETTINGS.join(', ') }, `rules.${id} must be one of ${SETTINGS.join(', ')}`);
        } else out.rules[id] = v as RuleSetting;
      }
    }
  }
  if (doc.forbidden !== undefined && doc.forbidden !== null) {
    if (!Array.isArray(doc.forbidden)) bad('style.notList', { field: 'forbidden' }, 'forbidden must be a list');
    else {
      doc.forbidden.forEach((f: unknown, i) => {
        const where = `forbidden[${i}]`;
        if (typeof f === 'string' && f.trim() !== '') return void out.forbidden.push({ word: f.trim(), use: '' });
        if (!isObj(f) || typeof f.word !== 'string' || f.word.trim() === '') {
          return void bad('style.forbiddenWord', { field: where }, `${where} must be a word or { word, use }`);
        }
        const use = f.use === undefined || f.use === null ? '' : String(f.use).trim();
        const word: ForbiddenWord = { word: f.word.trim(), use };
        if (f.exact === true) word.exact = true;
        if (f.allow !== undefined && f.allow !== null) {
          if (!Array.isArray(f.allow) || !f.allow.every((a) => typeof a === 'string' && a.trim() !== '')) {
            return void bad('style.notList', { field: `${where}.allow` }, `${where}.allow must be a list of words`);
          }
          word.allow = f.allow.map((a: string) => a.trim());
        }
        out.forbidden.push(word);
      });
    }
  }
  if (issues.length > 0) throw new StyleError(problems, issues);
  return out;
}
