import { isTauri } from '@tauri-apps/api/core';
import { fileProgress, type Project } from '@tw/core';
import { useEffect, useState } from 'react';
import { backend } from './backend.ts';
import { FileList, Progress, shortName } from './components/FileList.tsx';
import { Grid } from './components/Grid.tsx';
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
        {r.warnings.map((w) => (
          <li key={w} className="text-amber-700">
            {w}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Workspace({ project }: { project: Project }) {
  const { root, selected, save, saveError, exporting, exported, exportError, runExport, loadMs } = useStore();
  useStore((s) => s.version);
  const [showReport, setShowReport] = useState(false);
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
        <div className="ml-auto flex items-center gap-2">
          <Button onClick={() => setShowReport((v) => !v)} aria-expanded={showReport}>
            Import report
          </Button>
          <Button primary disabled={exporting} onClick={() => void runExport()} title={`Writes export/ with empty_policy: ${project.config.emptyPolicy}`}>
            {exporting ? 'Exporting…' : 'Export'}
          </Button>
        </div>
      </header>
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
      {showReport && <Report project={project} loadMs={loadMs} />}
      <div className="flex min-h-0 flex-1">
        <FileList files={project.files} />
        <section className="min-w-0 flex-1" aria-label={file ? `File ${shortName(file.path).name}` : 'No file'}>
          {file ? (
            <Grid key={file.path} file={file} config={project.config} />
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
