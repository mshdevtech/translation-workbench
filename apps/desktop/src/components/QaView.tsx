// The QA view (§8 "Navigation and layout", M7 item 6): every row with a QA finding, across files,
// with the same columns as the file grid, so the reference and base columns show where a
// translation comes from. Hover the Quality cell for the rule and the fix; right-click for fixes.
import { acceptIssues, canAcceptIssue, hasAcceptedIssues, isLanguageRule, type Project, qaKey, unacceptIssues, type Unit } from '@tw/core';
import type { GridApi } from 'ag-grid-community';
import { useDeferredValue, useMemo, useRef, useState } from 'react';
import { PanelHelp, Tip, useI18n } from '../i18n/index.tsx';
import { groupOf, inFilter, inGroup, QA_GROUPS, type QaGroup, ruleOf, typeCounts } from '../logic/qaTypes.ts';
import { useStore } from '../store.ts';
import { FilterChip } from './FilterChip.tsx';
import { useFindBox, useUnitGrid } from './UnitGrid.tsx';

const GROUP_LABEL: Record<QaGroup, string> = { 'qa-error': 'qaView.errors', 'qa-language': 'qaView.language', 'qa-warning': 'qaView.warnings', 'qa-accepted': 'qaView.accepted' };

/** `filter` is a group (QA_GROUPS) or one type of finding in it, `rule:<id>`. */
export function QaView({
  project,
  filter,
  onFilter,
  onOpen,
  onFixAll,
}: {
  project: Project;
  filter: string;
  onFilter: (f: string) => void;
  onOpen: (file: string, key: string) => void;
  onFixAll: (rows: Unit[]) => void;
}) {
  const { t, n } = useI18n();
  const qa = useStore((s) => s.qa);
  const version = useStore((s) => s.version);
  const changeRows = useStore((s) => s.changeRows);
  const [lastGroup, setLastGroup] = useState<QaGroup>('qa-warning');
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search);
  const apiRef = useRef<GridApi<Unit> | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  useFindBox(searchRef);

  const rows = useMemo(() => {
    if (!qa) return [];
    const out: Unit[] = [];
    // Real mistakes of the language come before advice on typography, which is far more numerous.
    const first: Unit[] = [];
    for (const f of project.files) {
      for (const u of f.units) {
        if (filter === 'qa-accepted') {
          if (hasAcceptedIssues(u)) out.push(u);
          continue;
        }
        const issues = qa.issues.get(qaKey(f.path, u.key));
        if (!issues) continue;
        if (!issues.some((i) => inFilter(filter, i))) continue;
        (filter === 'qa-warning' && issues.some((i) => isLanguageRule(i.rule)) ? first : out).push(u);
      }
    }
    return [...first, ...out];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, qa, filter, version]);

  const acceptedRows = useMemo(
    () => project.files.reduce((s, f) => s + f.units.filter(hasAcceptedIssues).length, 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project, version],
  );

  const shownIssues = (u: Unit) => (qa?.issues.get(qaKey(u.file, u.key)) ?? []).filter((i) => inFilter(filter, i));

  const unitGrid = useUnitGrid({
    view: 'qa',
    rows,
    config: project.config,
    withFile: true,
    hasDrafts: project.files.some((f) => f.units.some((u) => u.mt.deepl)),
    apiRef,
    scopeName: 'list',
    scopeRows: () => {
      const out: Unit[] = [];
      apiRef.current?.forEachNodeAfterFilterAndSort((node) => node.data && out.push(node.data));
      return out;
    },
    onOpen,
    onFixAll,
    quickFilterText: query,
  });

  const types = useMemo(() => typeCounts(qa?.issues.values() ?? []), [qa]);
  const severityOf = (rule: string) => qa?.ctx.rules.find((r) => r.rule.id === rule)?.severity;
  const rule = ruleOf(filter);
  const group = groupOf(filter, lastGroup, severityOf);
  const groupRows: Record<QaGroup, number> = {
    'qa-error': qa?.summary.errorRows ?? 0,
    'qa-language': qa?.summary.languageRows ?? 0,
    'qa-warning': qa?.summary.warningRows ?? 0,
    'qa-accepted': acceptedRows,
  };
  const inThisGroup = types.filter((x) => inGroup(group, x));
  // The chosen type stays in the row after its last finding is fixed (showing 0).
  if (rule !== undefined && !inThisGroup.some((x) => x.rule === rule)) {
    inThisGroup.push({ rule, severity: severityOf(rule) ?? 'warning', language: isLanguageRule(rule), rows: 0 });
  }

  // "Not a mistake" for the ticked rows takes only the findings shown: other types of the row stay.
  const accepted = group === 'qa-accepted';
  const toDecide = accepted ? unitGrid.selected.filter(hasAcceptedIssues) : unitGrid.selected.filter((u) => shownIssues(u).some(canAcceptIssue));
  const decide = () => {
    if (!qa) return;
    changeRows('qaOk', toDecide.map((unit) => ({ file: unit.file, unit, next: accepted ? unacceptIssues(unit) : acceptIssues(unit, shownIssues(unit), qa.ctx) })));
    apiRef.current?.deselectAll();
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-2">
        <h2 className="text-sm font-semibold text-slate-900">{t('qaView.title')}</h2>
        <PanelHelp text={t('help.qaView.panel')} label={t('common.whatIsThis')} />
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
        <div role="tablist" aria-label={t('qaView.filterLabel')} className="flex flex-wrap gap-1.5">
          {QA_GROUPS.map((g) => (
            <FilterChip key={g} label={t(GROUP_LABEL[g])} count={groupRows[g]} help={t(`help.qaView.${g}`)} active={group === g} onClick={() => onFilter(g)} />
          ))}
        </div>
        <span className="text-xs text-slate-500" role="status">
          {t('qaView.summary', { count: rows.length })}
        </span>
      </div>
      {inThisGroup.length > 0 && (
        <div role="tablist" aria-label={t('qaView.types')} className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 bg-slate-50 px-4 py-1.5">
          <FilterChip label={t('qaView.allTypes')} count={groupRows[group]} help={t('help.qaView.allTypes')} active={rule === undefined} onClick={() => onFilter(group)} />
          {inThisGroup.map((x) => (
            <FilterChip
              key={x.rule}
              label={t(`qa.rule.${x.rule}`)}
              count={x.rows}
              help={t(`help.qa.rule.${x.rule}`)}
              active={rule === x.rule}
              onClick={() => {
                setLastGroup(group);
                onFilter(`rule:${x.rule}`);
              }}
            />
          ))}
        </div>
      )}
      <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-1.5 *:shrink-0 [&_button]:whitespace-nowrap">
        <p className="mr-auto flex min-h-8 min-w-0 flex-1 !shrink items-center text-xs text-slate-600">{t(rule === undefined ? `help.qaView.${group}` : `help.qa.rule.${rule}`)}</p>
        <Tip text={t(accepted ? 'help.qaOk.undo' : 'help.qaView.right')} align="end">
          <button
            type="button"
            className="rounded-md bg-white px-2 py-1 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:opacity-40"
            disabled={toDecide.length === 0}
            onClick={decide}
          >
            {t(accepted ? 'consistency.backMany' : 'consistency.rightMany', { count: n(toDecide.length) })}
          </button>
        </Tip>
        {unitGrid.bulkButtons}
        {unitGrid.columnsButton}
      </div>
      {unitGrid.grid}
      {unitGrid.overlays}
    </div>
  );
}
