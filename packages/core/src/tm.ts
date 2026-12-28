// Translation memory, SPEC §6 steps 6 and 7 and "TM rules" (M3).
//
// Built in memory from the project's own rows each time it is needed:
//  - rows with status edited or reviewed;
//  - rows with status inherited whose origin is base:<name> and whose base has `tm: true`;
//  - never machine-only rows (status mt), rows filled from the TM itself, or empty targets;
//    fallback text never reaches a target, so it cannot enter.
// The TM is per project, so its language pair is the project's (§6: entries keyed by language
// pair). Each entry carries its file, key and origin. Export and import (TMX, TSV) are not in M3.
//
// Exact: by normalizeForMatch (markup kept verbatim, so a copied target's markup fits).
// Fuzzy: an in-memory trigram inverted index over the distinct fuzzy keys; candidates must share
// at least `overlap` of the query's distinct trigrams (0.5 batch, 0.3 single-row lookup) and pass
// a length-ratio bound; they are scored by 1 - levenshtein / max length (fastest-levenshtein).
import { distance } from 'fastest-levenshtein';
import { isLongCopy } from './copies.ts';
import { fuzzyKey, markupOf, normalizeForMatch } from './mask.ts';
import type { Origin, Status } from './model.ts';
import type { Project } from './project.ts';

export interface TmEntry {
  source: string;
  target: string;
  origin: Origin | '';
  status: Status;
  file: string;
  key: string;
}

/** Counters for benchmarking a lookup (optional). */
export interface FuzzyStats {
  touched: number;
  merged: number;
  distances: number;
}

export interface FuzzyMatch {
  entry: TmEntry;
  score: number;
  /** The source texts differ only in digits (§6 step 7). */
  numbersDiffer: boolean;
}

/** Normalized edit-distance ratio between two texts' fuzzy keys. */
export function similarity(a: string, b: string): number {
  const x = fuzzyKey(a);
  const y = fuzzyKey(b);
  const max = Math.max(x.length, y.length);
  return max === 0 ? 1 : 1 - distance(x, y) / max;
}

/** True when the texts differ, and differ only in their digits. */
export function numbersDiffer(a: string, b: string): boolean {
  const x = fuzzyKey(a);
  const y = fuzzyKey(b);
  return x !== y && x.replace(/\p{Nd}+/gu, '#') === y.replace(/\p{Nd}+/gu, '#');
}

/** Rank of an entry when several share a source: reviewed, then edited, then a base. */
const RANK: Partial<Record<Status, number>> = { reviewed: 0, edited: 1, inherited: 2 };

function trigrams(key: string): string[] {
  const padded = `  ${key} `;
  const out = new Set<string>();
  for (let i = 0; i + 3 <= padded.length; i++) out.add(padded.slice(i, i + 3));
  return [...out];
}

/**
 * The fuzzy index. Trigrams get integer ids; each distinct key keeps its sorted trigram ids, and
 * each trigram its posting list of keys. A lookup uses prefix filtering: a key that shares at
 * least `need` of the query's n trigrams must share one of the query's n − need + 1 rarest
 * trigrams, so only those (short) posting lists are scanned; each candidate's exact overlap is
 * then counted by merging sorted id arrays. Same result as counting every posting, much less work
 * (common trigrams such as "the" have tens of thousands of postings).
 */
export class Tm {
  readonly entries: TmEntry[];
  private readonly byNorm = new Map<string, TmEntry[]>();
  private readonly keys: string[] = [];
  private readonly keyEntries: TmEntry[][] = [];
  private readonly gramId = new Map<string, number>();
  private keyGrams: Int32Array[] = [];
  private postings: Int32Array[] = [];
  /** Shared-trigram counters per key, reset after each lookup. */
  private counts = new Uint16Array(0);

  /** Key lengths by key id; ids are assigned in order of length, so this is ascending. */
  private keyLen = new Int32Array(0);

  constructor(entries: TmEntry[]) {
    this.entries = entries;
    const byKey = new Map<string, TmEntry[]>();
    for (const e of entries) {
      const n = normalizeForMatch(e.source);
      const list = this.byNorm.get(n);
      if (list) list.push(e);
      else this.byNorm.set(n, [e]);
      const k = fuzzyKey(e.source);
      const l = byKey.get(k);
      if (l) l.push(e);
      else byKey.set(k, [e]);
    }
    // Key ids in order of length: every posting list is then sorted by key length too, so a
    // lookup can binary-search the slice of keys whose length can reach the minimum score.
    const sorted = [...byKey.keys()].sort((a, b) => a.length - b.length);
    const postingLists: number[][] = [];
    this.keyLen = new Int32Array(sorted.length);
    sorted.forEach((k, i) => {
      this.keys.push(k);
      this.keyEntries.push(byKey.get(k)!.sort(byRank));
      this.keyLen[i] = k.length;
      const ids: number[] = [];
      for (const g of trigrams(k)) {
        let id = this.gramId.get(g);
        if (id === undefined) {
          id = postingLists.length;
          this.gramId.set(g, id);
          postingLists.push([]);
        }
        ids.push(id);
        postingLists[id]!.push(i);
      }
      this.keyGrams.push(Int32Array.from(ids).sort());
    });
    this.postings = postingLists.map((p) => Int32Array.from(p));
    this.counts = new Uint16Array(this.keys.length);
    for (const list of this.byNorm.values()) list.sort(byRank);
  }

  /** First index in a sorted Int32Array whose value is >= x (or whose key length is, for postings). */
  private static lowerBound(arr: Int32Array, x: number, value: (v: number) => number = (v) => v): number {
    let lo = 0;
    let hi = arr.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (value(arr[mid]!) < x) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  get size(): number {
    return this.entries.length;
  }

  /** The best entry with the same normalized source, if any. */
  exact(source: string): TmEntry | undefined {
    return this.byNorm.get(normalizeForMatch(source))?.[0];
  }

  /**
   * Fuzzy candidates at or above `min`, best first. `overlap` is the share of the query's distinct
   * trigrams a candidate must share. `exclude` drops entries of the row being looked up.
   */
  fuzzy(
    source: string,
    options: { overlap: number; min: number; limit?: number; exclude?: (e: TmEntry) => boolean; stats?: FuzzyStats },
  ): FuzzyMatch[] {
    const st = options.stats;
    const q = fuzzyKey(source);
    const grams = trigrams(q);
    if (grams.length === 0) return [];
    const need = Math.max(1, Math.ceil(grams.length * options.overlap));
    // The length ratio bounds the score: a key shorter than min·|q| or longer than |q|/min can
    // never reach `min`. Key ids follow length, so those keys are one id range [loId, hiId).
    const qLen = q.length;
    const minLen = Math.ceil(qLen * options.min);
    const maxLen = options.min > 0 ? Math.floor(qLen / options.min) : Number.MAX_SAFE_INTEGER;
    const loId = Tm.lowerBound(this.keyLen, minLen);
    const hiId = Tm.lowerBound(this.keyLen, maxLen + 1);
    // Count shared trigrams per key, over the slice of each posting list inside that range.
    const touched: number[] = [];
    if (loId < hiId) {
      for (const g of grams) {
        const id = this.gramId.get(g);
        if (id === undefined) continue; // a trigram no key has can never be shared
        const post = this.postings[id]!;
        const end = Tm.lowerBound(post, hiId);
        for (let j = Tm.lowerBound(post, loId); j < end; j++) {
          const i = post[j]!;
          if (this.counts[i] === 0) touched.push(i);
          this.counts[i]!++;
        }
      }
    }
    if (st) st.touched += touched.length;
    const candidates: number[] = [];
    for (const i of touched) {
      if (this.counts[i]! >= need) candidates.push(i);
      this.counts[i] = 0;
    }
    const out: FuzzyMatch[] = [];
    for (const i of candidates) {
      if (st) st.merged++;
      const k = this.keys[i]!;
      const max = Math.max(k.length, q.length);
      // Length bound: the score can be at most min/max length.
      if (max > 0 && Math.min(k.length, q.length) / max < options.min) continue;
      if (st) st.distances++;
      const score = max === 0 ? 1 : 1 - distance(k, q) / max;
      if (score < options.min) continue;
      const entry = this.keyEntries[i]!.find((e) => !options.exclude?.(e));
      if (!entry) continue;
      out.push({ entry, score, numbersDiffer: numbersDiffer(entry.source, source) });
    }
    out.sort((a, b) => b.score - a.score || byRank(a.entry, b.entry));
    return options.limit ? out.slice(0, options.limit) : out;
  }
}

function byRank(a: TmEntry, b: TmEntry): number {
  return (RANK[a.status] ?? 9) - (RANK[b.status] ?? 9);
}

/** The project's TM (§6 TM rules). */
export function buildTm(project: Project): Tm {
  const tmBases = new Set(project.config.bases.filter((b) => b.tm).map((b) => `base:${b.name}`));
  const entries: TmEntry[] = [];
  for (const file of project.files) {
    for (const u of file.units) {
      if (u.target === '' || u.source.trim() === '' || isLongCopy(u.source, u.target)) continue;
      const ok = u.status === 'edited' || u.status === 'reviewed' || (u.status === 'inherited' && tmBases.has(u.origin));
      if (!ok) continue;
      entries.push({ source: u.source, target: u.target, origin: u.origin, status: u.status, file: file.path, key: u.key });
    }
  }
  return new Tm(entries);
}

/** True when two texts carry the same markup in the same order (a fuzzy target then fits). */
export function sameMarkup(a: string, b: string): boolean {
  const x = markupOf(a);
  const y = markupOf(b);
  return x.length === y.length && x.every((t, i) => t === y[i]);
}
