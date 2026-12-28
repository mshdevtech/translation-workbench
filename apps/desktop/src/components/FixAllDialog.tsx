// Fix all… (M8 item 10): every safe QA fix in the current list, file or project, in one preview.
// Each change shows its file, key, rule, and the text before and after; rows and rules can be
// ticked off, with counts. Apply selected writes the ticked rows as one undoable step. Only rules
// that core's qafix marks safe take part.
import { FIXABLE_RULES, fixRow, type PlannedFix, qaKey, type Unit } from '@tw/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Rich, Tip, useI18n } from '../i18n/index.tsx';
import { useStore } from '../store.ts';
import { trapFocus } from './ConfirmDialog.tsx';
import { shortName } from './FileList.tsx';
import { OriginalLine } from './cells.tsx';
import { SpacesShown } from './RowMenu.tsx';

const SHOWN = 400;

export function FixAllDialog({ rows, scope, onClose }: { rows: readonly Unit[]; scope: 'project' | 'list' | 'file'; onClose: () => void }) {
  const { t, n } = useI18n();
  const qa = useStore((s) => s.qa);
  const applyFixes = useStore((s) => s.applyFixes);
  const box = useRef<HTMLDivElement>(null);

  // Rows with at least one safe fix, and which rules each can fix.
  const entries = useMemo(() => {
    if (!qa) return [];
    const out: { unit: Unit; rules: string[] }[] = [];
    for (const u of rows) {
      const issues = qa.issues.get(qaKey(u.file, u.key)) ?? [];
      const fixable = issues.filter((i) => FIXABLE_RULES.has(i.rule));
      if (fixable.length === 0) continue;
      const r = fixRow(u, fixable, qa.ctx);
      if (r) out.push({ unit: u, rules: r.rules });
    }
    return out;
  }, [rows, qa]);
  const allRules = useMemo(() => [...new Set(entries.flatMap((e) => e.rules))].sort(), [entries]);
  const [rules, setRules] = useState<ReadonlySet<string>>(() => new Set(allRules));
  const [off, setOff] = useState<ReadonlySet<Unit>>(() => new Set());

  const planned = useMemo(() => {
    if (!qa) return [];
    return entries.map((e) => {
      const issues = (qa.issues.get(qaKey(e.unit.file, e.unit.key)) ?? []).filter((i) => rules.has(i.rule) && e.rules.includes(i.rule));
      const r = issues.length > 0 ? fixRow(e.unit, issues, qa.ctx) : undefined;
      return { ...e, after: r?.target, applied: r?.rules ?? [] };
    });
  }, [entries, rules, qa]);
  const selected = planned.filter((p) => p.after !== undefined && !off.has(p.unit));
  const perRule = (rule: string) => entries.filter((e) => e.rules.includes(rule)).length;

  useEffect(() => {
    box.current?.querySelector<HTMLElement>('input, button')?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const apply = () => {
    const fixes: PlannedFix[] = selected.map((p) => ({ file: p.unit.file, unit: p.unit, before: p.unit.target, after: p.after!, rules: p.applied }));
    applyFixes(fixes);
    onClose();
  };
  const toggleRow = (u: Unit) => {
    const next = new Set(off);
    if (next.has(u)) next.delete(u);
    else next.add(u);
    setOff(next);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 p-4" onMouseDown={onClose}>
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby="fixall-title"
        className="flex max-h-[calc(100vh-32px)] w-full max-w-3xl flex-col rounded-xl bg-white p-5 shadow-xl ring-1 ring-slate-200"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={trapFocus}
      >
        <h2 id="fixall-title" className="text-base font-semibold text-slate-900">
          {t(`fixAll.title.${scope}`)}
        </h2>
        {entries.length === 0 ? (
          <p className="mt-2 text-sm text-slate-700">{t('fixAll.none')}</p>
        ) : (
          <>
            <p className="mt-1 text-sm text-slate-700">
              <Rich text={t('fixAll.intro', { count: entries.length })} />
            </p>
            <fieldset className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
              <legend className="sr-only">{t('fixAll.rules')}</legend>
              {allRules.map((rule) => (
                <Tip key={rule} text={t(`help.qa.rule.${rule}`)}>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={rules.has(rule)}
                      onChange={() => {
                        const next = new Set(rules);
                        if (next.has(rule)) next.delete(rule);
                        else next.add(rule);
                        setRules(next);
                      }}
                    />
                    {t('fixAll.rule', { rule: t(`qa.rule.${rule}`), count: perRule(rule) })}
                  </label>
                </Tip>
              ))}
            </fieldset>
            <div className="mt-2 flex items-center gap-3 text-xs">
              <Tip text={t('help.fixAll.all')}>
                <button type="button" className="underline" onClick={() => (setOff(new Set()), setRules(new Set(allRules)))}>
                  {t('fixAll.all')}
                </button>
              </Tip>
              <Tip text={t('help.fixAll.noneButton')}>
                <button type="button" className="underline" onClick={() => setOff(new Set(entries.map((e) => e.unit)))}>
                  {t('fixAll.noneButton')}
                </button>
              </Tip>
              <span className="ml-auto text-slate-600" role="status">
                {t('fixAll.selected', { count: selected.length, total: entries.length })}
              </span>
            </div>
            <ul className="mt-2 min-h-0 flex-1 space-y-1 overflow-y-auto text-xs" aria-label={t('fixAll.list')}>
              {planned.slice(0, SHOWN).map((p) => (
                <li key={qaKey(p.unit.file, p.unit.key)} className={`flex gap-2 rounded p-1.5 ${p.after === undefined ? 'bg-slate-50 opacity-50' : 'bg-slate-50'}`}>
                  <Tip text={t('help.fixAll.row')}>
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      aria-label={t('fixAll.rowLabel', { key: p.unit.key })}
                      disabled={p.after === undefined}
                      checked={p.after !== undefined && !off.has(p.unit)}
                      onChange={() => toggleRow(p.unit)}
                    />
                  </Tip>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap gap-x-2 text-[10px] text-slate-500">
                      <span className="font-medium">{shortName(p.unit.file).name}</span>
                      <span className="break-all font-mono">{p.unit.key}</span>
                      <span className="text-slate-600">{p.rules.map((r) => t(`qa.rule.${r}`)).join(', ')}</span>
                    </p>
                    <OriginalLine text={p.unit.source} />
                    <p className="text-rose-700 line-through decoration-rose-300">
                      <SpacesShown text={p.unit.target} />
                    </p>
                    {p.after !== undefined && (
                      <p className="text-emerald-800">
                        <SpacesShown text={p.after} />
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            {planned.length > SHOWN && <p className="mt-1 text-xs text-slate-500">{t('fixAll.more', { count: planned.length - SHOWN })}</p>}
          </>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <Tip text={t('help.confirm.cancel')}>
            <button type="button" onClick={onClose} className="rounded-md bg-white px-3 py-1.5 text-sm font-medium text-slate-700 shadow-sm ring-1 ring-inset ring-slate-300 hover:bg-slate-50">
              {t('common.cancel')}
            </button>
          </Tip>
          <Tip text={t('help.fixAll.apply')}>
            <button
              type="button"
              disabled={selected.length === 0}
              onClick={apply}
              className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
            >
              {t('fixAll.apply', { count: selected.length })}
            </button>
          </Tip>
        </div>
      </div>
    </div>
  );
}
