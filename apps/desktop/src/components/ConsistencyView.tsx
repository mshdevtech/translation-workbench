// Consistency (§9): what is translated differently in different places. Originals with several
// translations are cards, all on one page, so each is settled with one click; single rows (other
// numbers, terms) are the same grid as everywhere, with a column that says what was found.
import {
  acceptDifference,
  type Consistency,
  consistencyIndex,
  checkConsistency,
  editTarget,
  longCopies,
  followRow,
  type Project,
  type RowFinding,
  type SameFinding,
  type SameKind,
  unacceptDifferences,
  type Unit,
  type Variant,
  differingRanges,
  excerptAround,
  samePlace,
  type TextRange,
} from '@tw/core';
import type { GridApi } from 'ag-grid-community';
import { createContext, memo, useContext, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PanelHelp, Tip, useI18n } from '../i18n/index.tsx';
import { useStore } from '../store.ts';
import { chatId, consultRow } from '../consult.ts';
import { fromEditor } from '../logic/editor.ts';
import { AiConsistency } from './AiConsistency.tsx';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { ConsultChat } from './ConsultChat.tsx';
import { TextPart } from './cells.tsx';
import type { UnitCol } from './columns.tsx';
import { shortName } from './FileList.tsx';
import { GlossaryDialog, type Term } from './GlossaryForm.tsx';
import { rowId, useFindBox, useUnitGrid } from './UnitGrid.tsx';
import { FilterChip } from './FilterChip.tsx';

const SAME: SameKind[] = ['word', 'text', 'look', 'reference'];
/** In the order worth going through: likely mistakes first. */
export const CONSISTENCY_FILTERS = ['word', 'text', 'numbers', 'pattern', 'term', 'copy', 'look', 'reference', 'accepted'] as const;
type Filter = (typeof CONSISTENCY_FILTERS)[number];
const isSame = (f: Filter): f is SameKind => (SAME as readonly string[]).includes(f);

const CARDS = 30;
const PLACES = 3;
const plain = 'rounded-md bg-white px-2 py-1 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:opacity-40';

const matches = (query: string, texts: readonly string[]) => query === '' || texts.some((x) => x.toLocaleLowerCase().includes(query));

export function ConsistencyView({
  project,
  filter: chosen,
  onFilter,
  onOpen,
  onFixAll,
}: {
  project: Project;
  filter: string | undefined;
  onFilter: (f: string) => void;
  onOpen: (file: string, key: string) => void;
  onFixAll: (rows: Unit[]) => void;
}) {
  const { t, n } = useI18n();
  // The change itself is on the screen before the project is compared again.
  const version = useDeferredValue(useStore((s) => s.version));
  const index = useMemo(() => consistencyIndex(project), [project]);
  const found = useMemo(
    () => checkConsistency(index, { entries: project.glossary }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [index, version],
  );
  const copies = useMemo(
    () => longCopies(project),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project, version],
  );
  const counts = useMemo((): Record<Filter, number> => {
    const same = (k: SameKind) => found.same.filter((f) => f.kind === k).length;
    const rows = (l: readonly RowFinding[]) => new Set(l.map((f) => f.unit)).size;
    return {
      word: same('word'), text: same('text'), look: same('look'), reference: same('reference'),
      numbers: rows(found.numbers), pattern: rows(found.pattern), term: rows(found.term), copy: copies.length, accepted: found.accepted.length,
    };
  }, [found, copies]);
  const [first] = useState<Filter>(() => CONSISTENCY_FILTERS.find((f) => counts[f] > 0) ?? 'word');
  const filter = CONSISTENCY_FILTERS.find((f) => f === chosen) ?? first;
  const byAi = chosen === 'ai';
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search.trim().toLocaleLowerCase());
  const searchRef = useRef<HTMLInputElement>(null);
  useFindBox(searchRef);

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-2">
        <h2 className="text-sm font-semibold text-slate-900">{t('nav.consistency')}</h2>
        <PanelHelp text={t('help.consistency.panel')} label={t('common.whatIsThis')} />
        <Tip text={t('help.qaView.search')}>
          <input
            ref={searchRef}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('qaView.searchPlaceholder')}
            aria-label={t('qaView.searchLabel')}
            className="w-64 rounded-md border border-slate-300 px-2.5 py-1 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
          />
        </Tip>
        <div role="tablist" aria-label={t('consistency.kinds')} className="flex flex-wrap gap-1.5">
          {CONSISTENCY_FILTERS.map((f) => (
            <FilterChip key={f} label={t(`consistency.${f}`)} count={counts[f]} help={t(`help.consistency.${f}`)} active={!byAi && filter === f} onClick={() => onFilter(f)} />
          ))}
        </div>
        <Tip text={t('help.ai.consistency')} align="end">
          <button type="button" aria-pressed={byAi} onClick={() => onFilter(byAi ? first : 'ai')} className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset ring-violet-300 ${byAi ? 'bg-violet-600 text-white' : 'bg-white text-violet-700 hover:bg-violet-50'}`}>
            {t('ai.consistency')}
          </button>
        </Tip>
      </div>
      {byAi ? (
        <AiConsistency project={project} found={found} query={query} onOpen={onOpen} />
      ) : isSame(filter) ? (
        <Cards key={filter} kind={filter} findings={found.same.filter((f) => f.kind === filter && matches(query, [f.source, ...f.variants.map((v) => v.target)]))} onOpen={onOpen} />
      ) : (
        <Rows key={filter} project={project} filter={filter} found={found} copies={copies} query={query} onOpen={onOpen} onFixAll={onFixAll} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- one original, several translations

/** Where each list of cards was left, so Back from a row returns to the same card. */
const left = new Map<SameKind, { shown: number; top: number }>();

function Cards({ kind, findings, onOpen }: { kind: SameKind; findings: SameFinding[]; onOpen: (file: string, key: string) => void }) {
  const { t } = useI18n();
  const changeRows = useStore((s) => s.changeRows);
  const [asking, setAsking] = useState(false);
  const [shown, setShown] = useState(() => left.get(kind)?.shown ?? CARDS);
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (box.current) box.current.scrollTop = left.get(kind)?.top ?? 0;
  }, [kind]);
  if (findings.length === 0) return <p className="p-6 text-sm text-slate-500">{t('consistency.nothing')}</p>;
  return (
    <div ref={box} onScroll={(e) => left.set(kind, { shown, top: e.currentTarget.scrollTop })} className="min-h-0 flex-1 overflow-y-auto bg-slate-50 p-4">
      {findings.length > 1 && (
        <p className="mx-auto mb-3 flex max-w-5xl justify-end">
          <Tip text={t('help.consistency.rightAll')} align="end">
            <button type="button" className={plain} onClick={() => setAsking(true)}>
              {t('consistency.rightAll', { count: findings.length })}
            </button>
          </Tip>
        </p>
      )}
      {asking && (
        <ConfirmDialog
          title={t('consistency.rightAllTitle', { count: findings.length })}
          confirmLabel={t('consistency.rightAll', { count: findings.length })}
          confirmHelp={t('help.consistency.rightAll')}
          onCancel={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false);
            changeRows('qaOk', findings.flatMap(rightCard));
          }}
        >
          <p>{t('consistency.rightAllBody')}</p>
        </ConfirmDialog>
      )}
      <ul className="mx-auto max-w-5xl space-y-3" aria-label={t('consistency.kinds')}>
        {findings.slice(0, shown).map((f) => (
          <Card key={f.source} finding={f} onOpen={onOpen} />
        ))}
      </ul>
      {findings.length > shown && (
        <p className="mt-3 text-center">
          <Tip text={t('help.consistency.more')}>
            <button type="button" className={plain} onClick={() => setShown(shown + CARDS)}>
              {t('consistency.more', { count: findings.length - shown })}
            </button>
          </Tip>
        </p>
      )}
    </div>
  );
}

const refsOf = (v: Variant): [string, string][] => {
  const out = new Map<string, Set<string>>();
  for (const u of v.units) for (const [id, text] of Object.entries(u.refs)) if (text) out.set(id, (out.get(id) ?? new Set()).add(text));
  return [...out].map(([id, texts]) => [id, [...texts].slice(0, 3).join(' · ')]);
};

/** The most frequent translation stays as the one the others are compared with. */
const rightCard = (f: SameFinding) => f.variants.slice(1).flatMap((v) => v.units).map((unit) => ({ file: unit.file, unit, next: acceptDifference(unit, 'same') }));

/** Texts longer than this show the part where the translations differ. */
const LONG = 260;

const Card = memo(function Card({ finding, onOpen }: { finding: SameFinding; onOpen: (file: string, key: string) => void }) {
  const { t, n } = useI18n();
  const changeRows = useStore((s) => s.changeRows);
  const keepMany = useStore((s) => s.keepMany);
  const { variants, source } = finding;
  const [own, setOwn] = useState<string | undefined>();
  const [consulting, setConsulting] = useState(false);
  const units = variants.flatMap((v) => v.units);
  const refs = variants.map(refsOf);
  // The same reference everywhere is said once, under the original.
  const oneRef = refs.every((r) => JSON.stringify(r) === JSON.stringify(refs[0]));
  const [whole, setWhole] = useState(false);
  // Each translation is compared with the most frequent one, and that one with the next.
  const marks = useMemo(() => variants.map((v, i) => differingRanges(variants[i === 0 ? 1 : 0]!.target, v.target)), [variants]);
  const place = (i: number): TextRange => ({ start: marks[i]![0]?.start ?? 0, end: marks[i]!.at(-1)?.end ?? 0 });
  const long = source.length > LONG || variants.some((v) => v.target.length > LONG);
  const part = (text: string, at: TextRange) => (whole ? { start: 0, end: text.length } : excerptAround(text, at, LONG));
  /** A text in another language, at the place where translation `i` differs. */
  const besides = (text: string, i: number) => <TextPart text={text} range={part(text, samePlace(variants[i]!.target, place(i), text))} />;
  const refLine = (r: [string, string][], i: number) =>
    r.map(([id, text]) => (
      <p key={id} className="text-xs text-slate-500">
        {id}: {besides(text, i)}
      </p>
    ));

  const useEverywhere = (v: Variant) => {
    const ctx = useStore.getState().qa?.ctx;
    if (!ctx) return;
    const leader = v.units.find((u) => u.status === 'reviewed') ?? v.units[0]!;
    changeRows('similar', units.filter((u) => !v.units.includes(u)).map((unit) => ({ file: unit.file, unit, next: followRow(unit, leader, ctx) })));
  };
  const applyOwn = () => {
    if (own === undefined || own.trim() === '') return;
    changeRows('similar', units.map((unit) => ({ file: unit.file, unit, next: editTarget(unit, own) })));
  };
  const allRight = () => changeRows('qaOk', rightCard(finding));

  return (
    <li className="rounded-lg bg-white p-3 text-sm shadow-sm ring-1 ring-slate-200">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1 select-text">
          <p className="font-medium text-slate-900">{besides(source, 0)}</p>
          {oneRef && refLine(refs[0]!, 0)}
          {long && (
            <Tip text={t('help.consistency.whole')}>
              <button type="button" className="mt-0.5 text-xs text-blue-700 underline" aria-expanded={whole} onClick={() => setWhole(!whole)}>
                {t(whole ? 'consistency.part' : 'consistency.whole')}
              </button>
            </Tip>
          )}
        </div>
        <span className="flex shrink-0 gap-2">
          <Tip text={t('help.consistency.consult')} align="end">
            <button type="button" className={`${plain} !text-violet-700`} aria-expanded={consulting} onClick={() => setConsulting(!consulting)}>
              {t('editor.consult')}
            </button>
          </Tip>
          <Tip text={t('help.consistency.own')} align="end">
            <button type="button" className={plain} aria-expanded={own !== undefined} onClick={() => setOwn(own === undefined ? variants[0]!.target : undefined)}>
              {t('consistency.own')}
            </button>
          </Tip>
          <Tip text={t('help.consistency.original')} align="end">
            <button type="button" className={plain} onClick={() => keepMany(units.map((unit) => ({ file: unit.file, unit })), true)}>
              {t('rowMenu.original')}
            </button>
          </Tip>
          <Tip text={t('help.consistency.right')} align="end">
            <button type="button" className={plain} onClick={allRight}>
              {t('consistency.right')}
            </button>
          </Tip>
        </span>
      </div>
      <ul className="mt-2 divide-y divide-slate-100 border-t border-slate-100">
        {variants.map((v, i) => (
          <li key={v.target} className="flex items-start gap-3 py-2">
            <span className="w-12 shrink-0 text-right text-xs tabular-nums leading-5 text-slate-500">{t('consistency.times', { count: v.units.length })}</span>
            <div className="min-w-0 flex-1 select-text">
              <p className="text-slate-900">
                <TextPart text={v.target} range={part(v.target, place(i))} marks={marks[i]!} />
              </p>
              {!oneRef && refLine(refs[i]!, i)}
              <p className="mt-0.5 flex flex-wrap gap-x-3 text-[11px] text-slate-500">
                {v.units.slice(0, PLACES).map((u) => (
                  <Tip key={rowId(u)} text={t('help.queue.open', { file: u.file })}>
                    <button type="button" className="max-w-xs truncate text-blue-700 underline" onClick={() => onOpen(u.file, u.key)}>
                      {t('consistency.place', { file: shortName(u.file).name, key: u.key })}
                    </button>
                  </Tip>
                ))}
                {v.units.length > PLACES && <span>{t('consistency.places', { count: v.units.length - PLACES })}</span>}
              </p>
            </div>
            <Tip text={t('help.consistency.use')} align="end">
              <button type="button" onClick={() => useEverywhere(v)} className="shrink-0 rounded-md bg-white px-2 py-1 text-xs font-medium text-emerald-800 ring-1 ring-inset ring-emerald-300 hover:bg-emerald-50">
                {t('consistency.use')}
              </button>
            </Tip>
          </li>
        ))}
      </ul>
      {consulting && (
        <div className="mt-1 h-[420px]">
          <ConsultChat
            id={chatId(variants[0]!.units[0]!)}
            row={() => {
              const now = own ?? variants[0]!.target;
              return consultRow(variants[0]!.units[0]!, now, variants.map((v) => v.target).filter((x) => x !== now));
            }}
            first={t('consult.first.same')}
            // The text goes to "another translation" of this card, where it can be applied to every row.
            onUse={(text) => setOwn(fromEditor(text))}
            onClose={() => setConsulting(false)}
          />
        </div>
      )}
      {own !== undefined && (
        <div className="mt-1 flex items-end gap-2 border-t border-slate-100 pt-2">
          <div className="min-w-0 flex-1">
            <Tip text={t('help.consistency.ownText')} block>
              <textarea
                autoFocus
                rows={Math.min(6, 1 + Math.floor(own.length / 90))}
                value={own}
                onChange={(e) => setOwn(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setOwn(undefined);
                  // A line break in the game's text is the code \n, never a real one.
                  else if (e.key === 'Enter') applyOwn();
                  else return;
                  e.preventDefault();
                  e.stopPropagation();
                }}
                aria-label={t('consistency.own')}
                className="block w-full rounded-md border border-slate-300 px-2 py-1 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
            </Tip>
          </div>
          <Tip text={t('help.consistency.applyOwn')} align="end">
            <button type="button" disabled={own.trim() === ''} onClick={applyOwn} className="shrink-0 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-40">
              {t('consistency.applyOwn', { count: units.length, rows: n(units.length) })}
            </button>
          </Tip>
        </div>
      )}
    </li>
  );
});

// ---------------------------------------------------------------- single rows

interface Shown {
  of: ReadonlyMap<Unit, RowFinding[]>;
  term: (unit: Unit, term: Term) => void;
}
const ShownFindings = createContext<Shown>({ of: new Map(), term: () => {} });

function useNote() {
  const { t, list } = { ...useI18n(), list: (x: readonly string[] | undefined) => (x ?? []).join(', ') };
  return (f: RowFinding) =>
    f.kind === 'numbers'
      ? t('consistency.note.numbers', { source: list(f.missing), target: list(f.extra) })
      : f.kind === 'pattern'
        ? t('consistency.note.pattern', { text: f.usual ?? '' })
        : t('consistency.note.term', { term: f.term ?? '', usual: f.usual ?? '', followed: f.followed ?? 0, total: f.total ?? 0 });
}

/** The row with its findings said to be right; without findings (the list of those) it is checked again. */
const decided = (unit: Unit, list: readonly RowFinding[]) => (list.length === 0 ? unacceptDifferences(unit) : list.reduce(acceptDifference, unit));

function FindingCell({ data }: { data?: Unit }) {
  const { t } = useI18n();
  const note = useNote();
  const shown = useContext(ShownFindings);
  const changeRows = useStore((s) => s.changeRows);
  if (!data) return null;
  const list = shown.of.get(data) ?? [];
  const term = list.find((f) => f.kind === 'term');
  // No finding: the row is in the list of accepted ones.
  return (
    <span className="flex h-full items-center gap-1.5">
      <span className="min-w-0 flex-1 truncate text-xs text-slate-700">{list.map(note).join(' · ')}</span>
      {term && (
        <Tip text={t('help.consistency.glossary')}>
          <button type="button" className={plain} onClick={() => shown.term(data, { source: term.term!, target: term.usual! })}>
            {t('consistency.glossary')}
          </button>
        </Tip>
      )}
      {(list.length > 0 || shown.of.size === 0) && (
        <Tip text={t(list.length > 0 ? 'help.consistency.rowRight' : 'help.consistency.back')}>
          <button type="button" className={plain} onClick={() => changeRows('qaOk', [{ file: data.file, unit: data, next: decided(data, list) }])}>
            {t(list.length > 0 ? 'consistency.right' : 'consistency.back')}
          </button>
        </Tip>
      )}
    </span>
  );
}

/** The copy is taken out, so the row waits for a translation like any other empty one. */
const untranslatedRow = (unit: Unit) => ({ file: unit.file, unit, next: editTarget(unit, '') });

/** The decision about a text that is still in the original's language. */
function CopyCell({ data }: { data?: Unit }) {
  const { t } = useI18n();
  const changeRows = useStore((s) => s.changeRows);
  const keepMany = useStore((s) => s.keepMany);
  if (!data) return null;
  return (
    <span className="flex h-full items-center gap-1.5">
      <Tip text={t('help.consistency.toTranslate')}>
        <button type="button" className={plain} onClick={() => changeRows('reset', [untranslatedRow(data)])}>
          {t('consistency.toTranslate')}
        </button>
      </Tip>
      <Tip text={t('help.consistency.keep')}>
        <button type="button" className={plain} onClick={() => keepMany([{ file: data.file, unit: data }], true)}>
          {t('grid.keep')}
        </button>
      </Tip>
    </span>
  );
}

function FindingTip({ unit, of }: { unit: Unit; of: ReadonlyMap<Unit, RowFinding[]> }) {
  const note = useNote();
  return (
    <span className="block space-y-1">
      {(of.get(unit) ?? []).map((f, i) => (
        <span key={i} className="block">
          {note(f)}
        </span>
      ))}
    </span>
  );
}

function Rows({
  project,
  filter,
  found,
  copies,
  query,
  onOpen,
  onFixAll,
}: {
  project: Project;
  filter: 'numbers' | 'pattern' | 'term' | 'copy' | 'accepted';
  found: Consistency;
  copies: Unit[];
  query: string;
  onOpen: (file: string, key: string) => void;
  onFixAll: (rows: Unit[]) => void;
}) {
  const { t, n } = useI18n();
  const changeRows = useStore((s) => s.changeRows);
  const toTranslate = (list: Unit[]) => {
    changeRows('reset', list.map(untranslatedRow));
    apiRef.current?.deselectAll();
  };
  const decide = (list: Unit[]) => {
    changeRows('qaOk', list.map((unit) => ({ file: unit.file, unit, next: decided(unit, of.get(unit) ?? []) })));
    apiRef.current?.deselectAll();
  };
  const apiRef = useRef<GridApi<Unit> | null>(null);
  const [asked, setAsked] = useState<{ unit: Unit; term: Term } | undefined>();
  const of = useMemo(() => {
    const out = new Map<Unit, RowFinding[]>();
    if (filter !== 'accepted' && filter !== 'copy') for (const f of found[filter]) out.set(f.unit, [...(out.get(f.unit) ?? []), f]);
    return out;
  }, [filter, found]);
  const rows = useMemo(() => (filter === 'accepted' ? found.accepted : filter === 'copy' ? copies : [...of.keys()]), [filter, found, copies, of]);
  const shown = useMemo((): Shown => ({ of, term: (unit, term) => setAsked({ unit, term }) }), [of]);
  const latest = useRef(of);
  useEffect(() => void (latest.current = of), [of]);
  const extra = useMemo(
    (): UnitCol => ({
      colId: 'finding',
      headerName: t(filter === 'copy' ? 'consistency.colCopy' : 'consistency.col'),
      headerTooltip: t(filter === 'copy' ? 'help.consistency.colCopy' : 'help.consistency.col'),
      cellRenderer: filter === 'copy' ? CopyCell : FindingCell,
      width: filter === 'copy' ? 230 : filter === 'accepted' ? 130 : filter === 'numbers' ? 310 : 400,
      sortable: false,
      filter: false,
      tips: { cell: (u, cut) => (cut && latest.current.has(u) ? { content: <FindingTip unit={u} of={latest.current} /> } : undefined) },
    }),
    [t, filter],
  );
  const grid = useUnitGrid({
    view: 'consistency',
    rows,
    config: project.config,
    withFile: true,
    extra,
    // Leaves room for the finding and the translation side by side.
    hiddenByDefault: ['key', ...project.config.bases.map((b) => `base:${b.name}`)],
    apiRef,
    scopeName: 'list',
    scopeRows: () => rows,
    onOpen,
    onFixAll,
    quickFilterText: query,
  });
  return (
    <ShownFindings.Provider value={shown}>
      <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-1.5 *:shrink-0 [&_button]:whitespace-nowrap">
        <p className="mr-auto min-w-0 flex-1 !shrink text-xs text-slate-600">{t(`help.consistency.${filter}`)}</p>
        {filter === 'copy' && (
          <Tip text={t('help.consistency.toTranslate')} align="end">
            <button type="button" className={plain} disabled={grid.selected.length === 0} onClick={() => toTranslate(grid.selected)}>
              {t('consistency.toTranslateMany', { count: n(grid.selected.length) })}
            </button>
          </Tip>
        )}
        {filter !== 'copy' && (
          <Tip text={t(filter === 'accepted' ? 'help.consistency.back' : 'help.consistency.rightMany')} align="end">
            <button type="button" className={plain} disabled={grid.selected.length === 0} onClick={() => decide(grid.selected)}>
              {t(filter === 'accepted' ? 'consistency.backMany' : 'consistency.rightMany', { count: n(grid.selected.length) })}
            </button>
          </Tip>
        )}
        {grid.bulkButtons}
        {grid.columnsButton}
      </div>
      {grid.grid}
      {grid.overlays}
      {asked && <GlossaryDialog unit={asked.unit} term={asked.term} onClose={() => setAsked(undefined)} />}
    </ShownFindings.Provider>
  );
}
