// Right-click on a row (M7 item 7): safe QA fixes for the row, or for every row with the same kind
// of problem in the selection or in the file (or list). A bulk fix first shows each change and the
// count; one Undo reverts the whole step. Rules without a safe fix offer nothing.
import { FIXABLE_RULES, fixRow, planFixes, type PlannedFix, type Unit } from '@tw/core';
import type { CellContextMenuEvent } from 'ag-grid-community';
import { useEffect, useRef, useState } from 'react';
import { Rich, Tip, useI18n } from '../i18n/index.tsx';
import { useStore } from '../store.ts';
import { GameText } from './cells.tsx';
import { ConfirmDialog } from './ConfirmDialog.tsx';

export interface RowScope {
  /** Rows of the current file (Translate view) or of the current list (QA view, Global queue). */
  scopeRows: () => Unit[];
  scopeName: 'file' | 'list';
  selectedRows: () => Unit[];
  /** Grid refresh after a fix. */
  refresh: () => void;
  /** Extra item: open the row in its file (views over many files). */
  onOpen?: ((file: string, key: string) => void) | undefined;
}

interface MenuState {
  at: { x: number; y: number };
  unit: Unit;
}

const PREVIEW_LIMIT = 300;

export function useRowMenu(scope: RowScope) {
  const { t, n } = useI18n();
  const qa = useStore((s) => s.qa);
  const applyFixes = useStore((s) => s.applyFixes);
  const [menu, setMenu] = useState<MenuState | undefined>();
  const [preview, setPreview] = useState<{ title: string; fixes: PlannedFix[] } | undefined>();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setMenu(undefined);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(undefined);
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    box.current?.querySelector('button')?.focus();
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  const onCellContextMenu = (e: CellContextMenuEvent<Unit>) => {
    const ev = e.event as MouseEvent | null | undefined;
    if (!e.data || !ev) return;
    setMenu({ at: { x: ev.clientX, y: ev.clientY }, unit: e.data });
  };

  const issuesOf = (u: Unit) => qa?.issues.get(`${u.file}\u0000${u.key}`) ?? [];
  const plan = (rows: Unit[], rule?: string) => (qa ? planFixes(rows.map((u) => ({ file: u.file, unit: u, issues: issuesOf(u) })), qa.ctx, rule) : []);
  const apply = (fixes: PlannedFix[]) => {
    applyFixes(fixes);
    scope.refresh();
  };

  let element: React.ReactNode = null;
  if (menu && qa) {
    const u = menu.unit;
    const own = fixRow(u, issuesOf(u), qa.ctx);
    const rules = [...new Set(issuesOf(u).map((i) => i.rule))].filter((r) => FIXABLE_RULES.has(r));
    const selected = scope.selectedRows();
    const items: { label: string; help: string; run: () => void }[] = [];
    if (own) {
      items.push({
        label: t('fix.row'),
        help: t('help.fix.row', { text: own.target }),
        run: () => apply([{ file: u.file, unit: u, before: u.target, after: own.target, rules: own.rules }]),
      });
    }
    for (const rule of rules) {
      const name = t(`qa.rule.${rule}`);
      if (selected.length > 1) {
        const fixes = plan(selected, rule);
        if (fixes.length > 0)
          items.push({
            label: t('fix.ruleSelection', { rule: name, count: n(fixes.length) }),
            help: t('help.fix.bulk'),
            run: () => setPreview({ title: t('fix.previewTitle', { rule: name }), fixes }),
          });
      }
      const fixes = plan(scope.scopeRows(), rule);
      if (fixes.length > 0)
        items.push({
          label: t(scope.scopeName === 'file' ? 'fix.ruleFile' : 'fix.ruleList', { rule: name, count: n(fixes.length) }),
          help: t('help.fix.bulk'),
          run: () => setPreview({ title: t('fix.previewTitle', { rule: name }), fixes }),
        });
    }
    element = (
      <div
        ref={box}
        role="menu"
        aria-label={t('fix.menuLabel')}
        style={{ left: Math.min(menu.at.x, window.innerWidth - 320), top: Math.min(menu.at.y, window.innerHeight - 200) }}
        className="fixed z-50 w-80 rounded-lg bg-white py-1 text-sm shadow-lg ring-1 ring-slate-200"
      >
        {items.map((it, i) => (
          <Tip key={i} text={it.help} block>
            <button
              type="button"
              role="menuitem"
              className="block w-full px-3 py-1.5 text-left hover:bg-slate-100 focus:bg-slate-100 focus:outline-none"
              onClick={() => {
                setMenu(undefined);
                it.run();
              }}
            >
              {it.label}
            </button>
          </Tip>
        ))}
        {items.length === 0 && <p className="px-3 py-1.5 text-slate-500">{t('fix.none')}</p>}
        {scope.onOpen && (
          <>
            <div className="my-1 border-t border-slate-100" />
            <Tip text={t('help.fix.openInFile', { file: u.file })} block>
              <button
                type="button"
                role="menuitem"
                className="block w-full px-3 py-1.5 text-left hover:bg-slate-100 focus:bg-slate-100 focus:outline-none"
                onClick={() => {
                  setMenu(undefined);
                  scope.onOpen!(u.file, u.key);
                }}
              >
                {t('fix.openInFile')}
              </button>
            </Tip>
          </>
        )}
      </div>
    );
  }
  if (preview) {
    element = (
      <ConfirmDialog
        title={preview.title}
        confirmLabel={t('fix.confirm', { count: preview.fixes.length })}
        confirmHelp={t('help.fix.confirm')}
        onCancel={() => setPreview(undefined)}
        onConfirm={() => {
          apply(preview.fixes);
          setPreview(undefined);
        }}
      >
        <p>
          <Rich text={t('fix.previewBody', { count: preview.fixes.length })} />
        </p>
        <ul className="mt-2 max-h-80 space-y-1.5 overflow-y-auto text-xs" aria-label={t('fix.previewList')}>
          {preview.fixes.slice(0, PREVIEW_LIMIT).map((f) => (
            <li key={`${f.file}\u0000${f.unit.key}`} className="rounded bg-slate-50 p-1.5">
              <p className="break-all font-mono text-[10px] text-slate-400">{f.unit.key}</p>
              <p className="text-rose-700 line-through decoration-rose-300">
                <SpacesShown text={f.before} />
              </p>
              <p className="text-emerald-800">
                <SpacesShown text={f.after} />
              </p>
            </li>
          ))}
        </ul>
        {preview.fixes.length > PREVIEW_LIMIT && <p className="mt-1 text-xs text-slate-500">{t('fix.previewMore', { count: preview.fixes.length - PREVIEW_LIMIT })}</p>}
      </ConfirmDialog>
    );
  }
  return { onCellContextMenu, element };
}

/** Game text with the spaces a fix is about made visible: at the ends and where two or more meet. */
function SpacesShown({ text }: { text: string }) {
  const t = useI18n((s) => s.t);
  return (
    <>
      {text.split(/(^\s+|\s+$| {2,})/u).map((part, i) =>
        part !== '' && /^\s+$/u.test(part) ? (
          <span key={i} className="rounded-sm bg-rose-100 text-rose-500 no-underline" title={t('fix.spaces', { count: part.length })}>
            {'·'.repeat(part.length)}
          </span>
        ) : (
          <GameText key={i} text={part} />
        ),
      )}
    </>
  );
}

/** After a fix: what was done, with Undo (one step for the whole action). */
export function FixNotice() {
  const { t } = useI18n();
  const lastFix = useStore((s) => s.lastFix);
  const undoFix = useStore((s) => s.undoFix);
  const [hidden, setHidden] = useState<unknown>();
  if (!lastFix || hidden === lastFix) return null;
  return (
    <div role="status" className="flex items-center gap-3 border-b border-emerald-200 bg-emerald-50 px-4 py-1.5 text-xs text-emerald-900">
      <span className="flex-1">{t('fix.done', { count: lastFix.count })}</span>
      <Tip text={t('help.fix.undo')} align="end">
        <button type="button" className="font-medium underline" onClick={() => undoFix()}>
          {t('fix.undo')}
        </button>
      </Tip>
      <Tip text={t('help.run.dismiss')} align="end">
        <button type="button" className="underline" onClick={() => setHidden(lastFix)}>
          {t('common.dismiss')}
        </button>
      </Tip>
    </div>
  );
}
