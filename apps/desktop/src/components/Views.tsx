// Project views of §8 "Navigation and layout" (M7 items 4 and 5): Home with the checklist,
// Export and Settings (the Glossary is in GlossaryView.tsx). Each is a page in the main area, reached from the left
// navigation, the menu bar and Back/Forward.
import { longCopies, planFixes, type Project, qaKey } from '@tw/core';
import { useMemo, useState } from 'react';
import { PanelHelp, Rich, Tip, useI18n } from '../i18n/index.tsx';
import { checklist, projectFacts, type Step, type StepId } from '../logic/checklist.ts';
import { projectCoverage } from '../logic/coverage.ts';
import { isBool, loadPref, savePref } from '../logic/prefs.ts';
import { MARKABLE, withMarks } from '../logic/projectState.ts';
import { progressOf } from '../logic/files.ts';
import { useStore } from '../store.ts';
import { ModPack, WarningsNote } from './ModPack.tsx';
import { ModUpdates } from './ModUpdates.tsx';
import { SettingsBody } from './Settings.tsx';

const STATE_STYLE: Record<Step['state'], string> = {
  done: 'bg-emerald-100 text-emerald-800',
  todo: 'bg-slate-100 text-slate-600',
  attention: 'bg-amber-100 text-amber-800',
  skip: 'bg-slate-50 text-slate-400',
};

const STATE_MARK: Record<Step['state'], string> = { done: '✓', todo: '○', attention: '!', skip: '–' };

/** Home (item 4): the project's checklist, each step with its state and a button to do it. */
export function HomeView({
  project,
  onStep,
  onMods,
  onFixAll,
  onConsistency,
}: {
  project: Project;
  onStep: (id: StepId) => void;
  onMods: () => void;
  onFixAll: () => void;
  onConsistency: (filter?: string) => void;
}) {
  const { t, n } = useI18n();
  const root = useStore((s) => s.root) ?? '';
  const qa = useStore((s) => s.qa);
  const version = useStore((s) => s.version);
  const editedAt = useStore((s) => s.editedAt);
  const exported = useStore((s) => s.exported);
  const state = useStore((s) => s.projectState);
  const markStep = useStore((s) => s.markStep);
  const coverage = useMemo(() => projectCoverage(project), [project]);
  const [open, setOpen] = useState(() => loadPref(root, 'home.checklistOpen', true, isBool));
  const steps = useMemo(() => {
    const exportedAt = exported?.at.getTime() ?? state.exportedAt ?? 0;
    return withMarks(
      checklist(
        projectFacts(project, {
          qaReady: qa !== undefined,
          qaErrors: qa?.summary.errorRows ?? 0,
          preparedBefore: (state.preparedAt ?? 0) > 0,
          exported: exportedAt > 0,
          changedSinceExport: exportedAt > 0 && (editedAt ?? 0) > exportedAt,
        }),
      ),
      state.marks,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, qa, version, editedAt, exported, state]);
  const fixable = useMemo(
    () => (qa ? planFixes(project.files.flatMap((f) => f.units.flatMap((unit) => ({ file: f.path, unit, issues: qa.issues.get(qaKey(f.path, unit.key)) ?? [] })).filter((r) => r.issues.length > 0)), qa.ctx).length : 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project, qa, version],
  );
  const kept = useMemo(
    () => project.files.reduce((sum, f) => sum + progressOf(f).kept, 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project, version],
  );
  const copies = useMemo(
    () => longCopies(project).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project, version],
  );
  const next = steps.find((s) => s.state === 'attention' || s.state === 'todo');

  return (
    <div className="h-full overflow-y-auto bg-slate-50 p-6">
      <div className="mx-auto mb-4 max-w-3xl empty:hidden">
        {project.config.packs ? (
          <ModUpdates packs={project.config.packs} quiet />
        ) : (
          <div className="flex items-center gap-3 rounded-xl bg-white p-4 text-sm shadow-sm ring-1 ring-slate-200">
            <p className="min-w-0 flex-1 text-slate-700">{t('gameMods.home')}</p>
            <Tip text={t('help.nav.mods')} align="end">
              <button type="button" onClick={onMods} className="shrink-0 rounded-md bg-white px-3 py-1 font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50">
                {t('gameMods.choose')}
              </button>
            </Tip>
          </div>
        )}
      </div>
      <section className="mx-auto max-w-3xl rounded-xl bg-white p-5 shadow-sm ring-1 ring-slate-200" aria-label={t('home.checklist')}>
        <div className="flex items-center gap-2">
          <h2 className="text-base font-semibold text-slate-900">{t('home.checklist')}</h2>
          <PanelHelp text={t('help.home.checklist')} label={t('common.whatIsThis')} />
          <Tip text={t('help.home.collapse')} align="end">
            <button
              type="button"
              aria-expanded={open}
              onClick={() => {
                setOpen(!open);
                savePref(root, 'home.checklistOpen', !open);
              }}
              className="ml-auto text-xs text-slate-600 underline"
            >
              {open ? t('home.collapse') : t('home.expand')}
            </button>
          </Tip>
        </div>
        {next && (
          <p className="mt-1 text-sm text-slate-600">
            <Rich text={t('home.next', { step: t(`step.${next.id}.title`) })} />
          </p>
        )}
        {open && (
          <ol className="mt-4 space-y-2">
            {steps.map((s, i) => (
              <li key={s.id} className="flex items-start gap-3 rounded-lg p-2 ring-1 ring-slate-100">
                <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${STATE_STYLE[s.state]}`} aria-hidden>
                  {STATE_MARK[s.state]}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-slate-900">
                    {i + 1}. {t(`step.${s.id}.title`)}{' '}
                    <span className={`ml-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${STATE_STYLE[s.state]}`}>{t(`step.state.${s.state}`)}</span>
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {s.marked ? t(`step.marked.${s.marked}`) : t(`step.${s.id}.${s.state}`, { count: s.count })}
                    {s.id === 'translate' && kept > 0 && <> {t('step.translate.kept', { count: kept })}</>}
                  </p>
                  {s.id === 'translate' && copies > 0 && (
                    <Tip text={t('help.consistency.copy')}>
                      <button type="button" onClick={() => onConsistency('copy')} className="mt-1.5 rounded-md bg-white px-2 py-1 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50">
                        {t('home.copies', { count: n(copies) })}
                      </button>
                    </Tip>
                  )}
                  {s.id === 'qa' && (
                    <Tip text={t('help.nav.consistency')}>
                      <button type="button" onClick={() => onConsistency()} className="mr-2 mt-1.5 rounded-md bg-white px-2 py-1 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50">
                        {t('home.consistency')}
                      </button>
                    </Tip>
                  )}
                  {s.id === 'qa' && fixable > 0 && (
                    <Tip text={t('help.fixAll.open')}>
                      <button type="button" onClick={onFixAll} className="mt-1.5 rounded-md bg-white px-2 py-1 text-xs font-medium text-emerald-800 ring-1 ring-inset ring-emerald-300 hover:bg-emerald-50">
                        {t('home.fixSafe', { count: n(fixable) })}
                      </button>
                    </Tip>
                  )}
                  {MARKABLE.has(s.id) && (
                    <p className="mt-1 flex gap-3 text-[11px]">
                      {s.marked ? (
                        <Tip text={t('help.step.clearMark')}>
                          <button type="button" className="text-slate-600 underline" onClick={() => void markStep(s.id, undefined)}>
                            {t('step.clearMark')}
                          </button>
                        </Tip>
                      ) : (
                        s.state !== 'done' && (
                          <>
                            <Tip text={t('help.step.markDone')}>
                              <button type="button" className="text-slate-600 underline" onClick={() => void markStep(s.id, 'done')}>
                                {t('step.markDone')}
                              </button>
                            </Tip>
                            {s.state !== 'skip' && (
                              <Tip text={t('help.step.markSkip')}>
                                <button type="button" className="text-slate-600 underline" onClick={() => void markStep(s.id, 'skip')}>
                                  {t('step.markSkip')}
                                </button>
                              </Tip>
                            )}
                          </>
                        )
                      )}
                    </p>
                  )}
                </div>
                {s.state !== 'skip' && (
                  <Tip text={t(`help.step.${s.id}`)} align="end">
                    <button
                      type="button"
                      onClick={() => onStep(s.id)}
                      className={`shrink-0 rounded-md px-3 py-1 text-xs font-medium shadow-sm ring-1 ring-inset ${
                        s === next ? 'bg-blue-600 text-white ring-blue-600 hover:bg-blue-700' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {t(`step.${s.id}.button`)}
                    </button>
                  </Tip>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>
      {coverage.length > 0 && <CoverageSummary coverage={coverage} />}
    </div>
  );
}

/** Per reference, how many rows of the project it has text for (M8 item 8). */
function CoverageSummary({ coverage }: { coverage: { id: string; rows: number; total: number }[] }) {
  const { t, n } = useI18n();
  return (
    <section className="mx-auto mt-4 max-w-3xl rounded-xl bg-white p-5 shadow-sm ring-1 ring-slate-200" aria-label={t('coverage.title')}>
      <div className="flex items-center gap-2">
        <h2 className="text-base font-semibold text-slate-900">{t('coverage.title')}</h2>
        <PanelHelp text={t('help.coverage.panel')} label={t('common.whatIsThis')} />
      </div>
      <ul className="mt-2 space-y-1 text-sm">
        {coverage.map((c) => (
          <li key={c.id} className="flex items-baseline gap-2">
            <span className="font-medium text-slate-800">{c.id}</span>
            <span className={c.rows === 0 ? 'text-amber-700' : 'text-slate-600'}>
              {t('coverage.rows', { rows: n(c.rows), total: n(c.total), pct: n(c.total ? Math.round((c.rows * 100) / c.total) : 0) })}
            </span>
            {c.rows === 0 && <span className="text-xs text-amber-700">{t('coverage.noneProject')}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Export: what will be written, what blocks it, and the last result. */
export function ExportView({ project, onShowErrors, onShowQa, onMods }: { project: Project; onShowErrors: () => void; onShowQa: (filter: string) => void; onMods: () => void }) {
  const { t, n, m, time } = useI18n();
  const { exporting, exported, exportError, runExport } = useStore();
  const qa = useStore((s) => s.qa);
  const errors = qa?.summary.errorRows ?? 0;
  return (
    <div className="h-full overflow-y-auto bg-slate-50 p-6">
      <section className="mx-auto max-w-2xl space-y-3 rounded-xl bg-white p-5 text-sm shadow-sm ring-1 ring-slate-200" aria-label={t('exportView.title')}>
        <div className="flex items-center gap-2">
          <h2 className="text-base font-semibold text-slate-900">{t('exportView.title')}</h2>
          <PanelHelp text={t('help.exportView.panel')} label={t('common.whatIsThis')} />
        </div>
        <p className="text-slate-700">
          <Rich text={t('exportView.intro', { count: project.files.length, policy: t(`newProject.policy.${project.config.emptyPolicy}`) })} />
        </p>
        {errors > 0 && (
          <p className="rounded-md bg-rose-50 p-2 text-rose-800 ring-1 ring-rose-200">
            {t('exportView.blocked', { count: errors })}{' '}
            <Tip text={t('help.export.showErrors')}>
              <button type="button" className="font-medium underline" onClick={onShowErrors}>
                {t('export.showErrors')}
              </button>
            </Tip>
          </p>
        )}
        {!project.config.packs && <WarningsNote onShow={onShowQa} />}
        <Tip text={t('help.header.export', { policy: project.config.emptyPolicy })}>
          <button
            type="button"
            disabled={exporting}
            onClick={() => void runExport()}
            className="rounded-md bg-blue-600 px-4 py-1.5 font-medium text-white shadow-sm hover:bg-blue-700 disabled:opacity-50"
          >
            {exporting ? t('header.exporting') : t('header.export')}
          </button>
        </Tip>
        {exported && !exportError && (
          <p role="status" className="text-emerald-800">
            {t('export.done', { count: exported.files, at: time(exported.at), translated: exported.translated, fallback: exported.fallback, policy: project.config.emptyPolicy })}
          </p>
        )}
        {exportError && (
          <p role="alert" className="text-rose-800">
            {t('export.failed', { error: m(exportError) })}
          </p>
        )}
      </section>
      <div className="h-4" />
      <ModPack project={project} onShowErrors={onShowErrors} onShowQa={onShowQa} onMods={onMods} />
    </div>
  );
}

export function SettingsView() {
  const { t } = useI18n();
  return (
    <div className="h-full overflow-y-auto bg-slate-50 p-6">
      <section className="mx-auto max-w-md rounded-xl bg-white p-5 text-sm shadow-sm ring-1 ring-slate-200" aria-label={t('settings.title')}>
        <h2 className="mb-3 text-base font-semibold text-slate-900">{t('settings.title')}</h2>
        <SettingsBody />
      </section>
    </div>
  );
}
