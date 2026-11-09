// §10 step 5: the previous source and the new source with a word diff, beside the target.
import { type Unit, wordDiff } from '@tw/core';
import { GameText, StatusChip } from './cells.tsx';

export function renamedFrom(u: Unit): string | undefined {
  return u.flags.find((f) => f.startsWith('key-renamed:'))?.slice('key-renamed:'.length);
}

export function DiffPanel({ unit, onAccept }: { unit: Unit; onAccept: () => void }) {
  const oldKey = renamedFrom(unit);
  const whitespace = unit.flags.includes('source-whitespace');
  const outside = unit.flags.includes('source-changed');
  const parts = unit.prevSource ? wordDiff(unit.prevSource, unit.source) : [];
  const fuzzy = unit.flags.find((f) => f === 'fuzzy' || f.startsWith('fuzzy:'));
  const title = fuzzy && !unit.prevSource ? 'Fuzzy proposal from the translation memory' : 'Source change';
  return (
    <section aria-label={title} className="border-t border-slate-200 bg-slate-50 px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-medium text-slate-900">{title}</h2>
        {fuzzy?.includes(':') && <span className="text-xs text-slate-600">match {Math.floor(Number(fuzzy.slice(6)) * 100)}%</span>}
        {unit.flags.includes('numbers-differ') && <span className="text-xs text-amber-700">only numbers differ: check them</span>}
        <StatusChip status={unit.status} />
        {whitespace && <span className="text-xs text-slate-600">whitespace only</span>}
        {oldKey !== undefined && (
          <span className="text-xs text-slate-600">
            key renamed from <code className="rounded bg-white px-1 font-mono ring-1 ring-slate-200">{oldKey}</code>
          </span>
        )}
        {outside && <span className="text-xs text-amber-700">source changed outside the app: no previous text</span>}
        <button
          type="button"
          onClick={onAccept}
          className="ml-auto rounded-md bg-emerald-600 px-3 py-1 text-sm font-medium text-white shadow-sm hover:bg-emerald-700"
          title="Keep the target as it is and mark the row reviewed"
        >
          Accept
        </button>
      </div>
      <div className="mt-2 grid gap-3 md:grid-cols-2">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{parts.length > 0 ? 'Source: previous → new' : 'Source'}</p>
          <p className="mt-1 rounded-md bg-white p-2 leading-relaxed ring-1 ring-slate-200" data-testid="word-diff">
            {parts.length === 0 ? (
              <GameText text={unit.source} />
            ) : (
              parts.map((p, i) =>
                p.op === 'same' ? (
                  <GameText key={i} text={p.text} />
                ) : p.op === 'del' ? (
                  <del key={i} className="mr-0.5 rounded-sm bg-rose-100 text-rose-800 decoration-rose-400">
                    <GameText text={whitespace ? p.text.replace(/ /g, '·') : p.text} />
                  </del>
                ) : (
                  <ins key={i} className="rounded-sm bg-emerald-100 text-emerald-800 no-underline">
                    <GameText text={whitespace ? p.text.replace(/ /g, '·') : p.text} />
                  </ins>
                ),
              )
            )}
          </p>
        </div>
        <div>
          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Target</p>
          <p className="mt-1 rounded-md bg-white p-2 leading-relaxed ring-1 ring-slate-200">
            {unit.target ? <GameText text={unit.target} /> : <span className="italic text-slate-400">empty</span>}
          </p>
        </div>
      </div>
    </section>
  );
}
