// A filter as a button with its count, for a row of them above a list.
import { Tip, useI18n } from '../i18n/index.tsx';

export function FilterChip({ label, count, help, active, onClick }: { label: string; count: number; help: string; active: boolean; onClick: () => void }) {
  const { n } = useI18n();
  return (
    <Tip text={help}>
      <button
        type="button"
        role="tab"
        aria-selected={active}
        onClick={onClick}
        className={`rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${
          active ? 'bg-slate-800 text-white ring-slate-800' : count === 0 ? 'bg-white text-slate-400 ring-slate-200' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'
        }`}
      >
        {label} <span className="tabular-nums opacity-70">{n(count)}</span>
      </button>
    </Tip>
  );
}
