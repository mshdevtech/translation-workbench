import { type Glossary, type GlossaryHit, type QaIssue, qaKey, type Status, type Unit } from '@tw/core';
import type { CustomCellRendererProps } from 'ag-grid-react';
import { Fragment } from 'react';
import { useI18n } from '../i18n/index.tsx';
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
            <span className="px-0.5 text-slate-400" title={t('grid.lineBreak')}>
              ↵
            </span>
          )}
          {p}
        </Fragment>
      ))}
    </span>
  );
}

export function TextCell(props: CustomCellRendererProps<Unit, string>) {
  return props.value ? <GameText text={props.value} /> : null;
}

/**
 * Game text with glossary hits marked (§8 "Glossary hits highlighted"). In a source text the hit
 * is a source term; in a target text it is the glossary target of a term found in the source.
 */
export function GlossaryText({ text, hits, side, className = '' }: { text: string; hits: GlossaryHit[]; side: 'source' | 'target'; className?: string }) {
  const t = useI18n((s) => s.t);
  if (hits.length === 0) return <GameText text={text} className={className} />;
  const parts: React.ReactNode[] = [];
  let at = 0;
  hits.forEach((h, i) => {
    if (h.start > at) parts.push(<GameText key={`p${i}`} text={text.slice(at, h.start)} />);
    parts.push(
      <mark
        key={`m${i}`}
        className={`rounded-sm px-px ${side === 'source' ? 'bg-sky-100 text-inherit underline decoration-sky-400 decoration-dotted' : 'bg-emerald-100 text-inherit'}`}
        title={t('glossary.hit', { source: h.entry.source, target: h.entry.target, note: h.entry.note || '—' })}
      >
        <GameText text={text.slice(h.start, h.end)} />
      </mark>,
    );
    at = h.end;
  });
  if (at < text.length) parts.push(<GameText key="end" text={text.slice(at)} />);
  return <span className={className}>{parts}</span>;
}

/** Glossary hits of a row: source terms, and the targets of those terms found in the target. */
export function glossaryHits(glossary: Glossary | undefined, unit: Pick<Unit, 'source' | 'target'>): { source: GlossaryHit[]; target: GlossaryHit[] } {
  if (!glossary || glossary.entries.length === 0) return { source: [], target: [] };
  const source = glossary.sourceHits(unit.source);
  if (source.length === 0) return { source, target: [] };
  return { source, target: unit.target ? glossary.targetHits(unit.target, [...new Set(source.map((h) => h.entry))]) : [] };
}

export const useGlossary = () => useStore((s) => s.qa?.ctx.glossary);

export function SourceCell(props: CustomCellRendererProps<Unit, string>) {
  const glossary = useGlossary();
  if (!props.value || !props.data) return null;
  return <GlossaryText text={props.value} hits={glossaryHits(glossary, props.data).source} side="source" />;
}

/** Empty target shows the source as grey ghost text: that is what will ship (§8). */
export function TargetCell(props: CustomCellRendererProps<Unit, string>) {
  const glossary = useGlossary();
  if (props.value && props.data) return <GlossaryText text={props.value} hits={glossaryHits(glossary, props.data).target} side="target" />;
  return props.data?.source ? <GameText text={props.data.source} className="italic text-slate-400" /> : null;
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

const STATUS_STYLE: Record<Status, string> = {
  untranslated: 'bg-slate-100 text-slate-500 ring-slate-200',
  inherited: 'bg-sky-50 text-sky-700 ring-sky-200',
  mt: 'bg-violet-50 text-violet-700 ring-violet-200',
  edited: 'bg-amber-50 text-amber-800 ring-amber-200',
  reviewed: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  'needs-review': 'bg-rose-50 text-rose-700 ring-rose-200',
};

/** A status as a coloured chip, named in the interface language; help explains the status. */
export function StatusChip({ status }: { status: Status }) {
  const t = useI18n((s) => s.t);
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium leading-4 ring-1 ring-inset ${STATUS_STYLE[status]}`}
      title={t(`help.status.${status}`)}
    >
      {t(`status.${status}`)}
    </span>
  );
}

export function StatusCell(props: CustomCellRendererProps<Unit, Status>) {
  return props.value ? <StatusChip status={props.value} /> : null;
}
