// Right-click on a row or cell (M7 item 7, M8 item 6): copy, paste the original or a reference
// into the translation, a machine draft from DeepL, safe QA fixes (for the row, or every row with
// the same kind of problem in the selection, file or list), Mark reviewed and Reset row. With
// several rows selected and the clicked row among them, the row actions apply to all of them.
// Every change is one undoable step. A bulk fix first shows each change and the count.
import { acceptIssues, canAcceptIssue, editTarget, FIXABLE_RULES, fixRow, hasAcceptedIssues, planFixes, type PlannedFix, type ProjectConfig, rowState, unacceptIssues, type Unit } from '@tw/core';
import type { CellContextMenuEvent, GridApi, IRowNode } from 'ag-grid-community';
import { useCallback, useEffect, useState } from 'react';
import { Rich, Tip, useI18n } from '../i18n/index.tsx';
import { chatId, consultRow, firstQuestion, promptFor, useConsult } from '../consult.ts';
import { useStore } from '../store.ts';
import { closeTip } from '../tooltip.tsx';
import { GameText } from './cells.tsx';
import { GlossaryDialog } from './GlossaryForm.tsx';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { ContextMenu, type MenuItem } from './ContextMenu.tsx';
import { cellText, copyText, rowsTsv } from './gridCopy.ts';
import { useTranslateRows } from './TranslateRows.tsx';

export interface RowScope {
  /** Rows of the current file (Translate view) or of the current list (QA view, Global queue). */
  scopeRows: () => Unit[];
  scopeName: 'file' | 'list';
  api: React.RefObject<GridApi<Unit> | null>;
  config: ProjectConfig;
  /** Grid refresh after a change. */
  refresh: () => void;
  /** Marks rows reviewed; asks first when that would accept warnings of several rows. */
  review: (rows: Unit[]) => void;
  /** Takes the DeepL drafts of these rows; asks first when that would replace translations. */
  takeDrafts: (rows: Unit[]) => void;
  /** Marks the rows keep-as-is, or clears the mark when all of them have it. */
  toggleKeep: (rows: Unit[]) => void;
  /** Extra item: open the row in its file (views over many files). */
  onOpen?: ((file: string, key: string) => void) | undefined;
  /** Fix all… for these rows (the dialog with every proposed change). */
  onFixAll?: ((rows: Unit[]) => void) | undefined;
  /** Copies the cell range when the clicked cell is in one; false when there is none. */
  copyRangeAt?: ((row: number | null, col: string) => boolean) | undefined;
}

interface MenuState {
  at: { x: number; y: number };
  node: IRowNode<Unit>;
  col?: string | undefined;
  /** Only the translate and paste items (the button in an empty translation cell). */
  translateOnly?: boolean | undefined;
}

const PREVIEW_LIMIT = 300;
const hasText = (s: string | undefined): s is string => s !== undefined && s.trim() !== '';

export function useRowMenu(scope: RowScope) {
  const { t, n } = useI18n();
  const qa = useStore((s) => s.qa);
  const applyFixes = useStore((s) => s.applyFixes);
  const changeRows = useStore((s) => s.changeRows);
  const [menu, setMenu] = useState<MenuState | undefined>();
  const [preview, setPreview] = useState<{ title: string; fixes: PlannedFix[] } | undefined>();
  const [term, setTerm] = useState<Unit | undefined>();
  const translate = useTranslateRows(scope.refresh);

  const onCellContextMenu = (e: CellContextMenuEvent<Unit>) => {
    const ev = e.event as MouseEvent | null | undefined;
    if (!e.data || !ev) return;
    closeTip(); // the cell's tooltip must not cover the menu
    setMenu({ at: { x: ev.clientX, y: ev.clientY }, node: e.node, col: e.column.getColId() });
  };
  /** The button in an empty translation cell opens the translate part of the menu. */
  const openTranslate = useCallback((node: IRowNode<Unit>, at: { x: number; y: number }) => setMenu({ at, node, translateOnly: true }), []);

  const issuesOf = (u: Unit) => qa?.issues.get(`${u.file}\u0000${u.key}`) ?? [];
  const plan = (rows: Unit[], rule?: string) => (qa ? planFixes(rows.map((u) => ({ file: u.file, unit: u, issues: issuesOf(u) })), qa.ctx, rule) : []);
  const apply = (fixes: PlannedFix[]) => {
    applyFixes(fixes);
    scope.refresh();
  };
  const change = (kind: Parameters<typeof changeRows>[0], rows: Unit[], next: (u: Unit) => Unit) => {
    changeRows(
      kind,
      rows.map((u) => ({ file: u.file, unit: u, next: next(u) })),
    );
    scope.refresh();
  };

  let element: React.ReactNode = null;
  if (menu?.node.data) {
    const u = menu.node.data;
    const api = scope.api.current;
    const selected = api?.getSelectedRows() ?? [];
    // The clicked row with the other selected rows, when it is one of them.
    const rows = selected.length > 1 && selected.includes(u) ? selected : [u];
    const many = rows.length > 1;
    const count = rows.length;
    const refs = scope.config.languages.reference;
    const empty = rows.filter((r) => r.target === '');
    const items: MenuItem[] = [];

    if (!menu.translateOnly) {
      // Copy is what you clicked: the cell, or the range or selected rows it belongs to (M8 follow-up).
      const col = menu.col && !menu.col.startsWith('ag-Grid-') ? menu.col : undefined;
      items.push({
        label: t('rowMenu.copy'),
        help: t('help.rowMenu.copy'),
        shortcut: 'Ctrl+C',
        disabled: !api || (!col && !many),
        run: () => {
          if (!api) return;
          if (col && scope.copyRangeAt?.(menu.node.rowIndex, col)) return;
          if (many) {
            const nodes = rows.map((r) => api.getRowNode(`${r.file}\u0000${r.key}`)).filter((x): x is IRowNode<Unit> => !!x);
            void copyText(rowsTsv(api, nodes));
          } else if (col) void copyText(cellText(api, menu.node, col));
        },
      });
      if (!many) {
        items.push({ label: t('rowMenu.copyRow'), help: t('help.rowMenu.copyRow'), run: () => api && void copyText(rowsTsv(api, [menu.node])) });
      }
    }
    // Free: the original or a reference as the translation, no service involved.
    items.push({
      separator: true,
      label: many ? t('rowMenu.pasteOriginalMany', { count }) : t('rowMenu.pasteOriginal'),
      help: t('help.rowMenu.pasteOriginal'),
      run: () => change('paste', rows, (r) => editTarget(r, r.source)),
    });
    items.push({
      label: t('rowMenu.pasteRef'),
      help: t('help.rowMenu.pasteRef'),
      disabled: !refs.some((r) => rows.some((x) => hasText(x.refs[r.id]))),
      submenu: refs.map((r) => ({
        label: r.id,
        disabled: !rows.some((x) => hasText(x.refs[r.id])),
        run: () => change('paste', rows.filter((x) => hasText(x.refs[r.id])), (x) => editTarget(x, x.refs[r.id]!)),
      })),
    });
    // DeepL: only for rows without a translation, from an input the rows have text in.
    const inputs = [
      { id: 'source', label: t('rowMenu.fromOriginal', { lang: scope.config.languages.source }), has: (x: Unit) => hasText(x.source) },
      ...refs.map((r) => ({ id: r.id, label: t('rowMenu.fromRef', { id: r.id, lang: r.lang }), has: (x: Unit) => hasText(x.refs[r.id]) })),
    ];
    items.push({
      label: many ? t('rowMenu.translateMany', { count: empty.length }) : t('rowMenu.translate'),
      help: t('help.rowMenu.translate'),
      disabled: empty.length === 0 || translate.busy,
      submenu: inputs.map((i) => ({
        label: i.label,
        disabled: !empty.some(i.has),
        run: () => void translate.start(empty.filter(i.has).map((x) => ({ file: x.file, unit: x })), i.id),
      })),
    });

    // One row: its editor opens with the conversation beside it.
    if (!many && api) {
      items.push({
        label: t('editor.consult'),
        help: t('help.editor.consult'),
        run: () => {
          const at = menu.node.rowIndex;
          if (at === null) return;
          useConsult.getState().setOpenFor(chatId(u));
          // After the menu has closed and given the focus back.
          requestAnimationFrame(() => {
            api.setFocusedCell(at, 'target');
            api.startEditingCell({ rowIndex: at, colKey: 'target' });
          });
        },
      });
      items.push({ label: t('consult.copyPrompt'), help: t('help.consult.copyPrompt'), run: () => void copyText(promptFor(consultRow(u, u.target), firstQuestion(u.target))) });
    }

    const drafts = rows.filter((x) => !!x.mt.deepl && x.target !== x.mt.deepl);
    if (drafts.length > 0) {
      items.push({
        label: many ? t('rowMenu.draftMany', { count: drafts.length }) : t('rowMenu.draft'),
        help: t('help.rowMenu.draft', { text: drafts[0]!.mt.deepl! }),
        ...(many ? {} : { shortcut: 'Ctrl+Enter' }),
        run: () => scope.takeDrafts(drafts),
      });
    }

    if (!menu.translateOnly) {
      // Safe QA fixes.
      if (qa) {
        const own = fixRow(u, issuesOf(u), qa.ctx);
        const rules = [...new Set(issuesOf(u).map((i) => i.rule))].filter((r) => FIXABLE_RULES.has(r));
        let first = true;
        const sep = () => {
          const s = first;
          first = false;
          return s;
        };
        if (own) {
          items.push({
            separator: sep(),
            label: t('fix.row'),
            help: t('help.fix.row', { text: own.target }),
            run: () => apply([{ file: u.file, unit: u, before: u.target, after: own.target, rules: own.rules }]),
          });
        }
        for (const rule of rules) {
          const name = t(`qa.rule.${rule}`);
          if (many) {
            const fixes = plan(rows, rule);
            if (fixes.length > 0) items.push({ separator: sep(), label: t('fix.ruleSelection', { rule: name, count: fixes.length }), help: t('help.fix.bulk'), run: () => setPreview({ title: t('fix.previewTitle', { rule: name }), fixes }) });
          }
          const fixes = plan(scope.scopeRows(), rule);
          if (fixes.length > 0)
            items.push({
              separator: sep(),
              label: t(scope.scopeName === 'file' ? 'fix.ruleFile' : 'fix.ruleList', { rule: name, count: fixes.length }),
              help: t('help.fix.bulk'),
              run: () => setPreview({ title: t('fix.previewTitle', { rule: name }), fixes }),
            });
        }
        if (scope.onFixAll) items.push({ separator: sep(), label: t(scope.scopeName === 'file' ? 'fixAll.inFile' : 'fixAll.inList'), help: t('help.fixAll.open'), run: () => scope.onFixAll!(scope.scopeRows()) });
      }
      // Accept QA findings that are fine as they are, all of them or one rule; or take that back.
      if (qa) {
        const found = rows.flatMap((r) => issuesOf(r).filter(canAcceptIssue));
        const ofRule = (rule?: string) => (rule === undefined ? found : found.filter((i) => i.rule === rule));
        const accept = (rule?: string) => change('qaOk', rows, (r) => acceptIssues(r, issuesOf(r).filter((i) => rule === undefined || i.rule === rule), qa.ctx));
        const rules = [...new Set(found.map((i) => i.rule))];
        if (rules.length > 0) {
          items.push({
            separator: true,
            label: t('qaOk.accept', { count: found.length }),
            help: t('help.qaOk.accept'),
            ...(rules.length === 1
              ? { run: () => accept() }
              : {
                  submenu: [
                    { label: t('qaOk.all', { count: found.length }), run: () => accept() },
                    ...rules.map((rule) => ({ label: t('qaOk.rule', { rule: t(`qa.rule.${rule}`), count: ofRule(rule).length }), run: () => accept(rule) })),
                  ],
                }),
          });
        }
        if (rows.some(hasAcceptedIssues)) {
          items.push({ separator: rules.length === 0, label: t('qaOk.undo'), help: t('help.qaOk.undo'), run: () => change('qaOk', rows, (r) => unacceptIssues(r)) });
        }
      }
      items.push({
        separator: true,
        label: many ? t('rowMenu.reviewedMany', { count }) : t('rowMenu.reviewed'),
        help: t('help.rowMenu.reviewed'),
        ...(many ? {} : { shortcut: 'F9' }),
        disabled: !rows.some((r) => r.target !== ''),
        run: () => scope.review(rows.filter((r) => r.target !== '')),
      });
      const kept = rows.every((r) => rowState(r) === 'kept');
      const translated = rows.some((r) => r.target !== '' && r.target.trim() !== r.source.trim());
      items.push({
        label: many ? t(kept ? 'rowMenu.unkeepMany' : translated ? 'rowMenu.originalMany' : 'rowMenu.keepMany', { count }) : t(kept ? 'rowMenu.unkeep' : translated ? 'rowMenu.original' : 'rowMenu.keep'),
        help: t('help.grid.keep'),
        ...(many || kept ? {} : { shortcut: 'Shift+F9' }),
        run: () => scope.toggleKeep(rows),
      });
      items.push({
        label: many ? t('rowMenu.resetMany', { count }) : t('rowMenu.reset'),
        help: t('help.rowMenu.reset'),
        disabled: !rows.some((r) => r.target !== ''),
        run: () => change('reset', rows, (r) => editTarget(r, '')),
      });
      if (!many) items.push({ separator: true, label: t('term.add'), help: t('help.term.add'), run: () => setTerm(u) });
      if (scope.onOpen) items.push({ separator: many, label: t('fix.openInFile'), help: t('help.fix.openInFile', { file: u.file }), run: () => scope.onOpen!(u.file, u.key) });
    }
    element = <ContextMenu at={menu.at} items={items} label={t('fix.menuLabel')} onClose={() => setMenu(undefined)} />;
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
  return {
    onCellContextMenu,
    openTranslate,
    element: (
      <>
        {element}
        {translate.element}
        {term && <GlossaryDialog unit={term} onClose={() => setTerm(undefined)} />}
      </>
    ),
  };
}

/** Game text with the spaces a fix is about made visible: at the ends and where two or more meet. */
export function SpacesShown({ text }: { text: string }) {
  const t = useI18n((s) => s.t);
  return (
    <>
      {text.split(/(^\s+|\s+$| {2,})/u).map((part, i) =>
        part !== '' && /^\s+$/u.test(part) ? (
          <span key={i} className="rounded-sm bg-rose-100 text-rose-500 no-underline" aria-label={t('fix.spaces', { count: part.length })}>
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
  const undoFix = useStore((s) => s.undo);
  const [hidden, setHidden] = useState<unknown>();
  // It lies over the page, so it goes by itself; Ctrl+Z still takes the step back.
  useEffect(() => {
    if (!lastFix) return;
    const timer = setTimeout(() => setHidden(lastFix), 12_000);
    return () => clearTimeout(timer);
  }, [lastFix]);
  if (!lastFix || hidden === lastFix) return null;
  return (
    <div role="status" className="flex items-center gap-3 rounded-lg bg-emerald-50 px-4 py-2 text-xs text-emerald-900 shadow-lg ring-1 ring-emerald-300">
      <span className="flex-1">{t(`${lastFix.kind}.done`, { count: lastFix.count })}</span>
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
