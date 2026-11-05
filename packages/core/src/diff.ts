// Word diff for the §10 diff view: previous source against the new source.
// Tokens are words (Unicode letters, digits, _), whitespace runs, and single other characters;
// the longest common subsequence of tokens decides what stayed. Adjacent tokens of the same kind
// are merged, and whitespace between two changed words is kept inside the change.

export interface DiffPart {
  op: 'same' | 'add' | 'del';
  text: string;
}

const TOKEN = /\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu;
const tokens = (s: string) => s.match(TOKEN) ?? [];

export function wordDiff(before: string, after: string): DiffPart[] {
  const a = tokens(before);
  const b = tokens(after);
  // LCS table, from the end. Sizes are small (game strings), so O(n·m) is fine.
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i]![j] = a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }
  const raw: DiffPart[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      raw.push({ op: 'same', text: a[i]! });
      i++;
      j++;
    } else if (j < b.length && (i === a.length || lcs[i]![j + 1]! >= lcs[i + 1]![j]!)) {
      raw.push({ op: 'add', text: b[j++]! });
    } else {
      raw.push({ op: 'del', text: a[i++]! });
    }
  }
  // A whitespace token that stayed but sits between changes reads better inside them:
  // "a rival" → "an enemy" instead of "a"→"an", " ", "rival"→"enemy".
  const isSpace = (p: DiffPart) => /^\s+$/.test(p.text);
  const parts: DiffPart[] = [];
  for (let k = 0; k < raw.length; k++) {
    const p = raw[k]!;
    const prevChanged = parts.length > 0 && parts[parts.length - 1]!.op !== 'same';
    const nextChanged = raw.slice(k + 1).find((x) => x.op === 'same' && !isSpace(x) || x.op !== 'same');
    if (p.op === 'same' && isSpace(p) && prevChanged && nextChanged && nextChanged.op !== 'same') {
      parts.push({ op: 'del', text: p.text }, { op: 'add', text: p.text });
    } else {
      parts.push({ ...p });
    }
  }
  // Group: all dels of a change run before its adds, then merge neighbours of the same op.
  const grouped: DiffPart[] = [];
  for (let k = 0; k < parts.length; ) {
    if (parts[k]!.op === 'same') {
      grouped.push(parts[k++]!);
      continue;
    }
    let del = '';
    let add = '';
    while (k < parts.length && parts[k]!.op !== 'same') {
      if (parts[k]!.op === 'del') del += parts[k]!.text;
      else add += parts[k]!.text;
      k++;
    }
    if (del) grouped.push({ op: 'del', text: del });
    if (add) grouped.push({ op: 'add', text: add });
  }
  const merged: DiffPart[] = [];
  for (const p of grouped) {
    const last = merged[merged.length - 1];
    if (last && last.op === p.op) last.text += p.text;
    else merged.push({ ...p });
  }
  return merged;
}
