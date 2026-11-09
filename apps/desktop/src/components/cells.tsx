import type { Status, Unit } from '@tw/core';
import type { CustomCellRendererProps } from 'ag-grid-react';
import { Fragment } from 'react';
import { useI18n } from '../i18n/index.tsx';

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

/** Empty target shows the source as grey ghost text: that is what will ship (§8). */
export function TargetCell(props: CustomCellRendererProps<Unit, string>) {
  if (props.value) return <GameText text={props.value} />;
  return props.data?.source ? <GameText text={props.data.source} className="italic text-slate-400" /> : null;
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
