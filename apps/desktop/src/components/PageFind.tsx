// Find on this page (§8): a field in the header that finds a word in whatever view is open and marks
// it, without filtering anything. A table draws only the rows on screen, so its cells are searched
// through the grid itself, and going to a find scrolls there; every other text is searched as drawn.
// The marks are CSS highlights: they lie over the text and change nothing in the page.
import { getGridApi, type GridApi } from 'ag-grid-community';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Tip, useI18n } from '../i18n/index.tsx';
import { fold, placesOf, stepTo } from '../logic/find.ts';
import { useStore } from '../store.ts';

/** Edit → Find on this page: the field takes the focus. */
export const PAGE_FIND_EVENT = 'tw:find-page';

type Field = HTMLInputElement | HTMLTextAreaElement;
type Find =
  | { kind: 'text'; range: Range }
  | { kind: 'field'; el: Field }
  | { kind: 'cell'; grid: Element; api: GridApi; id: string; row: number; col: string };
type Part = { kind: 'text'; text: string; nodes: { node: Text; at: number }[] } | { kind: 'field'; el: Field } | { kind: 'grid'; el: Element };

const SKIP = '.sr-only, [hidden], script, style, svg, select';
const GRID = '.ag-root-wrapper';
const CELLS = `${GRID} .ag-row .ag-cell`;
const TEXT_FIELDS = new Set(['text', 'search']);

/** The page in reading order: lines of text (a word may be cut by markup inside a line), fields and tables. */
function partsOf(root: Element): Part[] {
  const out: Part[] = [];
  let line: Extract<Part, { kind: 'text' }> = { kind: 'text', text: '', nodes: [] };
  const flush = () => {
    if (line.nodes.length > 0) out.push(line);
    line = { kind: 'text', text: '', nodes: [] };
  };
  const walk = (el: Element) => {
    for (const child of el.childNodes) {
      if (child instanceof Text) {
        line.nodes.push({ node: child, at: line.text.length });
        line.text += child.data;
        continue;
      }
      if (!(child instanceof HTMLElement) || child.matches(SKIP)) continue;
      if (child.matches(GRID)) (flush(), out.push({ kind: 'grid', el: child }));
      else if (child instanceof HTMLTextAreaElement || (child instanceof HTMLInputElement && TEXT_FIELDS.has(child.type))) (flush(), out.push({ kind: 'field', el: child }));
      else {
        // A closed "details" shows its summary only.
        if (el instanceof HTMLDetailsElement && !el.open && child.tagName !== 'SUMMARY') continue;
        const { display } = getComputedStyle(child);
        if (display === 'none') continue;
        const inline = display.startsWith('inline') || display === 'contents';
        if (!inline || child.tagName === 'BR') flush();
        walk(child);
        if (!inline) flush();
      }
    }
  };
  walk(root);
  flush();
  return out;
}

function rangesIn(part: Extract<Part, { kind: 'text' }>, word: string): Range[] {
  const spot = (at: number, end: boolean) => part.nodes.findLast((n) => (end ? n.at < at : n.at <= at))!;
  return placesOf(fold(part.text), word).map((at) => {
    const range = document.createRange();
    const a = spot(at, false);
    const b = spot(at + word.length, true);
    range.setStart(a.node, at - a.at);
    range.setEnd(b.node, at + word.length - b.at);
    return range;
  });
}

const textRanges = (root: Element, word: string) => partsOf(root).flatMap((p) => (p.kind === 'text' ? rangesIn(p, word) : []));
const page = () => document.querySelector('main');
/** Drawn only while its row is on screen. A row has a part for each pinned side of the table. */
const cellOf = (f: Extract<Find, { kind: 'cell' }>) =>
  [...f.grid.querySelectorAll('.ag-cell')].find((c) => c.getAttribute('col-id') === f.col && c.closest('.ag-row')?.getAttribute('row-id') === f.id);
const sameFind = (a: Find, b: Find) =>
  a.kind === 'cell' && b.kind === 'cell' ? a.id === b.id && a.col === b.col && a.grid === b.grid : a.kind === 'text' && b.kind === 'text' ? a.range.startContainer === b.range.startContainer && a.range.startOffset === b.range.startOffset : a.kind === 'field' && b.kind === 'field' && a.el === b.el;

const pause = () => new Promise<void>((done) => setTimeout(done));

/** Everything on the page with the word. A long table is searched in short steps, so typing stays smooth. */
async function findAll(root: Element, word: string, current: () => boolean): Promise<Find[] | undefined> {
  const out: Find[] = [];
  let since = performance.now();
  for (const part of partsOf(root)) {
    if (part.kind === 'text') out.push(...rangesIn(part, word).map((range): Find => ({ kind: 'text', range })));
    else if (part.kind === 'field') {
      if (fold(part.el.value).includes(word)) out.push({ kind: 'field', el: part.el });
    } else {
      const api = getGridApi(part.el);
      if (!api || api.isDestroyed()) continue;
      const cols = api.getAllDisplayedColumns().filter((c) => !c.getColId().startsWith('ag-Grid-'));
      for (let row = 0; row < api.getDisplayedRowCount(); row++) {
        const node = api.getDisplayedRowAtIndex(row);
        if (!node) continue;
        for (const c of cols) {
          const v: unknown = api.getCellValue({ rowNode: node, colKey: c, useFormatter: true });
          if (v !== null && v !== undefined && fold(String(v)).includes(word)) out.push({ kind: 'cell', grid: part.el, api, id: node.id ?? '', row, col: c.getColId() });
        }
        if (performance.now() - since > 12) {
          await pause();
          if (!current() || api.isDestroyed()) return undefined;
          since = performance.now();
        }
      }
    }
  }
  return current() ? out : undefined;
}

const MARKED = ['data-find', 'data-find-now'] as const;
function clearMarks() {
  CSS.highlights?.delete('tw-find');
  CSS.highlights?.delete('tw-find-now');
  for (const a of MARKED) for (const el of document.querySelectorAll(`[${a}]`)) el.removeAttribute(a);
}

/** Draws the marks for what is on screen now. */
function paint(root: Element, word: string, finds: readonly Find[], now: Find | undefined) {
  clearMarks();
  const all: Range[] = [];
  const chosen: Range[] = [];
  for (const f of finds) {
    if (f.kind === 'text') (f === now ? chosen : all).push(f.range);
    else if (f.kind === 'field') f.el.setAttribute(f === now ? 'data-find-now' : 'data-find', '');
  }
  const nowCell = now?.kind === 'cell' ? cellOf(now) : undefined;
  for (const cell of root.querySelectorAll(CELLS)) {
    const ranges = textRanges(cell, word);
    if (ranges.length === 0) continue;
    (cell === nowCell ? chosen : all).push(...ranges);
    // The word may lie past the end of a cut text, so the cell is tinted too.
    cell.setAttribute(cell === nowCell ? 'data-find-now' : 'data-find', '');
  }
  CSS.highlights?.set('tw-find', new Highlight(...all));
  CSS.highlights?.set('tw-find-now', new Highlight(...chosen));
}

/** Brings a place into view by scrolling the lists around it, never the window. */
function reveal(root: Element, el: Element, rect: DOMRect) {
  let top = rect.top;
  for (let box = el.parentElement; box && root.contains(box); box = box.parentElement) {
    if (box.scrollHeight <= box.clientHeight || !/auto|scroll/.test(getComputedStyle(box).overflowY)) continue;
    const b = box.getBoundingClientRect();
    // Lines that stay at the top of a list cover its first part.
    if (top >= b.top + 64 && top + rect.height <= b.bottom - 16) continue;
    const before = box.scrollTop;
    box.scrollTop += top - b.top - b.height / 2;
    top -= box.scrollTop - before;
  }
}

function show(root: Element, f: Find) {
  if (f.kind === 'cell') {
    if (f.api.isDestroyed()) return;
    f.api.ensureIndexVisible(f.row);
    f.api.ensureColumnVisible(f.col);
  } else if (f.kind === 'field') reveal(root, f.el, f.el.getBoundingClientRect());
  else if (f.range.startContainer.parentElement) reveal(root, f.range.startContainer.parentElement, f.range.getBoundingClientRect());
}

/** Not above what is on screen: typing a word should not throw the reader back to the top. */
function isAhead(root: Element, f: Find): boolean {
  if (f.kind === 'cell') return f.row >= f.api.getFirstDisplayedRowIndex();
  return (f.kind === 'field' ? f.el : f.range).getBoundingClientRect().top >= root.getBoundingClientRect().top;
}

export function PageFind() {
  const { t, n } = useI18n();
  const version = useStore((s) => s.version);
  const [query, setQuery] = useState('');
  const [count, setCount] = useState<{ all: number; at: number } | undefined>();
  const input = useRef<HTMLInputElement>(null);
  const finds = useRef<Find[]>([]);
  const at = useRef(-1);
  const run = useRef(0);
  const word = fold(query.trim());
  const wordRef = useRef(word);
  wordRef.current = word;

  const draw = useCallback(() => {
    const root = page();
    if (root && wordRef.current !== '') paint(root, wordRef.current, finds.current, finds.current[at.current]);
  }, []);
  /** Searches again; `go` also moves to the first find ahead. */
  const search = useCallback(
    async (go: boolean) => {
      const mine = ++run.current;
      const root = page();
      const w = wordRef.current;
      if (!root || w === '') return;
      const found = await findAll(root, w, () => run.current === mine);
      if (!found) return;
      const was = finds.current[at.current];
      finds.current = found;
      const same = !go && was ? found.findIndex((f) => sameFind(f, was)) : -1;
      at.current = found.length === 0 ? -1 : same >= 0 ? same : go ? Math.max(0, found.findIndex((f) => isAhead(root, f))) : Math.min(Math.max(at.current, 0), found.length - 1);
      setCount({ all: found.length, at: at.current });
      if (go && found[at.current]) show(root, found[at.current]!);
      draw();
    },
    [draw],
  );

  useEffect(() => {
    finds.current = [];
    at.current = -1;
    run.current++;
    if (word === '') {
      setCount(undefined);
      return clearMarks();
    }
    const timer = setTimeout(() => void search(true), 200);
    return () => clearTimeout(timer);
  }, [word, search]);

  // The page changes while the word stays: another view, a filter, an edit. A table that only draws
  // other rows while it scrolls needs new marks, not a new search.
  useEffect(() => {
    const root = page();
    if (word === '' || !root) return;
    let frame = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const again = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void search(false), 300);
    };
    const heard = new Set<GridApi>();
    const listen = () => {
      for (const el of root.querySelectorAll(GRID)) {
        const api = getGridApi(el);
        if (!api || heard.has(api)) continue;
        heard.add(api);
        api.addEventListener('modelUpdated', again);
        api.addEventListener('displayedColumnsChanged', again);
      }
    };
    listen();
    const watch = new MutationObserver((changes) => {
      if (changes.some((c) => !(c.target instanceof Element ? c.target : c.target.parentElement)?.closest(GRID))) {
        listen();
        again();
      }
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(draw);
    });
    watch.observe(root, { childList: true, characterData: true, subtree: true });
    return () => {
      watch.disconnect();
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      for (const api of heard) {
        if (api.isDestroyed()) continue;
        api.removeEventListener('modelUpdated', again);
        api.removeEventListener('displayedColumnsChanged', again);
      }
    };
  }, [word, search, draw]);
  useEffect(() => {
    if (wordRef.current === '') return;
    const timer = setTimeout(() => void search(false), 300);
    return () => clearTimeout(timer);
  }, [version, search]);
  useEffect(() => clearMarks, []);

  useEffect(() => {
    const onFind = () => {
      input.current?.focus();
      input.current?.select();
    };
    window.addEventListener(PAGE_FIND_EVENT, onFind);
    return () => window.removeEventListener(PAGE_FIND_EVENT, onFind);
  }, []);

  const step = (dir: 1 | -1) => {
    const root = page();
    at.current = stepTo(at.current, dir, finds.current.length);
    const f = finds.current[at.current];
    if (!root || !f) return;
    show(root, f);
    setCount({ all: finds.current.length, at: at.current });
    draw();
  };
  const close = () => {
    const f = finds.current[at.current];
    setQuery('');
    input.current?.blur();
    // The found cell takes the focus, so Enter opens it at once.
    if (f?.kind === 'cell' && !f.api.isDestroyed()) f.api.setFocusedCell(f.row, f.col);
  };

  const small = 'rounded px-1 leading-5 text-slate-600 hover:bg-slate-200 disabled:opacity-30';
  return (
    <div role="search" aria-label={t('pageFind.label')} className="flex items-center gap-0.5 rounded-md bg-white pr-1 text-xs ring-1 ring-inset ring-slate-300 focus-within:ring-2 focus-within:ring-blue-500">
      <Tip text={t('help.pageFind.input')} quiet={query !== ''}>
        <input
          ref={input}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') step(e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey) ? -1 : 1);
            else if (e.key === 'Escape') close();
            else return;
            e.preventDefault();
            e.stopPropagation();
          }}
          placeholder={t('pageFind.placeholder')}
          aria-label={t('pageFind.label')}
          className="w-44 rounded-md bg-transparent px-2.5 py-1.5 outline-none"
        />
      </Tip>
      {query !== '' && (
        <>
          <span role="status" className={`min-w-12 whitespace-nowrap text-center tabular-nums ${count?.all === 0 ? 'text-rose-700' : 'text-slate-500'}`}>
            {count ? t(count.all === 0 ? 'pageFind.none' : 'pageFind.count', { at: n(count.at + 1), all: n(count.all) }) : '…'}
          </span>
          <Tip text={t('help.pageFind.previous')} align="end">
            <button type="button" className={small} aria-label={t('pageFind.previous')} disabled={!count?.all} onMouseDown={(e) => e.preventDefault()} onClick={() => step(-1)}>
              ↑
            </button>
          </Tip>
          <Tip text={t('help.pageFind.next')} align="end">
            <button type="button" className={small} aria-label={t('pageFind.next')} disabled={!count?.all} onMouseDown={(e) => e.preventDefault()} onClick={() => step(1)}>
              ↓
            </button>
          </Tip>
          <Tip text={t('help.pageFind.clear')} align="end">
            <button type="button" className={small} aria-label={t('pageFind.clear')} onClick={close}>
              ×
            </button>
          </Tip>
        </>
      )}
    </div>
  );
}
