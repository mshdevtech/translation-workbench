// Independent counting script for the M3 acceptance check (SPEC §11: "Report counts match an
// independent script on the reference mod"). It is a test fixture, not part of the code under
// test: it imports nothing from src/, parses the files itself, and has its own (deliberately
// plain) implementations of the skip rules, normalization and billing. Only the rules come from
// SPEC §6 and DECISIONS M3; no code is shared.
import fs from 'node:fs';
import path from 'node:path';

export interface IndependentCounts {
  rows: number;
  skipped: { empty: number; placeholder: number; noWords: number; keepAsIs: number; total: number };
  nonSkippedRows: number;
  /** Distinct normalized source texts among rows that are not skipped. */
  groups: number;
  /** Distinct normalized source texts among all rows. */
  groupsAllRows: number;
  /** From the work files, over rows that are not skipped. */
  status: { inherited: number; fuzzyForReview: number; untranslated: number; other: number };
  /** One row per distinct normalized source among untranslated, non-skipped rows. */
  billable: number;
}

function filesUnder(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  const visit = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) visit(p);
      else out.push(p);
    }
  };
  visit(dir);
  return out.sort();
}

/** Rows of a loc TSV: skip the 2 header lines; split each line on tabs; LF or CRLF. */
function locRows(file: string): { key: string; text: string }[] {
  const text = fs.readFileSync(file, 'utf8');
  const lf = text.split('\n').length - 1;
  const crlf = text.split('\r\n').length - 1;
  const parts = lf > 0 && lf === crlf ? text.split('\r\n') : text.split('\n');
  if (parts[parts.length - 1] === '') parts.pop();
  return parts.slice(2).map((l) => {
    const cells = l.split('\t');
    return { key: cells[0]!, text: cells[1]! };
  });
}

/** Work-file rows by key: target (col 2), status (col 3), flags (col 8, if present). */
function workRows(file: string): Map<string, { target: string; status: string; flags: string[] }> {
  const out = new Map<string, { target: string; status: string; flags: string[] }>();
  if (!fs.existsSync(file)) return out;
  const lines = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split('\n').slice(1);
  for (const l of lines) {
    if (l === '') continue;
    const c = l.split('\t');
    out.set(c[0]!, { target: c[1]!, status: c[2]!, flags: (c[7] ?? '').split(' ').filter(Boolean) });
  }
  return out;
}

// Markup, written out again here on purpose: [[...]], %n / %+d, <...>, a literal backslash-n, ||.
const MARKUP = /\[\[[^\]]*\]\]|%[+-]?[A-Za-z]|<\/?[a-z][^<>\n]*>|[<>]|\\n|\|\|/g;

function normalize(t: string): string {
  // Lower-case everything outside markup; keep markup as it is; collapse whitespace; trim.
  let out = '';
  let last = 0;
  for (const m of t.matchAll(MARKUP)) {
    out += t.slice(last, m.index).toLowerCase() + m[0];
    last = m.index + m[0].length;
  }
  out += t.slice(last).toLowerCase();
  return out.replace(/\s+/g, ' ').trim();
}

function billable(t: string): number {
  // Replace each markup span with a fixed 11-character token, trim, then subtract the tokens.
  const TOKEN = '\u0002TAGTAGTAG\u0003';
  const masked = t.replace(MARKUP, TOKEN).trim();
  const tokens = masked.split(TOKEN).length - 1;
  return Array.from(masked).length - tokens * Array.from(TOKEN).length;
}

function skipOf(text: string, flags: string[]): 'empty' | 'placeholder' | 'noWords' | 'keepAsIs' | null {
  const t = text.trim();
  if (t.length === 0) return 'empty';
  if (t.toLowerCase() === 'placeholder') return 'placeholder';
  if (flags.includes('keep-as-is')) return 'keepAsIs';
  if (!/\p{L}/u.test(text.replace(MARKUP, ' '))) return 'noWords';
  return null;
}

/**
 * Counts for a project laid out as sources/<lang>/ and work/<target>/ (or any source folder and
 * work folder given explicitly).
 */
export function countIndependently(sourceDir: string, workDir: string): IndependentCounts {
  const res: IndependentCounts = {
    rows: 0,
    skipped: { empty: 0, placeholder: 0, noWords: 0, keepAsIs: 0, total: 0 },
    nonSkippedRows: 0,
    groups: 0,
    groupsAllRows: 0,
    status: { inherited: 0, fuzzyForReview: 0, untranslated: 0, other: 0 },
    billable: 0,
  };
  const groups = new Set<string>();
  const all = new Set<string>();
  const billed = new Set<string>();
  for (const file of filesUnder(sourceDir).filter((f) => f.endsWith('.loc.tsv'))) {
    const rel = path.relative(sourceDir, file).split(path.sep).join('/');
    const work = workRows(path.join(workDir, rel.replace(/\.loc\.tsv$/, '.work.tsv')));
    for (const { key, text } of locRows(file)) {
      res.rows++;
      all.add(normalize(text));
      const w = work.get(key) ?? { target: '', status: 'untranslated', flags: [] };
      const skip = skipOf(text, w.flags);
      if (skip) {
        res.skipped[skip]++;
        res.skipped.total++;
        continue;
      }
      res.nonSkippedRows++;
      const n = normalize(text);
      groups.add(n);
      if (w.status === 'untranslated') {
        res.status.untranslated++;
        if (!billed.has(n)) {
          billed.add(n);
          res.billable += billable(text);
        }
      } else if (w.status === 'inherited') res.status.inherited++;
      else if (w.status === 'needs-review' && w.flags.some((f) => f === 'fuzzy' || f.startsWith('fuzzy:'))) res.status.fuzzyForReview++;
      else res.status.other++;
    }
  }
  res.groups = groups.size;
  res.groupsAllRows = all.size;
  return res;
}
