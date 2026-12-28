// DeepL module and spend control, SPEC §7 (M5).
//
// Pure TypeScript: all network goes through an injected DeeplTransport. In the app the transport
// calls Rust commands (DeepL blocks browser calls); in tests it is a fake; in the CLI it is fetch.
//
// Flow: plan (dry run, no cost) → confirm → run in batches behind the caps → drafts in `mt.deepl`.
//  - Scope: untranslated rows that autoprepare does not skip, in the chosen files; rows an exact
//    TM match would fill are left for autoprepare. One request per distinct text.
//  - Input: the source or a reference; rows whose reference is empty fall back to the source
//    (option). Each part between `||` is sent separately; markup is masked as tags and sent with
//    tag_handling=xml, so tags are not billed; whitespace at the ends is trimmed (it is billed) and
//    put back after. Spaces next to tags that DeepL drops are repaired (DECISIONS M0, finding 2).
//  - Caps per run, per day (UTC) and per project are hard stops, checked before every batch
//    against the billed characters in the ledger; the account limit is read from /v2/usage.
//    A quota error (HTTP 456) stops the run. Everything translated so far is cached, so a stopped
//    run resumes for free.
//  - Cache: every translated text by hash of provider, language pair, glossary version and text.
//    Drafts are rebuilt from the cache on load, so the work file format (§4) does not change.
//  - Ledger: append-only, one line per run with estimated and billed characters.
import { skipReason } from './autoprepare.ts';
import type { DeeplSettings } from './config.ts';
import { joinPath, type ProjectFs, type ReadFs } from './fs.ts';
import { sourceHash } from './hash.ts';
import { maskMarkup, unmaskMarkup } from './mask.ts';
import { CoreError, type CoreMessage, messageOf } from './messages.ts';
import type { Unit } from './model.ts';
import type { Project } from './project.ts';
import type { Tm } from './tm.ts';

// ---------------------------------------------------------------- transport

export interface DeeplUsage {
  count: number;
  limit: number;
}

export interface DeeplGlossary {
  id: string;
  name: string;
  dictionaries: { source: string; target: string; entries: number }[];
}

export interface DeeplTranslateRequest {
  texts: string[];
  /** Lower-case language codes, e.g. "ru", "uk". */
  source: string;
  target: string;
  glossaryId?: string;
}

export interface DeeplTranslation {
  text: string;
  /** billed_characters reported by DeepL for this text. */
  billed: number;
}

/** An HTTP error from DeepL: 456 is the quota, 429 and 5xx are retried. */
export class DeeplHttpError extends CoreError {
  readonly status: number;
  constructor(status: number, detail: string) {
    super('deepl.http', { status, detail }, `DeepL HTTP ${status}: ${detail}`);
    this.name = 'DeeplHttpError';
    this.status = status;
  }
}

export interface DeeplTransport {
  usage(): Promise<DeeplUsage>;
  /** Supported languages, lower case (target codes like "en-gb" are also given as "en"). */
  languages(): Promise<{ source: string[]; target: string[] }>;
  glossaries(): Promise<DeeplGlossary[]>;
  /** The entries of one dictionary as TSV (used only to version the cache). */
  glossaryEntries(id: string, source: string, target: string): Promise<string>;
  translate(request: DeeplTranslateRequest): Promise<DeeplTranslation[]>;
}

export const DEEPL_PROVIDER = 'deepl';
export const DEEPL_DIR = '.cache/deepl';
const CACHE_PATH = `${DEEPL_DIR}/cache.jsonl`;
const LEDGER_PATH = `${DEEPL_DIR}/ledger.jsonl`;
/** DeepL accepts up to 50 texts per request. */
export const BATCH_TEXTS = 50;
export const SAMPLE_ROWS = 20;

// ---------------------------------------------------------------- segments

interface Segment {
  /** Masked text with the ends trimmed: what is sent and billed. Empty: nothing to send. */
  send: string;
  lead: string;
  trail: string;
  /** The masked text before trimming, for the space repair. */
  masked: string;
  tags: string[];
  /** The original part, returned as is when nothing is sent. */
  raw: string;
}

const TAG = /<(?:x|br|sep) id="\d+"\/>/g;
const codePoints = (s: string) => [...s].length;

function segment(raw: string): Segment {
  const { masked, tags } = maskMarkup(raw);
  // Whitespace and tags at the ends stay out of the request: whitespace is billed, and edge tags
  // (a closing colour tag, a trailing \n) come back exactly where they were.
  const lead = /^(?:\s|<(?:x|br|sep) id="\d+"\/>)*/u.exec(masked)![0];
  const trail = masked.length > lead.length ? /(?:\s|<(?:x|br|sep) id="\d+"\/>)*$/u.exec(masked.slice(lead.length))![0] : '';
  const body = masked.slice(lead.length, masked.length - trail.length);
  // Only letters make a text worth sending; tags, numbers and punctuation come back as they are.
  const send = /\p{L}/u.test(body.replace(TAG, '')) ? body : '';
  return { send, lead, trail, masked, tags, raw };
}

/** A text's parts between `||` (§7: split on ||), each masked. */
export function segmentsOf(text: string): Segment[] {
  return text.split('||').map(segment);
}

/** Billed characters for a sent text: tags are free with tag_handling=xml (DECISIONS M0). */
export function billableOf(send: string): number {
  return codePoints(send) - (send.match(TAG) ?? []).reduce((n, t) => n + t.length, 0);
}

/** The billable characters a machine run would need for a text (sum over its parts). */
export function deeplBillable(text: string): number {
  return segmentsOf(text).reduce((n, s) => n + (s.send ? billableOf(s.send) : 0), 0);
}

/**
 * Puts back a space next to a tag where the source had one and the translation lost it
 * (`<x id="3"/> for` came back as `<x id="3"/>для`).
 */
export function repairTagSpaces(sourceMasked: string, translated: string): string {
  let out = translated;
  for (const tag of new Set(sourceMasked.match(TAG) ?? [])) {
    const i = sourceMasked.indexOf(tag);
    const spaceBefore = i > 0 && /\s/u.test(sourceMasked[i - 1]!);
    const spaceAfter = /\s/u.test(sourceMasked[i + tag.length] ?? '');
    const j = out.indexOf(tag);
    if (j < 0) continue;
    if (spaceAfter && j + tag.length < out.length && !/\s/u.test(out[j + tag.length]!)) out = `${out.slice(0, j + tag.length)} ${out.slice(j + tag.length)}`;
    if (spaceBefore && j > 0 && !/\s/u.test(out[j - 1]!)) out = `${out.slice(0, j)} ${out.slice(j)}`;
  }
  return out;
}

function assemble(parts: Segment[], translated: (s: Segment) => string): string {
  return parts
    .map((s) => (s.send ? unmaskMarkup(s.lead + repairTagSpaces(s.masked, translated(s)) + s.trail, s.tags) : s.raw))
    .join('||');
}

// ---------------------------------------------------------------- cache and ledger

/** The cache key of a sent text: provider, language pair, glossary version, text. */
export const cacheKey = (source: string, target: string, glossary: string, send: string) =>
  sourceHash(JSON.stringify([DEEPL_PROVIDER, source, target, glossary, send]));
/** The same without the glossary version: drafts are found by the latest entry for the text. */
const baseKey = (source: string, target: string, send: string) => sourceHash(JSON.stringify([DEEPL_PROVIDER, source, target, send]));

export interface CacheEntry {
  /** cacheKey */
  k: string;
  /** baseKey */
  b: string;
  /** The translated masked text. */
  t: string;
  /** Billed characters when it was translated. */
  n: number;
  at: string;
}

export class DeeplCache {
  private readonly byKey = new Map<string, CacheEntry>();
  private readonly byBase = new Map<string, CacheEntry>();

  constructor(entries: readonly CacheEntry[] = []) {
    for (const e of entries) this.add(e);
  }

  get size(): number {
    return this.byKey.size;
  }

  add(e: CacheEntry): void {
    this.byKey.set(e.k, e);
    const prev = this.byBase.get(e.b);
    if (!prev || prev.at <= e.at) this.byBase.set(e.b, e);
  }

  get(key: string): CacheEntry | undefined {
    return this.byKey.get(key);
  }

  latest(base: string): CacheEntry | undefined {
    return this.byBase.get(base);
  }
}

async function readText(fs: ReadFs, path: string): Promise<string> {
  try {
    return new TextDecoder().decode(await fs.read(path));
  } catch {
    return '';
  }
}

async function appendLines(fs: ProjectFs, path: string, records: object[]): Promise<void> {
  if (records.length === 0) return;
  const old = await readText(fs, path);
  await fs.write(path, new TextEncoder().encode(old + records.map((r) => `${JSON.stringify(r)}\n`).join('')));
}

const jsonl = <T>(text: string): T[] =>
  text
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => JSON.parse(l) as T);

export async function loadDeeplCache(fs: ReadFs): Promise<DeeplCache> {
  return new DeeplCache(jsonl<CacheEntry>(await readText(fs, CACHE_PATH)));
}

/** Adds the results stored in another project folder; returns how many were new. */
export async function mergeDeeplCache(fs: ProjectFs, from: ReadFs): Promise<number> {
  const have = await loadDeeplCache(fs);
  const add = jsonl<CacheEntry>(await readText(from, CACHE_PATH)).filter((e) => have.get(e.k) === undefined);
  await appendLines(fs, CACHE_PATH, add);
  return add.length;
}

export type StopReason = 'cap-run' | 'cap-day' | 'cap-project' | 'account' | 'quota' | 'error';

export interface LedgerEntry {
  run: string;
  at: string;
  kind: 'sample' | 'run';
  /** Language pairs used, e.g. ["ru>uk", "en>uk"]. */
  pairs: string[];
  /** Rows that got a draft. */
  rows: number;
  /** Texts sent to DeepL, and texts served from the cache. */
  sent: number;
  cached: number;
  /** Characters estimated for the sent texts, and billed as DeepL reported. */
  estimated: number;
  billed: number;
  stopped?: StopReason;
}

export async function readLedger(fs: ReadFs): Promise<LedgerEntry[]> {
  return jsonl<LedgerEntry>(await readText(fs, LEDGER_PATH));
}

/** Billed characters so far today (UTC) and for the whole project, from the ledger. */
export function ledgerTotals(ledger: readonly LedgerEntry[], now: Date): { day: number; project: number } {
  const today = now.toISOString().slice(0, 10);
  let day = 0;
  let project = 0;
  for (const e of ledger) {
    project += e.billed;
    if (e.at.slice(0, 10) === today) day += e.billed;
  }
  return { day, project };
}

// ---------------------------------------------------------------- drafts

/**
 * Rebuilds `mt.deepl` for every row from the cache: a row has a draft when all its parts, read
 * from the source or from any reference, are in the cache (the latest translation wins).
 */
export function attachDrafts(project: Project, cache: DeeplCache): number {
  if (cache.size === 0) return 0;
  const target = project.config.languages.target.toLowerCase();
  const inputs: { lang: string; text: (u: Unit) => string | undefined }[] = [
    { lang: project.config.languages.source.toLowerCase(), text: (u) => u.source },
    ...project.config.languages.reference.map((r) => ({ lang: r.lang.toLowerCase(), text: (u: Unit) => u.refs[r.id] })),
  ];
  let n = 0;
  for (const f of project.files) {
    for (const u of f.units) {
      let best: { at: string; text: string } | undefined;
      for (const input of inputs) {
        const text = input.text(u);
        if (!text?.trim()) continue;
        const parts = segmentsOf(text);
        if (!parts.some((s) => s.send)) continue;
        const found = parts.map((s) => (s.send ? cache.latest(baseKey(input.lang, target, s.send)) : undefined));
        if (parts.some((s, i) => s.send && !found[i])) continue;
        const at = found.reduce((m, e) => (e && e.at > m ? e.at : m), '');
        if (!best || at > best.at) best = { at, text: assemble(parts, (s) => found[parts.indexOf(s)]!.t) };
      }
      if (best) {
        u.mt = { ...u.mt, [DEEPL_PROVIDER]: best.text };
        n++;
      } else if (u.mt[DEEPL_PROVIDER] !== undefined) {
        const { [DEEPL_PROVIDER]: _gone, ...rest } = u.mt;
        u.mt = rest;
      }
    }
  }
  return n;
}

/** §7 step 7: the user takes the draft into the target. Status `mt`, origin `deepl`. */
export function acceptDraft(unit: Unit): Unit {
  const draft = unit.mt[DEEPL_PROVIDER];
  if (!draft) return unit;
  return { ...unit, target: draft, status: 'mt', origin: 'deepl', sourceHash: sourceHash(unit.source), prevSource: '' };
}

// ---------------------------------------------------------------- plan (dry run)

export interface DeeplRunOptions {
  /** Leave out rows that already have a draft: from another input language they would be billed again. */
  skipDrafted?: boolean;
  /** `source` or a reference id. */
  input: string;
  fallbackToSource: boolean;
  /** Source file paths; all when omitted. */
  files?: string[];
  /** Sample mode: only the first N rows that need a request (§7 step 3: 20). */
  sample?: number;
  /**
   * Only these rows, as `file\u0000key` (M8 item 7: Translate from… on chosen rows). Chosen rows are
   * sent even when the TM has an exact match: the user asked for a machine draft of them.
   */
  rows?: string[];
}

interface PlannedText {
  key: string;
  base: string;
  source: string;
  send: string;
  billable: number;
}

interface PlannedRow {
  file: string;
  unit: Unit;
  source: string;
  parts: Segment[];
}

export interface DeeplPlan {
  options: DeeplRunOptions;
  target: string;
  /** Glossary used per input language (read-only), with its version for the cache key. */
  glossaries: Record<string, { id: string; name: string; version: string } | undefined>;
  rows: PlannedRow[];
  /** Distinct texts that need a request, by source language. */
  texts: PlannedText[];
  report: DeeplPlanReport;
}

export interface DeeplPlanReport {
  /** Rows in scope that will get a draft (from DeepL or the cache). */
  rows: number;
  /** Of these, rows that have no draft yet. */
  newRows: number;
  /** Rows that will have a draft when the first cap (or the account limit) stops the run; all of them when none does. */
  fits: number;
  /** Distinct texts to send, texts already in the cache, and the billable estimate of the texts to send. */
  texts: number;
  cachedTexts: number;
  billable: number;
  /** Rows per input language actually used, e.g. { ru: 688, en: 770 }. */
  byLanguage: Record<string, number>;
  /** Rows left out: no text in the input language (and no fallback), or an exact TM match (run autoprepare). */
  noInput: number;
  tmExact: number;
  /** Rows left out because their draft waits already (`skipDrafted`). */
  drafted: number;
  /** Rows a whole-project run would send, and its billable estimate (§7: how far the credit goes). */
  projectRows: number;
  projectBillable: number;
  usage: DeeplUsage | undefined;
  /** Input languages of this run that DeepL cannot translate into the target (the run is disabled). */
  unsupported: string[];
  /** Billed so far today and in the project (ledger), and the caps. */
  spent: { day: number; project: number };
  caps: DeeplSettings['caps'];
  /** Characters this run may bill before a cap or the account limit stops it, and which one. */
  allowance: number;
  limitedBy: StopReason | undefined;
}

async function resolveGlossary(
  transport: DeeplTransport,
  setting: string,
  source: string,
  target: string,
  all: DeeplGlossary[],
): Promise<{ id: string; name: string; version: string } | undefined> {
  if (setting === 'none') return undefined;
  const fits = all.filter((g) => g.dictionaries.some((d) => d.source.toLowerCase() === source && d.target.toLowerCase() === target));
  const pick = setting === 'auto' ? (fits.length === 1 ? fits[0] : undefined) : fits.find((g) => g.name === setting);
  if (!pick) return undefined;
  const entries = await transport.glossaryEntries(pick.id, source, target);
  return { id: pick.id, name: pick.name, version: `${pick.id}:${sourceHash(entries)}` };
}

/** The texts by input language, in the requests a run makes. */
function batchesOf(texts: readonly PlannedText[]): [string, PlannedText[]][] {
  const byLang = new Map<string, PlannedText[]>();
  for (const t of texts) byLang.set(t.source, [...(byLang.get(t.source) ?? []), t]);
  const out: [string, PlannedText[]][] = [];
  for (const [lang, list] of byLang) for (let i = 0; i < list.length; i += BATCH_TEXTS) out.push([lang, list.slice(i, i + BATCH_TEXTS)]);
  return out;
}

/** The texts a run sends before it would bill more than `allowance`. */
function textsWithin(texts: readonly PlannedText[], allowance: number): Set<string> {
  const out = new Set<string>();
  let sum = 0;
  for (const [, batch] of batchesOf(texts)) {
    sum += batch.reduce((n, t) => n + t.billable, 0);
    if (sum > allowance) break;
    for (const t of batch) out.add(t.key);
  }
  return out;
}

export async function planDeepl(
  fs: ReadFs,
  project: Project,
  transport: DeeplTransport,
  options: DeeplRunOptions,
  extra: { tm?: Tm; cache?: DeeplCache; now?: Date } = {},
): Promise<DeeplPlan> {
  const { config } = project;
  const target = config.languages.target.toLowerCase();
  const sourceLang = config.languages.source.toLowerCase();
  const ref = config.languages.reference.find((r) => r.id === options.input);
  if (options.input !== 'source' && !ref) throw new CoreError('deepl.unknownInput', { input: options.input }, `unknown input "${options.input}"`);
  const inputLang = ref ? ref.lang.toLowerCase() : sourceLang;
  const cache = extra.cache ?? (await loadDeeplCache(fs));
  const [usage, glossaryList, languages] = await Promise.all([
    transport.usage().catch(() => undefined),
    config.deeplSettings.glossary === 'none' ? Promise.resolve([] as DeeplGlossary[]) : transport.glossaries().catch(() => [] as DeeplGlossary[]),
    transport.languages().catch(() => undefined),
  ]);
  const glossaries: DeeplPlan['glossaries'] = {};
  for (const lang of new Set([inputLang, ...(options.fallbackToSource ? [sourceLang] : [])])) {
    glossaries[lang] = await resolveGlossary(transport, config.deeplSettings.glossary, lang, target, glossaryList);
  }
  const keyFor = (lang: string, send: string) => cacheKey(lang, target, glossaries[lang]?.version ?? '', send);

  const files = options.files ? new Set(options.files) : undefined;
  const rows: PlannedRow[] = [];
  const texts = new Map<string, PlannedText>();
  const cachedKeys = new Set<string>();
  const needed: string[][] = [];
  const byLanguage: Record<string, number> = {};
  let noInput = 0;
  let tmExact = 0;
  let drafted = 0;
  let projectRows = 0;
  let sampled = 0;
  const projectTexts = new Map<string, number>();
  const chosen = options.rows ? new Set(options.rows) : undefined;
  for (const f of project.files) {
    for (const u of f.units) {
      if (u.status !== 'untranslated' || skipReason(u) !== undefined) continue;
      if (chosen && !chosen.has(`${f.path}\u0000${u.key}`)) continue;
      if (!chosen && extra.tm?.exact(u.source)) {
        if (!files || files.has(f.path)) tmExact++;
        continue;
      }
      if (options.skipDrafted && u.mt.deepl) {
        if (!files || files.has(f.path)) drafted++;
        continue;
      }
      const refText = ref ? u.refs[ref.id] : undefined;
      const [lang, text] = ref
        ? refText?.trim()
          ? [inputLang, refText]
          : options.fallbackToSource
            ? [sourceLang, u.source]
            : [undefined, undefined]
        : [sourceLang, u.source];
      if (!lang || text === undefined) {
        if (!files || files.has(f.path)) noInput++;
        continue;
      }
      const parts = segmentsOf(text);
      const needs = parts.filter((s) => s.send && !cache.get(keyFor(lang, s.send)));
      projectRows++;
      for (const s of needs) projectTexts.set(keyFor(lang, s.send), billableOf(s.send));
      if (files && !files.has(f.path)) continue;
      if (options.sample !== undefined && needs.length > 0) {
        if (sampled >= options.sample) continue;
        sampled++;
      }
      rows.push({ file: f.path, unit: u, source: lang, parts });
      needed.push(needs.map((s) => keyFor(lang, s.send)));
      byLanguage[lang] = (byLanguage[lang] ?? 0) + 1;
      for (const s of parts) {
        if (!s.send) continue;
        const key = keyFor(lang, s.send);
        if (cache.get(key)) cachedKeys.add(key);
        else if (!texts.has(key)) texts.set(key, { key, base: baseKey(lang, target, s.send), source: lang, send: s.send, billable: billableOf(s.send) });
      }
    }
  }
  const billable = [...texts.values()].reduce((n, t) => n + t.billable, 0);
  const unsupported = languages
    ? [...new Set([...Object.keys(byLanguage), target])]
        .filter((l) => l !== AUTO_LANG)
        .filter((l) => (l === target ? !languages.target.includes(l) : !languages.source.includes(l)))
    : [];
  const spent = ledgerTotals(await readLedger(fs), extra.now ?? new Date());
  const caps = config.deeplSettings.caps;
  const left: [StopReason, number][] = [
    ['cap-run', caps.run],
    ['cap-day', caps.day - spent.day],
    ['cap-project', caps.project - spent.project],
  ];
  if (usage) left.push(['account', usage.limit - usage.count]);
  const [limitedBy, allowance] = left.reduce((a, b) => (b[1] < a[1] ? b : a));
  const fitting = textsWithin([...texts.values()], allowance);
  return {
    options,
    target,
    glossaries,
    rows,
    texts: [...texts.values()],
    report: {
      rows: rows.length,
      newRows: rows.filter((r) => !r.unit.mt.deepl).length,
      fits: needed.filter((keys) => keys.every((k) => fitting.has(k))).length,
      texts: texts.size,
      cachedTexts: cachedKeys.size,
      billable,
      byLanguage,
      noInput,
      tmExact,
      drafted,
      projectRows,
      projectBillable: [...projectTexts.values()].reduce((n, b) => n + b, 0),
      usage,
      unsupported,
      spent,
      caps,
      allowance: Math.max(0, allowance),
      limitedBy: billable > allowance ? limitedBy : undefined,
    },
  };
}

/** DeepL finds out the language itself: for a text whose language is not known. */
export const AUTO_LANG = 'auto';

/**
 * A dry run for one text that is not a row's stored input, such as what the editor shows. The same
 * cache, glossary, caps and ledger apply. No rows in the plan: there is nothing to translate.
 */
export function planText(fs: ReadFs, project: Project, transport: DeeplTransport, text: string, lang: string): Promise<DeeplPlan> {
  const unit: Unit = {
    key: '', file: '', source: text, refs: {}, bases: {}, mt: {}, target: '', status: 'untranslated', origin: '', sourceHash: '', prevSource: '', flags: [], note: '', extra: {},
  };
  const { config } = project;
  const one: Project = {
    ...project,
    config: { ...config, languages: { ...config.languages, source: lang } },
    files: [{ path: '', units: [unit] } as unknown as Project['files'][number]],
  };
  return planDeepl(fs, one, transport, { input: 'source', fallbackToSource: false });
}

/** Runs a planText plan and returns the translation, or undefined when the run stopped. */
export async function runText(...args: Parameters<typeof runDeepl>): Promise<{ text: string | undefined; result: DeeplRunResult }> {
  const result = await runDeepl(...args);
  return { text: args[2].rows[0]?.unit.mt[DEEPL_PROVIDER], result };
}

// ---------------------------------------------------------------- run

export interface DeeplRunResult {
  run: string;
  /** Rows that now have a draft. */
  rows: number;
  sent: number;
  cached: number;
  estimated: number;
  billed: number;
  /** Texts left untranslated because the run stopped; a new run resumes them. */
  left: number;
  stopped?: StopReason;
  error?: CoreMessage;
}

/**
 * Runs a plan: batches of up to 50 texts per language, each checked against the caps and the
 * account limit before it is sent (a hard stop), retried with backoff on 429 and 5xx, stopped on
 * 456 (quota). Each batch is cached as soon as it returns. Drafts go to `mt.deepl` only (§7 step 7).
 */
export async function runDeepl(
  fs: ProjectFs,
  project: Project,
  plan: DeeplPlan,
  transport: DeeplTransport,
  opts: { kind?: 'sample' | 'run'; now?: () => Date; sleep?: (ms: number) => Promise<void> } = {},
): Promise<DeeplRunResult> {
  const now = opts.now ?? (() => new Date());
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  if (plan.report.unsupported.length > 0) {
    throw new CoreError('deepl.unsupported', { languages: plan.report.unsupported.join(', ') }, `DeepL does not support: ${plan.report.unsupported.join(', ')}`);
  }
  const startedAt = now().toISOString();
  const run = `${startedAt.replace(/[-:.]/g, '')}-${(await readLedger(fs)).length + 1}`;
  const caps = project.config.deeplSettings.caps;
  const spent = ledgerTotals(await readLedger(fs), now());
  const usage = plan.report.usage;
  const cache = await loadDeeplCache(fs);
  let billed = 0;
  let estimated = 0;
  let sent = 0;
  let stopped: StopReason | undefined;
  let error: CoreMessage | undefined;
  const sentLangs = new Set<string>();

  const todo = plan.texts.filter((t) => !cache.get(t.key));
  outer: for (const [lang, batch] of batchesOf(todo)) {
    const est = batch.reduce((n, t) => n + t.billable, 0);
    const over: [StopReason, boolean][] = [
      ['cap-run', billed + est > caps.run],
      ['cap-day', spent.day + billed + est > caps.day],
      ['cap-project', spent.project + billed + est > caps.project],
      ['account', usage !== undefined && usage.count + billed + est > usage.limit],
    ];
    const hit = over.find(([, o]) => o);
    if (hit) {
      stopped = hit[0];
      break outer;
    }
    const glossary = plan.glossaries[lang];
    let result: DeeplTranslation[] | undefined;
    for (let attempt = 0; ; attempt++) {
      try {
        result = await transport.translate({ texts: batch.map((t) => t.send), source: lang, target: plan.target, ...(glossary ? { glossaryId: glossary.id } : {}) });
        break;
      } catch (e) {
        const status = e instanceof DeeplHttpError ? e.status : 0;
        if (status === 456) {
          stopped = 'quota';
          break outer;
        }
        if ((status === 429 || status >= 500) && attempt < 3) {
          await sleep(1000 * 2 ** attempt);
          continue;
        }
        stopped = 'error';
        error = messageOf(e);
        break outer;
      }
    }
    const at = now().toISOString();
    const entries = batch.map((t, j): CacheEntry => ({ k: t.key, b: t.base, t: result![j]?.text ?? '', n: result![j]?.billed ?? 0, at }));
    for (const e of entries) cache.add(e);
    await appendLines(fs, CACHE_PATH, entries);
    billed += entries.reduce((n, e) => n + e.n, 0);
    estimated += est;
    sent += batch.length;
    sentLangs.add(lang);
  }

  // Drafts for the planned rows whose parts are all translated now.
  let rows = 0;
  for (const r of plan.rows) {
    const keyOf = (s: Segment) => cacheKey(r.source, plan.target, plan.glossaries[r.source]?.version ?? '', s.send);
    if (r.parts.some((s) => s.send && !cache.get(keyOf(s)))) continue;
    r.unit.mt = { ...r.unit.mt, [DEEPL_PROVIDER]: assemble(r.parts, (s) => cache.get(keyOf(s))!.t) };
    rows++;
  }
  const result: DeeplRunResult = {
    run,
    rows,
    sent,
    cached: plan.report.cachedTexts + (plan.texts.length - todo.length),
    estimated,
    billed,
    left: todo.length - sent,
    ...(stopped ? { stopped } : {}),
    ...(error ? { error } : {}),
  };
  const entry: LedgerEntry = {
    run,
    at: startedAt,
    kind: opts.kind ?? (plan.options.sample !== undefined ? 'sample' : 'run'),
    // Only the pairs actually sent: a run stopped before a language's first batch does not list it.
    pairs: [...sentLangs].map((l) => `${l}>${plan.target}`),
    rows,
    sent,
    cached: result.cached,
    estimated,
    billed,
    ...(stopped ? { stopped } : {}),
  };
  await appendLines(fs, LEDGER_PATH, [entry]);
  return result;
}

export const deeplPaths = { cache: CACHE_PATH, ledger: LEDGER_PATH, dir: joinPath(DEEPL_DIR) };

// ---------------------------------------------------------------- HTTP protocol

/** One HTTP call to DeepL, made by the host: Rust in the app, Node in the CLI and dev server. */
export type DeeplRequest = (method: 'GET' | 'POST', path: string, body?: string) => Promise<{ status: number; body: string }>;

/** Paths the hosts allow; nothing else is ever sent with the key. */
export const DEEPL_PATHS = /^\/v2\/usage$|^\/v2\/translate$|^\/v2\/languages\?type=(?:source|target)$|^\/v3\/glossaries$|^\/v3\/glossaries\/[A-Za-z0-9-]+\/entries\?source_lang=[a-z-]+&target_lang=[a-z-]+$/;

/** DeepL's API host for a key: Free keys end in ":fx". */
export const deeplHost = (key: string) => (key.trim().endsWith(':fx') ? 'https://api-free.deepl.com' : 'https://api.deepl.com');

/** The DeepL API (v2 translate and usage, v3 glossaries) over a host-provided request function. */
export function deeplHttpTransport(request: DeeplRequest): DeeplTransport {
  const call = async (method: 'GET' | 'POST', path: string, body?: string): Promise<unknown> => {
    const r = await request(method, path, body);
    if (r.status < 200 || r.status >= 300) throw new DeeplHttpError(r.status, r.body.slice(0, 300));
    return JSON.parse(r.body) as unknown;
  };
  return {
    async usage() {
      const u = (await call('GET', '/v2/usage')) as { character_count: number; character_limit: number };
      return { count: u.character_count, limit: u.character_limit };
    },
    async languages() {
      const list = async (type: string) =>
        ((await call('GET', `/v2/languages?type=${type}`)) as { language: string }[]).flatMap((l) => {
          const code = l.language.toLowerCase();
          return code.includes('-') ? [code, code.split('-')[0]!] : [code];
        });
      return { source: await list('source'), target: await list('target') };
    },
    async glossaries() {
      const g = (await call('GET', '/v3/glossaries')) as {
        glossaries?: { glossary_id: string; name: string; dictionaries: { source_lang: string; target_lang: string; entry_count: number }[] }[];
      };
      return (g.glossaries ?? []).map((x) => ({
        id: x.glossary_id,
        name: x.name,
        dictionaries: x.dictionaries.map((d) => ({ source: d.source_lang.toLowerCase(), target: d.target_lang.toLowerCase(), entries: d.entry_count })),
      }));
    },
    async glossaryEntries(id, source, target) {
      return JSON.stringify(await call('GET', `/v3/glossaries/${id}/entries?source_lang=${source}&target_lang=${target}`));
    },
    async translate(req) {
      const body = JSON.stringify({
        text: req.texts,
        ...(req.source === AUTO_LANG ? {} : { source_lang: req.source.toUpperCase() }),
        target_lang: req.target.toUpperCase(),
        tag_handling: 'xml',
        show_billed_characters: true,
        ...(req.glossaryId ? { glossary_id: req.glossaryId } : {}),
      });
      const r = (await call('POST', '/v2/translate', body)) as { translations: { text: string; billed_characters?: number }[] };
      return r.translations.map((t) => ({ text: t.text, billed: t.billed_characters ?? 0 }));
    },
  };
}
