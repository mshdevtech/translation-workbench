import { isTauri } from '@tauri-apps/api/core';
import { fileProgress, isUnchangedRename, type Project } from '@tw/core';
import { useEffect, useMemo, useState } from 'react';
import { backend } from './backend.ts';
import { FileList, Progress, shortName } from './components/FileList.tsx';
import { AutopreparePanel } from './components/AutopreparePanel.tsx';
import { ConfirmDialog } from './components/ConfirmDialog.tsx';
import { Grid } from './components/Grid.tsx';
import { ReplacePanel } from './components/ReplacePanel.tsx';
import { recentProject, type SaveState, useStore } from './store.ts';

function Button({ children, primary = false, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean }) {
  return (
    <button
      type="button"
      {...rest}
      className={`rounded-md px-3 py-1.5 text-sm font-medium shadow-sm ring-1 ring-inset disabled:opacity-50 ${
        primary ? 'bg-blue-600 text-white ring-blue-600 hover:bg-blue-700' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'
      }`}
    >
      {children}
    </button>
  );
}

function Start() {
  const { phase, errors, pickAndOpen, open } = useStore();
  const recent = recentProject();
  return (
    <main className="flex h-full items-center justify-center bg-slate-50 p-4">
      <div className="w-full max-w-lg rounded-xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
        <h1 className="text-lg font-semibold text-slate-900">Translation Workbench</h1>
        <p className="mt-1 text-sm text-slate-600">
          Open a project folder that contains <code className="rounded bg-slate-100 px-1">project.yaml</code>.
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          <Button primary disabled={phase === 'loading'} onClick={() => void pickAndOpen()}>
            {backend.kind === 'dev' ? 'Open the dev project' : 'Open project folder…'}
          </Button>
          {recent && backend.kind === 'tauri' && (
            <Button disabled={phase === 'loading'} onClick={() => void open(recent)} title={recent}>
              Reopen {recent.split(/[\\/]/).pop()}
            </Button>
          )}
        </div>
        {phase === 'loading' && <p className="mt-4 text-sm text-slate-600">Loading…</p>}
        {errors.length > 0 && (
          <div role="alert" className="mt-4 rounded-md bg-rose-50 p-3 text-sm text-rose-800 ring-1 ring-rose-200">
            <p className="font-medium">The project could not be opened</p>
            <ul className="mt-1 list-disc pl-5">
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </main>
  );
}

const SAVE_TEXT: Record<SaveState, string> = { saved: 'All changes saved', pending: 'Unsaved changes', saving: 'Saving…', error: 'Save failed' };

function Report({ project, loadMs }: { project: Project; loadMs: number | undefined }) {
  const r = project.report;
  return (
    <div className="border-b border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
      <p>
        {r.files} files, {r.units.toLocaleString()} rows loaded{loadMs !== undefined && ` in ${loadMs} ms`}. {r.workFiles} work files.
        {r.skippedFiles.length > 0 && ` ${r.skippedFiles.length} source files have no adapter yet and are not exported.`}
      </p>
      <ul className="mt-1 space-y-0.5">
        {r.refs.map((x) => (
          <li key={x.id}>
            Reference <b>{x.id}</b>: {x.rows.toLocaleString()} rows{x.combinedFiles > 0 && ' (combined file)'}, {x.mapped.toLocaleString()} attached,{' '}
            {x.unmapped.toLocaleString()} not in the source, {x.ambiguous} in more than one file.
          </li>
        ))}
        {r.bases.map((b) => (
          <li key={b.name}>
            Base <b>{b.name}</b>: {b.rows.toLocaleString()} rows, {b.matched.toLocaleString()} attached by key, {b.keysWithoutSource.toLocaleString()} keys not in the
            source{b.filesWithoutSource.length > 0 && `, ${b.filesWithoutSource.length} files not in the source`}.
          </li>
        ))}
        <li>
          Review queue: <b>{r.review.needsReview.toLocaleString()}</b> rows need review ({r.review.changedSource.toLocaleString()} with a changed source,{' '}
          {r.review.renamed.toLocaleString()} with a renamed key); {r.review.whitespaceOnly} whitespace-only changes kept their status.
          {r.obsoleteWorkRows > 0 && ` ${r.obsoleteWorkRows} work rows have no source key.`}
        </li>
        {r.warnings.map((w) => (
          <li key={w} className="text-amber-700">
            {w}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The counts of a first import or update, as §10 asks (shown right after the run). */
function RunReport() {
  const { lastRun, runError, dismissRun } = useStore();
  if (!lastRun && !runError) return null;
  if (runError) {
    return (
      <div role="alert" className="flex items-start gap-3 border-b border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-800">
        <span className="flex-1">{runError}</span>
        <button type="button" onClick={dismissRun} className="underline">
          Dismiss
        </button>
      </div>
    );
  }
  const r = lastRun!.report;
  const rows: [string, number][] = [
    ['unchanged', r.unchanged],
    ['changed → needs-review', r.changed],
    ['whitespace-only (status kept)', r.whitespaceOnly],
    ['key renamed → needs-review', r.renamed],
    ['new → untranslated', r.added],
    ['removed → work/_obsolete/', r.removed],
  ];
  return (
    <div role="status" className="border-b border-sky-200 bg-sky-50 px-4 py-2 text-xs text-sky-900">
      <div className="flex items-start gap-3">
        <p className="flex-1 font-medium">
          {lastRun!.kind === 'import'
            ? `First import of base ${lastRun!.report.base} against ${lastRun!.report.fromVersion ? `version ${lastRun!.report.fromVersion}` : 'the current source'}: ${lastRun!.report.imported.toLocaleString()} rows imported as ${lastRun!.report.status}.`
            : `Source updated from ${lastRun!.from}.`}
        </p>
        <button type="button" onClick={dismissRun} className="text-sky-700 underline">
          Dismiss
        </button>
      </div>
      <ul className="mt-1 flex flex-wrap gap-x-5 gap-y-0.5" aria-label="Update counts">
        {rows.map(([label, n]) => (
          <li key={label}>
            {label}: <b className="tabular-nums">{n.toLocaleString()}</b>
          </li>
        ))}
        {r.removedEmpty > 0 && <li>removed untranslated: {r.removedEmpty.toLocaleString()}</li>}
        {lastRun!.kind === 'import' && lastRun!.report.baseKeysWithoutSource > 0 && (
          <li>base keys with no source key → work/_obsolete/: {lastRun!.report.baseKeysWithoutSource.toLocaleString()}</li>
        )}
      </ul>
    </div>
  );
}

function ImportPanel({ project, onClose }: { project: Project; onClose: () => void }) {
  const { runImport, running } = useStore();
  const [base, setBase] = useState(project.config.bases[0]?.name ?? '');
  const [reviewed, setReviewed] = useState(false);
  const b = project.config.bases.find((x) => x.name === base);
  return (
    <div className="border-b border-slate-200 bg-white px-4 py-3 text-sm">
      <p className="font-medium text-slate-900">First import of an existing translation</p>
      <p className="mt-1 text-xs text-slate-600">
        Copies the base into the targets and writes every work file.{' '}
        {b?.madeFrom
          ? `The base is joined to version ${b.madeFrom}, then updated to the current source, so rows whose source changed go to the review queue.`
          : 'The base has no made_from version, so it is joined to the current source and changed rows cannot be detected.'}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-1.5 text-xs">
          Base
          <select value={base} onChange={(e) => setBase(e.target.value)} className="rounded-md border border-slate-300 px-2 py-1 text-sm">
            {project.config.bases.map((x) => (
              <option key={x.name} value={x.name}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-xs">
          <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} />
          Mark imported rows as reviewed
        </label>
        <Button
          primary
          disabled={!base || running !== undefined}
          onClick={() => void runImport(base, reviewed).then(onClose)}
        >
          {running === 'import' ? 'Importing…' : 'Import'}
        </Button>
        <Button onClick={onClose}>Cancel</Button>
      </div>
    </div>
  );
}

function Workspace({ project }: { project: Project }) {
  const { root, selected, save, saveError, exporting, exported, exportError, runExport, loadMs, running, runUpdate, acceptMany, close } = useStore();
  const version = useStore((s) => s.version);
  const [showReport, setShowReport] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [view, setView] = useState<'grid' | 'replace' | 'prepare'>('grid');
  const select = useStore((s) => s.select);
  const [confirmRenames, setConfirmRenames] = useState(false);
  const [filter, setFilter] = useState('all');
  const hasTranslations = project.files.some((f) => f.units.some((u) => u.status !== 'untranslated'));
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
            {languages.source} → {languages.target}
            {languages.reference.length > 0 && ` · refs ${languages.reference.map((r) => r.id).join(', ')}`}
          </p>
        </div>
        <div className="w-48">
          <div className="mb-1 flex justify-between text-[11px] text-slate-500">
            <span>Translated</span>
            <span className="tabular-nums">
              {totals.done.toLocaleString()} / {totals.total.toLocaleString()}
            </span>
          </div>
          <Progress done={totals.done} total={totals.total} />
        </div>
        <span
          className={`text-xs ${save === 'error' ? 'text-rose-700' : save === 'saved' ? 'text-slate-500' : 'text-amber-700'}`}
          role="status"
          title={saveError}
        >
          {SAVE_TEXT[save]}
          {saveError && `: ${saveError}`}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {unchangedRenames.length > 0 && (
            <Button onClick={() => setConfirmRenames(true)} title="Accept key-renamed rows whose source text is the same as under the old key">
              Accept unchanged renames ({unchangedRenames.length.toLocaleString()})
            </Button>
          )}
          <Button
            onClick={() => setView((v) => (v === 'prepare' ? 'grid' : 'prepare'))}
            aria-pressed={view === 'prepare'}
            title="Fill what can be reused from bases and the translation memory (free, offline)"
          >
            Autoprepare…
          </Button>
          <Button onClick={() => setView((v) => (v === 'replace' ? 'grid' : 'replace'))} aria-pressed={view === 'replace'}>
            Find and replace…
          </Button>
          {project.config.bases.length > 0 && !hasTranslations && (
            <Button onClick={() => setShowImport((v) => !v)} aria-expanded={showImport} disabled={running !== undefined}>
              First import…
            </Button>
          )}
          <Button onClick={() => void runUpdate()} disabled={running !== undefined} title="Load a new version of the source files (§10 update flow)">
            {running === 'update' ? 'Updating…' : 'Update source…'}
          </Button>
          <Button onClick={() => setShowReport((v) => !v)} aria-expanded={showReport}>
            Import report
          </Button>
          <Button primary disabled={exporting} onClick={() => void runExport()} title={`Writes export/ with empty_policy: ${project.config.emptyPolicy}`}>
            {exporting ? 'Exporting…' : 'Export'}
          </Button>
          <Button onClick={() => void close()} disabled={running !== undefined || exporting} title="Save, close this project and open another one">
            Close project
          </Button>
        </div>
      </header>
      {confirmRenames && (
        <ConfirmDialog
          title="Accept unchanged renames?"
          confirmLabel={`Accept ${unchangedRenames.length} rows`}
          onCancel={() => setConfirmRenames(false)}
          onConfirm={() => {
            acceptMany(unchangedRenames, 'unchanged-rename');
            setConfirmRenames(false);
          }}
        >
          <p>
            <b>{unchangedRenames.length.toLocaleString()}</b> {unchangedRenames.length === 1 ? 'row' : 'rows'} in{' '}
            {(() => {
              const n = new Set(unchangedRenames.map((r) => r.file)).size;
              return `${n} ${n === 1 ? 'file' : 'files'}`;
            })()}{' '}
            only had their key renamed: the source text is the same as under the old key. They go back to the status their origin implies (<b>inherited</b> for a base translation), with targets unchanged, because nobody has reviewed them; they are not marked reviewed.
          </p>
          <p className="mt-2 text-slate-600">Renamed rows whose source text also changed stay in the review queue.</p>
        </ConfirmDialog>
      )}
      {(exported || exportError) && (
        <div
          role="status"
          className={`border-b px-4 py-1.5 text-xs ${exportError ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}
        >
          {exportError
            ? `Export failed: ${exportError}`
            : `Exported ${exported!.files} files to export/ at ${exported!.at.toLocaleTimeString()}: ${exported!.translated.toLocaleString()} translated rows, ${exported!.fallback.toLocaleString()} filled by ${project.config.emptyPolicy}.`}
        </div>
      )}
      {showImport && !hasTranslations && <ImportPanel project={project} onClose={() => setShowImport(false)} />}
      <RunReport />
      {showReport && <Report project={project} loadMs={loadMs} />}
      <div className="flex min-h-0 flex-1">
        <FileList files={project.files} />
        <section className="min-w-0 flex-1" aria-label={file ? `File ${shortName(file.path).name}` : 'No file'}>
          {view === 'prepare' ? (
            <AutopreparePanel
              onClose={() => setView('grid')}
              onOpenFile={(p) => {
                select(p);
                setView('grid');
              }}
            />
          ) : view === 'replace' ? (
            <ReplacePanel project={project} currentFile={file?.path} onClose={() => setView('grid')} />
          ) : file ? (
            <Grid key={file.path} file={file} config={project.config} filter={filter} onFilter={setFilter} />
          ) : (
            <p className="p-6 text-sm text-slate-500">This project has no source files an adapter can read.</p>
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
