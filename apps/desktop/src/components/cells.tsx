import { excerptAround, type Glossary, type GlossaryHit, issueMarks, type Mark, needsTranslation, type QaIssue, qaKey, type Status, type TextRange, type Unit, type UnitMarks } from '@tw/core';
import type { CustomCellRendererProps } from 'ag-grid-react';
import { Fragment } from 'react';
import { Tip, useI18n } from '../i18n/index.tsx';
import { cut } from '../logic/marks.ts';
import { type ShownStatus, shownStatus } from '../logic/files.ts';
import { useStore } from '../store.ts';

/** Game text writes line breaks as the two characters `\n`; show them as a dim ↵ glyph. */
export function GameText({ text, className = '' }: { text: string; className?: string }) {
  const t = useI18n((s) => s.t);
  const parts = text.split('\\n');
  return (
    <span className={className}>
      {parts.map((p, i) => (
        <Fragment key={i}>
          {i > 0 && (
            <span className="px-0.5 text-slate-400" aria-label={t('grid.lineBreak')}>
              ↵
            </span>
          )}
          {p}
        </Fragment>
      ))}
    </span>
  );
}

/** A part of a text, with some of its words marked. */
export function TextPart({ text, range, marks = [] }: { text: string; range: TextRange; marks?: readonly TextRange[] }) {
  const out: React.ReactNode[] = [];
  let at = range.start;
  const plainTo = (end: number) => {
    if (end > at) out.push(<GameText key={at} text={text.slice(at, end)} />);
    at = Math.max(at, end);
  };
  for (const m of marks) {
    const start = Math.max(m.start, range.start);
    const end = Math.min(m.end, range.end);
    if (end <= start) continue;
    plainTo(start);
    out.push(
      <mark key={`m${start}`} className="rounded-sm bg-amber-100 text-inherit">
        <GameText text={text.slice(start, end)} />
      </mark>,
    );
    at = end;
  }
  plainTo(range.end);
  return (
    <>
      {range.start > 0 && '… '}
      {out}
      {range.end < text.length && ' …'}
    </>
  );
}

/** What a preview shows of a long text: about four lines. */
const PREVIEW = 300;

/** Where to look in a text of a preview: the words to mark, and the place to show when it is long. */
export interface PreviewPlace {
  marks: readonly TextRange[];
  at: TextRange;
}

function PreviewText({ text, place }: { text: string; place: PreviewPlace }) {
  const far = (r: TextRange) => Math.abs(r.start - place.at.start);
  const mark = place.marks.length > 0 ? place.marks.reduce((a, b) => (far(b) < far(a) ? b : a)) : undefined;
  return <TextPart text={text} range={excerptAround(text, mark ?? place.at, PREVIEW)} marks={place.marks} />;
}

/** The original above a change in a preview: what the translation should say. */
export function OriginalLine({ text, place }: { text: string; place?: PreviewPlace }) {
  const t = useI18n((s) => s.t);
  if (text === '') return null;
  return (
    <span className={`${place ? 'block' : 'line-clamp-4'} text-slate-700`} title={text.replaceAll('\\n', '\n')}>
      <span className="text-slate-500">{t('changes.original')} </span>
      {place ? <PreviewText text={text} place={place} /> : <GameText text={text} />}
    </span>
  );
}

/** The references under the original in a preview, those that have a text. */
export function ReferenceLines({ refs, place }: { refs: Readonly<Record<string, string>>; place: (id: string, text: string) => PreviewPlace }) {
  return Object.entries(refs).map(([id, text]) =>
    text.trim() === '' ? null : (
      <span key={id} className="block text-slate-500" title={text.replaceAll('\\n', '\n')}>
        {id}: <PreviewText text={text} place={place(id, text)} />
      </span>
    ),
  );
}

export function TextCell(props: CustomCellRendererProps<Unit, string>) {
  return props.value ? <GameText text={props.value} /> : null;
}

/** How a QA mark looks: red for an error, amber for a warning. */
export const markStyle = (severity: Mark['severity']) =>
  severity === 'error' ? 'rounded-sm bg-rose-200 text-inherit outline outline-1 outline-rose-400' : 'rounded-sm bg-amber-200 text-inherit outline outline-1 outline-amber-400';

const NO_MARKS: UnitMarks = { source: [], target: [] };
/** The places of the row's findings that still count. Follows the store: QA is rechecked after an edit. */
export function useMarks(unit: Unit | undefined): UnitMarks {
  const issues = useStore((s) => (unit ? s.qa?.issues.get(qaKey(unit.file, unit.key)) : undefined));
  return unit && issues ? issueMarks(unit, issues) : NO_MARKS;
}
/** The same outside a component (tooltips). */
export function marksOf(unit: Unit): UnitMarks {
  return issueMarks(unit, useStore.getState().qa?.issues.get(qaKey(unit.file, unit.key)) ?? []);
}

/**
 * Game text with glossary hits (§8 "Glossary hits highlighted") and QA marks (M9). In a source text
 * a hit is a source term; in a target text it is the glossary target of a term found in the source.
 */
export function GlossaryText({ text, hits, side, marks = [], className = '' }: { text: string; hits: GlossaryHit[]; side: 'source' | 'target'; marks?: readonly Mark[]; className?: string }) {
  const t = useI18n((s) => s.t);
  if (hits.length + marks.length === 0) return <GameText text={text} className={className} />;
  return (
    <span className={className}>
      {cut(text.length, hits, marks).map(({ start, end, a: h, b: mark }) => {
        const body = <GameText text={text.slice(start, end)} />;
        const hit = h && (
          <mark
            className={`rounded-sm px-px ${side === 'source' ? 'bg-sky-100 text-inherit underline decoration-sky-400 decoration-dotted' : 'bg-emerald-100 text-inherit'}`}
            aria-label={t('glossary.hit', { source: h.entry.source, target: h.entry.target, note: h.entry.note || '—' })}
          >
            {body}
          </mark>
        );
        return (
          <Fragment key={start}>
            {mark ? (
              <mark data-qa={mark.severity} className={markStyle(mark.severity)}>
                {body}
              </mark>
            ) : (
              (hit ?? body)
            )}
          </Fragment>
        );
      })}
    </span>
  );
}

/** Glossary hits of a row: source terms, and the targets found for them and for the terms of the references. */
export function glossaryHits(glossary: Glossary | undefined, unit: Pick<Unit, 'source' | 'target'> & Partial<Pick<Unit, 'refs'>>): { source: GlossaryHit[]; target: GlossaryHit[] } {
  if (!glossary || glossary.entries.length === 0) return { source: [], target: [] };
  const source = glossary.sourceHits(unit.source);
  if (!unit.target) return { source, target: [] };
  const entries = glossary.entriesIn(unit);
  return { source, target: entries.length > 0 ? glossary.targetHits(unit.target, entries) : [] };
}

export const useGlossary = () => useStore((s) => s.qa?.ctx.glossary);

export function SourceCell(props: CustomCellRendererProps<Unit, string>) {
  const glossary = useGlossary();
  const marks = useMarks(props.data);
  if (!props.value || !props.data) return null;
  return <GlossaryText text={props.value} hits={glossaryHits(glossary, props.data).source} side="source" marks={marks.source} />;
}

/** A reference, with the terms that are in its language. */
export function RefCell(props: CustomCellRendererProps<Unit, string>) {
  const glossary = useGlossary();
  if (!props.value) return null;
  const id = props.column?.getColId().replace(/^ref:/, '') ?? '';
  return <GlossaryText text={props.value} hits={glossary?.refHits(id, props.value) ?? []} side="source" />;
}

/** What a grid passes to its cells. */
export interface CellContext {
  /** Opens "Translate from…" and the paste items for an empty translation (M8 item 7). */
  openTranslate?: (node: CustomCellRendererProps<Unit>['node'], at: { x: number; y: number }) => void;
  /** The buttons at the end of the row under the pointer. */
  rowActions?: RowActions;
}

/**
 * Empty target shows the source as grey ghost text: that is what will ship (§8). On hover or focus
 * an empty target also shows a small Translate… button (M8 item 7).
 */
/** What one click in a row does: the same as its row menu, without opening it. */
export interface RowActions {
  review: (u: Unit) => void;
  draft: (u: Unit) => void;
  keep: (u: Unit) => void;
  /** Takes the translation out and keeps the original. */
  original: (u: Unit) => void;
  /** Clears "keep as is": the row waits for a translation. */
  unkeep: (u: Unit) => void;
}

/** A draft that would change the row. */
export const hasNewDraft = (u: Unit) => !!u.mt.deepl && u.target !== u.mt.deepl;

const isOriginal = (u: Unit) => ['kept', 'skipped'].includes(shownStatus(u));

/** The buttons of the row under the pointer, at the right end of a cell: only those that would change it. */
function RowButtons({ unit, actions, ids, inline = false }: { unit: Unit; actions: RowActions | undefined; ids: readonly (keyof RowActions)[]; inline?: boolean }) {
  const t = useI18n((s) => s.t);
  const warned = useStore((s) => s.qa?.issues.get(qaKey(unit.file, unit.key))?.some((i) => i.severity === 'warning') ?? false);
  if (!actions) return null;
  const buttons = ([
    { id: 'draft', on: hasNewDraft(unit), run: actions.draft, style: 'text-blue-700 ring-blue-200 hover:bg-blue-50' },
    { id: 'keep', on: needsTranslation(unit), run: actions.keep, style: 'text-slate-700 ring-slate-300 hover:bg-slate-50' },
    { id: 'unkeep', on: shownStatus(unit) === 'kept', run: actions.unkeep, style: 'text-blue-700 ring-blue-200 hover:bg-blue-50' },
    { id: 'original', on: unit.target !== '' && !isOriginal(unit), run: actions.original, style: 'text-slate-700 ring-slate-300 hover:bg-slate-50' },
    { id: 'review', on: shownStatus(unit) !== 'kept' && unit.target !== '' && (unit.status !== 'reviewed' || warned), run: actions.review, style: 'text-emerald-800 ring-emerald-300 hover:bg-emerald-50' },
  ] satisfies { id: keyof RowActions; [k: string]: unknown }[]).filter((b) => b.on && ids.includes(b.id));
  if (buttons.length === 0) return null;
  return (
    <span className={`hidden items-center gap-1 in-[.ag-row-hover]:flex ${inline ? 'shrink-0 in-[.ag-cell-focus]:flex' : 'absolute inset-y-0 right-1'}`}>
      {buttons.map((b) => (
        <Tip key={b.id} text={t(`help.inline.${b.id}`)} align="end">
          <button
            type="button"
            tabIndex={-1}
            aria-label={t(`inline.${b.id}Label`)}
            onMouseDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              b.run(unit);
            }}
            className={`rounded bg-white px-1.5 text-[11px] leading-5 ring-1 ${b.style}`}
          >
            {t(`inline.${b.id}`)}
          </button>
        </Tip>
      ))}
    </span>
  );
}

/** The DeepL draft, with the button that takes it into the translation. */
export function DraftCell(props: CustomCellRendererProps<Unit, string, CellContext>) {
  return (
    <>
      {props.value ? <GameText text={props.value} /> : null}
      {props.data && <RowButtons unit={props.data} actions={props.context?.rowActions} ids={['draft']} />}
    </>
  );
}

export function TargetCell(props: CustomCellRendererProps<Unit, string, CellContext>) {
  const t = useI18n((s) => s.t);
  const glossary = useGlossary();
  const marks = useMarks(props.data);
  if (props.value && props.data)
    return (
      <>
        <GlossaryText text={props.value} hits={glossaryHits(glossary, props.data).target} side="target" marks={marks.target} />
        <RowButtons unit={props.data} actions={props.context?.rowActions} ids={['original', 'unkeep', 'review']} />
      </>
    );
  if (props.data && shownStatus(props.data) === 'kept')
    return (
      <>
        <GameText text={props.data.source} className="text-slate-500" />
        <RowButtons unit={props.data} actions={props.context?.rowActions} ids={['unkeep']} />
      </>
    );
  const open = props.context?.openTranslate;
  return (
    <span className="flex min-w-0 items-center gap-1">
      <span className="min-w-0 flex-1 truncate">{props.data?.source ? <GameText text={props.data.source} className="italic text-slate-400" /> : null}</span>
      {props.data && <RowButtons unit={props.data} actions={props.context?.rowActions} ids={['keep']} inline />}
      {open && props.data && (
        <Tip text={t('help.rowMenu.inline')}>
          <button
            type="button"
            tabIndex={-1}
            onMouseDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              const r = e.currentTarget.getBoundingClientRect();
              open(props.node, { x: r.left, y: r.bottom + 2 });
            }}
            className="shrink-0 rounded bg-white px-1.5 text-[11px] leading-5 text-blue-700 opacity-0 ring-1 ring-blue-200 hover:bg-blue-50 in-[.ag-row-hover]:opacity-100 in-[.ag-cell-focus]:opacity-100"
          >
            {t('rowMenu.inline')}
          </button>
        </Tip>
      )}
    </span>
  );
}

/** QA issues of a row as two small counts: errors (red) and warnings (amber). */
export function QaCounts({ issues }: { issues: readonly QaIssue[] }) {
  const { t, n } = useI18n();
  const errors = issues.filter((i) => i.severity === 'error').length;
  const warnings = issues.length - errors;
  if (issues.length === 0) return null;
  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-medium tabular-nums">
      {errors > 0 && <span className="rounded-full bg-rose-100 px-1.5 text-rose-700" aria-label={t('qa.errorCount', { count: errors })}>{n(errors)}</span>}
      {warnings > 0 && <span className="rounded-full bg-amber-100 px-1.5 text-amber-800" aria-label={t('qa.warningCount', { count: warnings })}>{n(warnings)}</span>}
    </span>
  );
}

/** Reads the store, not the cell value: QA is rechecked after the edit that refreshed the cell. */
export function QaCell(props: CustomCellRendererProps<Unit>) {
  const issues = useStore((s) => (props.data ? s.qa?.issues.get(qaKey(props.data.file, props.data.key)) : undefined));
  return issues ? <QaCounts issues={issues} /> : null;
}

const STATUS_STYLE: Record<ShownStatus, string> = {
  kept: 'bg-white text-slate-600 ring-slate-300',
  skipped: 'bg-white text-slate-400 ring-slate-200',
  untranslated: 'bg-slate-100 text-slate-500 ring-slate-200',
  inherited: 'bg-sky-50 text-sky-700 ring-sky-200',
  mt: 'bg-violet-50 text-violet-700 ring-violet-200',
  edited: 'bg-amber-50 text-amber-800 ring-amber-200',
  reviewed: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  'needs-review': 'bg-rose-50 text-rose-700 ring-rose-200',
};

/** A status as a coloured chip, named in the interface language; help explains the status. */
export function StatusChip({ status }: { status: ShownStatus }) {
  const t = useI18n((s) => s.t);
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium leading-4 ring-1 ring-inset ${STATUS_STYLE[status]}`}>
      {t(`status.${status}`)}
    </span>
  );
}

export function StatusCell(props: CustomCellRendererProps<Unit, Status>) {
  return props.data ? <StatusChip status={shownStatus(props.data)} /> : null;
}

/** The full text of a cell in its tooltip (M8 item 3): game line breaks as real ones, QA marks (M9). */
export function FullText({ text, ghost = false, marks = [] }: { text: string; ghost?: boolean; marks?: readonly Mark[] }) {
  return (
    <span className={ghost ? 'italic text-slate-500' : ''}>
      <MarkedLines text={text} marks={marks} />
    </span>
  );
}

/** Every finding that covers a piece of the text, for its tooltip in the editor. */
const issuesAt = (marks: readonly Mark[], start: number, end: number) => [...new Set(marks.filter((m) => m.start <= start && m.end >= end).map((m) => m.issue))].join(' ');

/** Findings in a (dark) tooltip: what is wrong here, and what the rule is about. */
export function IssueNotes({ issues }: { issues: readonly QaIssue[] }) {
  const { t, m } = useI18n();
  return (
    <span className="block space-y-2" data-testid="issue-notes">
      {issues.map((i, k) => (
        <span key={k} className="block">
          <span className={`block font-semibold ${i.severity === 'error' ? 'text-rose-300' : 'text-amber-300'}`}>
            {t(`qa.severity.${i.severity}`)} · {t(`qa.rule.${i.rule}`)}
          </span>
          <span className="block break-words">{m({ code: `qa.${i.rule}`, params: i.params })}</span>
          <span className="block text-slate-300">{t(`help.qa.rule.${i.rule}`)}</span>
        </span>
      ))}
    </span>
  );
}

/** Text with QA marks and real line breaks. A marked line break shows a ↵. */
export function MarkedLines({ text, marks }: { text: string; marks: readonly Mark[] }) {
  return cut(text.length, marks, []).map(({ start, end, a: mark }) => {
    const piece = text.slice(start, end);
    if (!mark) return <Fragment key={start}>{piece.replaceAll('\\n', '\n')}</Fragment>;
    const isBreak = piece === '\\n';
    return (
      <Fragment key={start}>
        <mark data-qa={mark.severity} data-issues={issuesAt(marks, start, end)} className={markStyle(mark.severity)}>
          {isBreak ? '↵' : piece.replaceAll('\\n', '\n')}
        </mark>
        {isBreak && '\n'}
      </Fragment>
    );
  });
}

/** Glossary terms found in a cell, listed under its full text in the tooltip. */
export function GlossaryList({ hits }: { hits: GlossaryHit[] }) {
  const t = useI18n((s) => s.t);
  const seen = new Set<string>();
  const list = hits.filter((h) => !seen.has(h.entry.source) && seen.add(h.entry.source));
  if (list.length === 0) return null;
  return (
    <ul className="mt-1.5 space-y-0.5 border-t border-slate-100 pt-1.5 text-xs text-slate-600">
      {list.map((h) => (
        <li key={h.entry.source}>{t('glossary.hit', { source: h.entry.source, target: h.entry.target, note: h.entry.note || '—' })}</li>
      ))}
    </ul>
  );
}

/** The marks alone, to lie under a text box that holds the same text: the letters are not visible. */
export function MarkedUnderlay({ text, marks }: { text: string; marks: readonly Mark[] }) {
  return cut(text.length, marks, []).map(({ start, end, a: mark }) => {
    const piece = text.slice(start, end);
    if (!mark) return <Fragment key={start}>{piece}</Fragment>;
    // The ↵ of a marked line break takes no room, so the lines stay under those of the box.
    return piece === '\n' ? (
      <Fragment key={start}>
        <mark data-qa={mark.severity} data-issues={issuesAt(marks, start, end)} className={`${markStyle(mark.severity)} absolute`}>
          <span className="text-slate-700">↵</span>
        </mark>
        {piece}
      </Fragment>
    ) : (
      <mark key={start} data-qa={mark.severity} data-issues={issuesAt(marks, start, end)} className={markStyle(mark.severity)}>
        {piece}
      </mark>
    );
  });
}
