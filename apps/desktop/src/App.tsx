import { isTauri } from '@tauri-apps/api/core';
import { fileProgress, filesForFirstImport, isUnchangedRename, type Project } from '@tw/core';
import { useEffect, useMemo, useState } from 'react';
import { backend } from './backend.ts';
import { AutopreparePanel } from './components/AutopreparePanel.tsx';
import { ConfirmDialog } from './components/ConfirmDialog.tsx';
import { FileList, Progress, shortName } from './components/FileList.tsx';
import { Grid } from './components/Grid.tsx';
import { DeeplPanel } from './components/DeeplPanel.tsx';
import { HelpButton } from './components/HelpGuide.tsx';
import { NewProject } from './components/NewProject.tsx';
import { QueuePanel } from './components/QueuePanel.tsx';
import { ReplacePanel } from './components/ReplacePanel.tsx';
import { Settings } from './components/Settings.tsx';
import { Rich, Tip, useI18n } from './i18n/index.tsx';
import { recentProject, useStore } from './store.ts';

/** A toolbar button; `help` is its help popup (SPEC §8: every control has one). */
function Button({
  children,
  primary = false,
  help,
  align,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean; help: string; align?: 'start' | 'end' }) {
  return (
    <Tip text={help} align={align}>
      <button
        type="button"
        {...rest}
        className={`rounded-md px-3 py-1.5 text-sm font-medium shadow-sm ring-1 ring-inset disabled:opacity-50 ${
          primary ? 'bg-blue-600 text-white ring-blue-600 hover:bg-blue-700' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'
        }`}
      >
        {children}
      </button>
    </Tip>
  );
}

function Start() {
  const { t, m } = useI18n();
  const { phase, errors, pickAndOpen, open } = useStore();
  const recent = recentProject();
  const [creating, setCreating] = useState(false);
  return (
    <main className="flex h-full justify-center overflow-y-auto bg-slate-50 p-4">
      <div className={`my-auto h-fit w-full ${creating ? 'max-w-2xl' : 'max-w-lg'} rounded-xl bg-white p-6 shadow-sm ring-1 ring-slate-200`}>
        <div className="flex items-start justify-between gap-3">
          <h1 className="text-lg font-semibold text-slate-900">{t('app.name')}</h1>
          <span className="flex items-center gap-2">
            <HelpButton />
            <Settings />
          </span>
        </div>
        <p className="mt-1 text-sm text-slate-600">
          <Rich text={t('start.intro')} />
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          <Button primary disabled={phase === 'loading'} onClick={() => void pickAndOpen()} help={backend.kind === 'dev' ? t('help.start.openDev') : t('help.start.open')}>
            {backend.kind === 'dev' ? t('start.openDev') : t('start.open')}
          </Button>
          {recent && backend.kind === 'tauri' && (
            <Button disabled={phase === 'loading'} onClick={() => void open(recent)} help={t('help.start.reopen', { path: recent })}>
              {t('start.reopen', { name: recent.split(/[\\/]/).pop() ?? recent })}
            </Button>
          )}
          <Button disabled={phase === 'loading'} onClick={() => setCreating((v) => !v)} aria-expanded={creating} help={t('help.start.new')}>
            {t('start.new')}
          </Button>
        </div>
        {creating && <NewProject onCancel={() => setCreating(false)} />}
        {phase === 'loading' && <p className="mt-4 text-sm text-slate-600">{t('start.loading')}</p>}
        {errors.length > 0 && (
          <div role="alert" className="mt-4 rounded-md bg-rose-50 p-3 text-sm text-rose-800 ring-1 ring-rose-200">
            <p className="font-medium">{t('start.failed')}</p>
            <ul className="mt-1 list-disc pl-5">
              {errors.map((e, i) => (
                <li key={i}>{m(e)}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </main>
  );
}

function Report({ project, loadMs }: { project: Project; loadMs: number | undefined }) {
  const { t, m } = useI18n();
  const r = project.report;
  return (
    <div className="border-b border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
      <p>
        {t('report.loaded', { count: r.files, rows: r.units })}
        {loadMs !== undefined && <> {t('report.loadedIn', { ms: loadMs })}</>} {t('report.workFiles', { count: r.workFiles })}
        {r.skippedFiles.length > 0 && <> {t('report.skippedFiles', { count: r.skippedFiles.length })}</>}
      </p>
      <ul className="mt-1 space-y-0.5">
        {r.refs.map((x) => (
          <li key={x.id}>
            <Rich text={t('report.ref', { id: x.id, rows: x.rows, mapped: x.mapped, unmapped: x.unmapped, ambiguous: x.ambiguous })} />
            {x.realigned + x.notPaired > 0 && <Rich text={t('report.shifted', { realigned: x.realigned, notPaired: x.notPaired })} />}
            {x.combinedFiles > 0 && <> {t('report.refCombined')}</>}
          </li>
        ))}
        {r.bases.map((b) => (
          <li key={b.name}>
            <Rich text={t('report.base', { name: b.name, rows: b.rows, matched: b.matched, keys: b.keysWithoutSource })} />
            {b.realigned + b.notPaired > 0 && <Rich text={t('report.shifted', { realigned: b.realigned, notPaired: b.notPaired })} />}
            {b.filesWithoutSource.length > 0 && <> {t('report.baseFiles', { count: b.filesWithoutSource.length })}</>}
          </li>
        ))}
        <li>
          <Rich
            text={t('report.review', {
              count: r.review.needsReview,
              changed: r.review.changedSource,
              renamed: r.review.renamed,
              whitespace: r.review.whitespaceOnly,
            })}
          />
          {r.obsoleteWorkRows > 0 && <> {t('report.obsolete', { count: r.obsoleteWorkRows })}</>}
        </li>
        {r.warnings.map((w, i) => (
          <li key={i} className="text-amber-700">
            {m(w)}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The counts of a first import or update, as §10 asks (shown right after the run). */
function RunReport() {
  const { t, n, m } = useI18n();
  const { lastRun, runError, dismissRun } = useStore();
  if (!lastRun && !runError) return null;
  const dismiss = (
    <Tip text={t('help.run.dismiss')} align="end">
      <button type="button" onClick={dismissRun} className="underline">
        {t('common.dismiss')}
      </button>
    </Tip>
  );
  if (runError) {
    return (
      <div role="alert" className="flex items-start gap-3 border-b border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-800">
        <span className="flex-1">{m(runError)}</span>
        {dismiss}
      </div>
    );
  }
  const r = lastRun!.report;
  const rows: [string, number][] = [
    ['run.unchanged', r.unchanged],
    ['run.changed', r.changed],
    ['run.whitespace', r.whitespaceOnly],
    ['run.renamed', r.renamed],
    ['run.added', r.added],
    ['run.removed', r.removed],
  ];
  return (
    <div role="status" className="border-b border-sky-200 bg-sky-50 px-4 py-2 text-xs text-sky-900">
      <div className="flex items-start gap-3">
        <p className="flex-1 font-medium">
          {lastRun!.kind === 'import'
            ? lastRun!.report.fromVersion
              ? t('run.importTitleVersion', {
                  base: lastRun!.report.base,
                  version: lastRun!.report.fromVersion,
                  count: lastRun!.report.imported,
                  status: t(`status.${lastRun!.report.status}`),
                })
              : t('run.importTitleCurrent', { base: lastRun!.report.base, count: lastRun!.report.imported, status: t(`status.${lastRun!.report.status}`) })
            : t('run.updateTitle', { from: lastRun!.from })}
        </p>
        <span className="text-sky-700">{dismiss}</span>
      </div>
      <ul className="mt-1 flex flex-wrap gap-x-5 gap-y-0.5" aria-label={t('run.countsLabel')}>
        {rows.map(([key, v]) => (
          <li key={key}>
            {t(key)}: <b className="tabular-nums">{n(v)}</b>
          </li>
        ))}
        {lastRun!.kind === 'import' && lastRun!.report.misaligned > 0 && (
          <li>
            {t('run.misaligned')}: {n(lastRun!.report.misaligned)}
          </li>
        )}
        {r.removedEmpty > 0 && (
          <li>
            {t('run.removedEmpty')}: {n(r.removedEmpty)}
          </li>
        )}
        {lastRun!.kind === 'import' && lastRun!.report.baseKeysWithoutSource > 0 && (
          <li>
            {t('run.baseKeysWithout')}: {n(lastRun!.report.baseKeysWithoutSource)}
          </li>
        )}
      </ul>
    </div>
  );
}

function ImportPanel({ project, newFiles, onClose }: { project: Project; newFiles: number; onClose: () => void }) {
  const t = useI18n((st) => st.t);
  const { runImport, running } = useStore();
  const [base, setBase] = useState(project.config.bases[0]?.name ?? '');
  const [reviewed, setReviewed] = useState(false);
  const b = project.config.bases.find((x) => x.name === base);
  return (
    <section aria-label={t('import.title')} className="border-b border-slate-200 bg-white px-4 py-3 text-sm">
      <h2 className="font-medium text-slate-900">{t('import.title')}</h2>
      <p className="mt-1 text-xs text-slate-600">
        {newFiles < project.files.length ? t('import.introNew', { count: newFiles }) : t('import.intro')}{' '}
        {b?.madeFrom ? t('import.madeFrom', { version: b.madeFrom }) : t('import.noMadeFrom')}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-1.5 text-xs">
          {t('import.base')}
          <Tip text={t('help.import.base')}>
            <select value={base} onChange={(e) => setBase(e.target.value)} className="rounded-md border border-slate-300 px-2 py-1 text-sm">
              {project.config.bases.map((x) => (
                <option key={x.name} value={x.name}>
                  {x.name}
                </option>
              ))}
            </select>
          </Tip>
        </label>
        <Tip text={t('help.import.markReviewed')}>
          <label className="flex items-center gap-1.5 text-xs">
            <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} />
            {t('import.markReviewed')}
          </label>
        </Tip>
        <Button primary disabled={!base || running !== undefined} onClick={() => void runImport(base, reviewed).then(onClose)} help={t('help.import.run')}>
          {running === 'import' ? t('import.importing') : t('import.run')}
        </Button>
        <Button onClick={onClose} help={t('help.import.cancel')}>
          {t('common.cancel')}
        </Button>
      </div>
    </section>
  );
}

function Workspace({ project }: { project: Project }) {
  const { t, n, m, time } = useI18n();
  const { root, selected, save, saveError, exporting, exported, exportError, runExport, loadMs, running, runUpdate, acceptMany, close } = useStore();
  const version = useStore((s) => s.version);
  const [showReport, setShowReport] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [view, setView] = useState<'grid' | 'replace' | 'prepare' | 'queue' | 'deepl'>('grid');
  const [queueFilter, setQueueFilter] = useState('queue');
  const [jump, setJump] = useState<{ key: string; nonce: number } | undefined>();
  const qa = useStore((s) => s.qa);
  const openQueue = (f: string) => {
    setQueueFilter(f);
    setView('queue');
  };
  const select = useStore((s) => s.select);
  const [confirmRenames, setConfirmRenames] = useState(false);
  const [filter, setFilter] = useState('all');
  // Files with nothing translated yet: the whole project at the start, later files added since
  // (for example the Lua scripts once the lua adapter reads them, M6).
  const newFiles = useMemo(
    () => filesForFirstImport(project).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project, version],
  );
  // Key-renamed rows whose source text did not change: safe to accept in one go (M2c).
  const unchangedRenames = useMemo(
    () => project.files.flatMap((f) => f.units.filter(isUnchangedRename).map((unit) => ({ file: f.path, unit }))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project, version],
  );
  const file = project.files.find((f) => f.path === selected);
  const totals = project.files.reduce(
    (a, f) => {
      const p = fileProgress(f);
      return { done: a.done + p.translated, total: a.total + p.total };
    },
    { done: 0, total: 0 },
  );
  const { languages } = project.config;

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-slate-200 bg-white px-4 py-2">
        <div className="min-w-0">
          <h1 className="truncate text-sm font-semibold text-slate-900" title={root}>
            {project.config.game}
          </h1>
          <p className="text-xs text-slate-500">
            {t('header.languages', { source: languages.source, target: languages.target })}
            {languages.reference.length > 0 && <> {t('header.refs', { ids: languages.reference.map((r) => r.id).join(', ') })}</>}
          </p>
        </div>
        <div className="w-48">
          <div className="mb-1 flex justify-between text-[11px] text-slate-500">
            <span>{t('header.translated')}</span>
            <span className="tabular-nums">{t('header.progress', { done: totals.done, total: totals.total })}</span>
          </div>
          <Progress done={totals.done} total={totals.total} />
        </div>
        <span
          className={`text-xs ${save === 'error' ? 'text-rose-700' : save === 'saved' ? 'text-slate-500' : 'text-amber-700'}`}
          role="status"
          title={saveError ? m(saveError) : undefined}
        >
          {t(`save.${save}`)}
          {saveError && <>: {m(saveError)}</>}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {unchangedRenames.length > 0 && (
            <Button onClick={() => setConfirmRenames(true)} help={t('help.header.acceptRenames')}>
              {t('header.acceptRenames', { count: n(unchangedRenames.length) })}
            </Button>
          )}
          {qa && (
            <Button
              onClick={() => openQueue(qa.summary.errorRows > 0 ? 'qa-error' : 'qa-warning')}
              help={t('help.header.qa')}
              aria-label={t('header.qaLabel', { errors: qa.summary.errorRows, warnings: qa.summary.warningRows })}
            >
              <span className={qa.summary.errorRows > 0 ? 'text-rose-700' : 'text-slate-700'}>{t('header.qaErrors', { count: qa.summary.errorRows })}</span>
              <span className="text-slate-400"> · </span>
              <span className="text-amber-700">{t('header.qaWarnings', { count: qa.summary.warningRows })}</span>
            </Button>
          )}
          <Button onClick={() => setView((v) => (v === 'queue' ? 'grid' : 'queue'))} aria-pressed={view === 'queue'} help={t('help.header.queue')}>
            {t('header.queue')}
          </Button>
          <Button onClick={() => setView((v) => (v === 'prepare' ? 'grid' : 'prepare'))} aria-pressed={view === 'prepare'} help={t('help.header.autoprepare')}>
            {t('header.autoprepare')}
          </Button>
          <Button onClick={() => setView((v) => (v === 'deepl' ? 'grid' : 'deepl'))} aria-pressed={view === 'deepl'} help={t('help.header.deepl')}>
            {t('header.deepl')}
          </Button>
          <Button onClick={() => setView((v) => (v === 'replace' ? 'grid' : 'replace'))} aria-pressed={view === 'replace'} help={t('help.header.replace')}>
            {t('header.replace')}
          </Button>
          {project.config.bases.length > 0 && newFiles > 0 && (
            <Button onClick={() => setShowImport((v) => !v)} aria-expanded={showImport} disabled={running !== undefined} help={t('help.header.firstImport')}>
              {t('header.firstImport')}
            </Button>
          )}
          <Button onClick={() => void runUpdate()} disabled={running !== undefined} help={t('help.header.update')}>
            {running === 'update' ? t('header.updating') : t('header.update')}
          </Button>
          <Button onClick={() => setShowReport((v) => !v)} aria-expanded={showReport} help={t('help.header.report')} align="end">
            {t('header.report')}
          </Button>
          <Button primary disabled={exporting} onClick={() => void runExport()} help={t('help.header.export', { policy: project.config.emptyPolicy })} align="end">
            {exporting ? t('header.exporting') : t('header.export')}
          </Button>
          <Button onClick={() => void close()} disabled={running !== undefined || exporting} help={t('help.header.close')} align="end">
            {t('header.close')}
          </Button>
          <HelpButton auto />
          <Settings />
        </div>
      </header>
      {confirmRenames && (
        <ConfirmDialog
          title={t('renames.title')}
          confirmLabel={t('renames.confirm', { count: unchangedRenames.length })}
          confirmHelp={t('help.renames.confirm')}
          onCancel={() => setConfirmRenames(false)}
          onConfirm={() => {
            acceptMany(unchangedRenames, 'unchanged-rename');
            setConfirmRenames(false);
          }}
        >
          <p>
            <Rich text={t('renames.body', { count: unchangedRenames.length, files: new Set(unchangedRenames.map((r) => r.file)).size })} />
          </p>
          <p className="mt-2 text-slate-600">{t('renames.note')}</p>
        </ConfirmDialog>
      )}
      {(exported || exportError) && (
        <div
          role="status"
          className={`border-b px-4 py-1.5 text-xs ${exportError ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}
        >
          {exportError ? (
            <>
              {t('export.failed', { error: m(exportError) })}
              {exportError.code === 'export.qaErrors' && (
                <Tip text={t('help.export.showErrors')}>
                  <button type="button" className="ml-2 font-medium underline" onClick={() => openQueue('qa-error')}>
                    {t('export.showErrors')}
                  </button>
                </Tip>
              )}
            </>
          ) : (
            t('export.done', {
                count: exported!.files,
                at: time(exported!.at),
                translated: exported!.translated,
                fallback: exported!.fallback,
                policy: project.config.emptyPolicy,
              })
          )}
        </div>
      )}
      {showImport && newFiles > 0 && <ImportPanel project={project} newFiles={newFiles} onClose={() => setShowImport(false)} />}
      <RunReport />
      {showReport && <Report project={project} loadMs={loadMs} />}
      <div className="flex min-h-0 flex-1">
        <FileList files={project.files} />
        <section className="min-w-0 flex-1" aria-label={file ? t('workspace.file', { name: shortName(file.path).name }) : t('workspace.noFile')}>
          {view === 'prepare' ? (
            <AutopreparePanel
              onClose={() => setView('grid')}
              onOpenFile={(p) => {
                select(p);
                setView('grid');
              }}
            />
          ) : view === 'deepl' ? (
            <DeeplPanel project={project} currentFile={file?.path} onClose={() => setView('grid')} />
          ) : view === 'queue' ? (
            <QueuePanel
              project={project}
              filter={queueFilter}
              onFilter={setQueueFilter}
              onClose={() => setView('grid')}
              onOpen={(path, key) => {
                select(path);
                setJump({ key, nonce: Date.now() });
                setView('grid');
              }}
            />
          ) : view === 'replace' ? (
            <ReplacePanel project={project} currentFile={file?.path} onClose={() => setView('grid')} />
          ) : file ? (
            <Grid key={file.path} file={file} config={project.config} filter={filter} onFilter={setFilter} focus={jump} />
          ) : (
            <p className="p-6 text-sm text-slate-500">{t('workspace.noFiles')}</p>
          )}
        </section>
      </div>
    </div>
  );
}

export function App() {
  const phase = useStore((s) => s.phase);
  const project = useStore((s) => s.project);

  // Save before the window closes. Browsers get a best-effort flush.
  useEffect(() => {
    if (isTauri()) {
      let unlisten: (() => void) | undefined;
      void import('@tauri-apps/api/window').then(async ({ getCurrentWindow }) => {
        unlisten = await getCurrentWindow().onCloseRequested(async () => {
          await useStore.getState().flush();
        });
      });
      return () => unlisten?.();
    }
    const onUnload = () => void useStore.getState().flush();
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, []);

  return phase === 'ready' && project ? <Workspace project={project} /> : <Start />;
}
