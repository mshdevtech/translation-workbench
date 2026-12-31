import { isTauri } from '@tauri-apps/api/core';
import { isUnchangedRename, messageOf, type Project, type Unit } from '@tw/core';
import { useEffect, useMemo, useState } from 'react';
import { backend } from './backend.ts';
import { AutopreparePanel } from './components/AutopreparePanel.tsx';
import { BackupNotice, BackupsView } from './components/BackupsView.tsx';
import { ConfirmDialog } from './components/ConfirmDialog.tsx';
import { DeeplPanel } from './components/DeeplPanel.tsx';
import { FileList, Progress, shortName } from './components/FileList.tsx';
import { FixAllDialog } from './components/FixAllDialog.tsx';
import { ResetDialog } from './components/ResetDialog.tsx';
import { setWindowTitle } from './backend.ts';
import { APP_VERSION, useUpdates } from './updates.tsx';
import { ResizeHandle } from './components/ResizeHandle.tsx';
import { filterLabel } from './components/filters.ts';
import { Grid } from './components/Grid.tsx';
import { FIND_EVENT, NEXT_FLAGGED_EVENT, ORIGINAL_EVENT, REVIEW_EVENT } from './components/UnitGrid.tsx';
import { SimilarNotice } from './components/SimilarNotice.tsx';
import { PAGE_FIND_EVENT, PageFind } from './components/PageFind.tsx';
import { HelpButton, HelpGuide } from './components/HelpGuide.tsx';
import { type Command, MenuBar, useShortcuts } from './components/MenuBar.tsx';
import { GameModsView } from './components/GameMods.tsx';
import { NewProject } from './components/NewProject.tsx';
import { ConsistencyView } from './components/ConsistencyView.tsx';
import { QaView } from './components/QaView.tsx';
import { QueuePanel } from './components/QueuePanel.tsx';
import { ReplacePanel } from './components/ReplacePanel.tsx';
import { FixNotice } from './components/RowMenu.tsx';
import { Settings } from './components/Settings.tsx';
import { GlossaryView } from './components/GlossaryView.tsx';
import { ExportView, HomeView, SettingsView } from './components/Views.tsx';
import { Rich, Tip, useI18n } from './i18n/index.tsx';
import { filesBaseCanFill, type StepId } from './logic/checklist.ts';
import { FILE_KINDS, fileToTranslate, progressOf } from './logic/files.ts';
import { canBack, canForward } from './logic/history.ts';
import { recentProject, useStore } from './store.ts';
import { usePlace, useUi, type View } from './ui.ts';

/** A toolbar button; `help` is its help popup (SPEC §8: every control has one). */
function Button({
  children,
  primary = false,
  help,
  quiet,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean; help: string; align?: 'start' | 'end'; quiet?: boolean | undefined }) {
  return (
    <Tip text={help} quiet={quiet ?? false}>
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
  const startNew = useUi((s) => s.startNew);
  const [creating, setCreating] = useState(startNew);
  useEffect(() => {
    if (startNew) useUi.getState().setStartNew(false);
  }, [startNew]);
  return (
    <main className="flex h-full justify-center overflow-y-auto bg-slate-50 p-4">
      <div className={`my-auto h-fit w-full ${creating ? 'max-w-4xl' : 'max-w-lg'} rounded-xl bg-white p-6 shadow-sm ring-1 ring-slate-200`}>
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
  // Rows left out because their order shifted: without the older original they cannot be paired.
  const notPaired = [...r.refs, ...r.bases].reduce((sum, x) => sum + x.notPaired, 0);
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
        {r.scripts.hidden > 0 && (
          <li>
            <Rich text={t('report.scripts', { count: r.scripts.hidden, protected: r.scripts.protected })} />
          </li>
        )}
        {r.warnings.map((w, i) => (
          <li key={i} className="text-amber-700">
            {m(w)}
          </li>
        ))}
        {project.config.versions.length === 0 && notPaired > 0 && (
          <li className="text-amber-700">
            <Rich text={t('report.noOlder', { count: notPaired })} />
          </li>
        )}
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
            : `${t(lastRun!.referenceOnly ? 'run.referenceTitle' : 'run.updateTitle', { from: lastRun!.from })} ${t(r.changed + r.added + r.renamed > 0 ? 'run.next.work' : 'run.next.none')}`}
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
        <span className="ml-auto flex gap-2">
          <Button onClick={onClose} help={t('help.import.cancel')}>
            {t('common.cancel')}
          </Button>
          <Button primary disabled={!base || running !== undefined} onClick={() => void runImport(base, reviewed).then(onClose)} help={t('help.import.run')}>
            {running === 'import' ? t('import.importing') : t('import.run')}
          </Button>
        </span>
      </div>
    </section>
  );
}

/** The left navigation (item 5): the main views, the active one marked. */
function NavRail({ active, onGo }: { active: View; onGo: (v: View) => void }) {
  const { t, n } = useI18n();
  const qa = useStore((s) => s.qa);
  const width = useUi((s) => s.widths.nav);
  return (
    <nav aria-label={t('nav.label')} style={{ width }} className="flex shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-slate-200 bg-white p-2 text-[13px]">
      {NAV.map((v, i) => (
        <div key={v}>
          {NAV_GAP_BEFORE.has(v) && i > 0 && <div className="my-1.5 border-t border-slate-100" />}
          <Tip text={t(`help.nav.${v}`)} block whenTruncated>
            <button
              type="button"
              onClick={() => onGo(v)}
              aria-current={active === v ? 'page' : undefined}
              className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left ${
                active === v ? 'bg-blue-50 font-medium text-blue-800' : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span className="truncate">{t(`nav.${v}`)}</span>
              {v === 'qa' && qa && qa.summary.errorRows > 0 && (
                <span className="rounded-full bg-rose-100 px-1.5 text-[11px] text-rose-700" aria-label={t('qa.errorCount', { count: qa.summary.errorRows })}>
                  {n(qa.summary.errorRows)}
                </span>
              )}
            </button>
          </Tip>
        </div>
      ))}
    </nav>
  );
}

/** The views in the order of the work: translate and check, helpers, then the mod and its export. */
const NAV: View[] = ['home', 'translate', 'queue', 'qa', 'consistency', 'glossary', 'prepare', 'deepl', 'replace', 'mods', 'export', 'backups', 'settings'];
const NAV_GAP_BEFORE = new Set<View>(['prepare', 'mods']);
const VIEW_SHORTCUTS: Partial<Record<View, string>> = {
  home: 'Ctrl+1',
  translate: 'Ctrl+2',
  queue: 'Ctrl+3',
  qa: 'Ctrl+4',
  glossary: 'Ctrl+5',
  export: 'Ctrl+6',
  settings: 'Ctrl+,',
};

function Workspace({ project }: { project: Project }) {
  const root = useStore((s) => s.root) ?? '';
  const [ready, setReady] = useState(false);
  // The interface state starts fresh for each project, with its remembered choices.
  useEffect(() => {
    useUi.getState().init(root, project.files);
    const { fileFilter, kind } = useUi.getState();
    if (fileFilter === 'untranslated') {
      const { selected, select } = useStore.getState();
      const open = fileToTranslate(project.files, kind, selected);
      if (open === undefined) useUi.getState().setRowFilter('all');
      else if (open !== selected) select(open);
    }
    setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root]);
  return ready ? <WorkspaceReady project={project} /> : null;
}

function WorkspaceReady({ project }: { project: Project }) {
  const { t, n, m, time } = useI18n();
  const { root, selected, save, saveError, exporting, exported, exportError, runExport, loadMs, running, runUpdate, acceptMany, close, pickAndOpen } = useStore();
  const version = useStore((s) => s.version);
  const qa = useStore((s) => s.qa);
  const select = useStore((s) => s.select);
  const undoStack = useStore((s) => s.undoStack);
  const undo = useStore((s) => s.undo);
  const similar = useStore((s) => s.similar);
  const backupBusy = useStore((s) => s.backupBusy);
  const lastStep = undoStack.at(-1);
  const [resetOpen, setResetOpen] = useState(false);
  const [fixAll, setFixAll] = useState<{ rows: Unit[]; scope: 'project' | 'list' | 'file' } | undefined>();
  const ui = useUi();
  const place = usePlace();
  const view = place.view;
  // The offer for matching rows belongs to the table it came from.
  useEffect(() => useStore.getState().dismissSimilar(), [view]);
  const [confirmRenames, setConfirmRenames] = useState(false);

  const newFiles = useMemo(
    () => filesBaseCanFill(project).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project, version],
  );
  const unchangedRenames = useMemo(
    () => project.files.flatMap((f) => f.units.filter(isUnchangedRename).map((unit) => ({ file: f.path, unit }))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project, version],
  );
  const file = project.files.find((f) => f.path === selected);
  const totals = useMemo(
    () => progressOf({ units: project.files.flatMap((f) => f.units) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project, version],
  );
  const allDone = totals.translated === totals.total;
  const { languages } = project.config;
  const openRow = (path: string, key: string) => {
    const target = project.files.find((f) => f.path === path);
    if (!target) return;
    select(path);
    ui.openRow(target, key);
  };
  const canImport = project.config.bases.length > 0 && newFiles > 0;

  // The checks open where there is something to see: errors, or the advice when there are none.
  const qaStart = !qa || qa.summary.errorRows > 0 ? 'qa-error' : 'qa-warning';
  const goView = (v: View) => ui.go(v, v === 'qa' && view !== 'qa' ? qaStart : undefined);

  // Views with a table of rows: Find and Next flagged row work in the one that is open.
  const rowView = view === 'translate' || view === 'queue' || view === 'qa' || view === 'consistency';
  const fixProject = () => setFixAll({ rows: project.files.flatMap((f) => f.units), scope: 'project' });
  const commands: Command[] = [
    // File
    { id: 'new', menu: 'file', label: t('menu.file.new'), help: t('help.menu.file.new'), run: () => void close().then(() => ui.setStartNew(true)) },
    { id: 'open', menu: 'file', label: t('menu.file.open'), help: t('help.menu.file.open'), shortcut: 'Ctrl+O', run: () => void useStore.getState().flush().then(() => pickAndOpen()) },
    { id: 'close', menu: 'file', label: t('header.close'), help: t('help.header.close'), run: () => void close(), disabled: running !== undefined || exporting },
    { id: 'export', menu: 'file', tip: true, separator: true, label: t('menu.file.export'), help: t('help.header.export', { policy: project.config.emptyPolicy }), shortcut: 'Ctrl+E', disabled: exporting, run: () => (ui.go('export'), void runExport()) },
    { id: 'report', menu: 'file', label: t('header.report'), help: t('help.header.report'), run: () => ui.setReportOpen(!ui.reportOpen), checked: ui.reportOpen },
    {
      id: 'backup',
      menu: 'file',
      tip: true,
      separator: true,
      label: t('backups.make'),
      help: t('help.backups.make'),
      disabled: running !== undefined || backupBusy !== undefined,
      run: () => {
        ui.go('backups');
        // The view shows it in the list, or says why it was not made.
        void useStore.getState().backupNow('manual').catch((e: unknown) => useStore.setState({ backupError: messageOf(e) }));
      },
    },
    // Edit
    {
      id: 'undo',
      menu: 'edit',
      label: lastStep ? t('menu.edit.undoStep', { what: t(`undo.kind.${lastStep.label}`), count: lastStep.rows.length }) : t('menu.edit.undo'),
      help: t('help.menu.edit.undo'),
      shortcut: 'Ctrl+Z',
      inText: false,
      disabled: !lastStep,
      run: () => void undo(),
    },
    {
      id: 'similar', tip: true,
      menu: 'edit',
      label: t('menu.edit.similar'),
      help: t('help.similar.apply'),
      shortcut: 'Ctrl+Shift+Enter',
      inText: false,
      disabled: !similar || !rowView,
      run: () => void useStore.getState().applySimilar(),
    },
    {
      id: 'find',
      menu: 'edit',
      separator: true,
      label: t('menu.edit.find'),
      help: t('help.grid.search'),
      shortcut: 'Ctrl+F',
      run: () => {
        // A page without a table has no search of its own: the word is found on the page itself.
        window.dispatchEvent(new Event(rowView ? FIND_EVENT : PAGE_FIND_EVENT));
      },
    },
    { id: 'findPage', menu: 'edit', tip: true, label: t('menu.edit.findPage'), help: t('help.pageFind.input'), shortcut: 'Ctrl+Shift+F', run: () => window.dispatchEvent(new Event(PAGE_FIND_EVENT)) },
    { id: 'replace', menu: 'edit', label: t('header.replace'), help: t('help.header.replace'), shortcut: 'Ctrl+H', run: () => ui.go('replace') },
    {
      id: 'renames', tip: true,
      menu: 'edit',
      separator: true,
      label: t('header.acceptRenames', { count: n(unchangedRenames.length) }),
      help: t('help.header.acceptRenames'),
      disabled: unchangedRenames.length === 0,
      run: () => setConfirmRenames(true),
    },
    // Translate
    { id: 'firstImport', tip: true, menu: 'translate', label: t('header.firstImport'), help: t('help.header.firstImport'), disabled: !canImport || running !== undefined, run: () => ui.setImportOpen(true) },
    { id: 'update', tip: true, menu: 'translate', label: t('header.update'), help: t('help.header.update'), disabled: running !== undefined, run: () => void runUpdate() },
    { id: 'prepare', tip: true, menu: 'translate', separator: true, label: t('header.autoprepare'), help: t('help.header.autoprepare'), shortcut: 'Ctrl+Shift+A', run: () => ui.go('prepare') },
    { id: 'deepl', menu: 'translate', label: t('header.deepl'), help: t('help.header.deepl'), shortcut: 'Ctrl+Shift+D', run: () => ui.go('deepl') },
    // Check
    ...([
      ['nextFlagged', 'Alt+Down', 1],
      ['prevFlagged', 'Alt+Up', -1],
    ] as const).map(
      ([id, shortcut, step]): Command => ({
        id,
        menu: 'check',
        tip: true,
        label: t(`menu.check.${id}`),
        help: t(`help.menu.check.${id}`),
        shortcut,
        run: () => {
          if (!rowView) ui.go('translate');
          requestAnimationFrame(() => window.dispatchEvent(new CustomEvent(NEXT_FLAGGED_EVENT, { detail: step })));
        },
      }),
    ),
    {
      id: 'reviewNext',
      menu: 'check',
      tip: true,
      label: t('menu.check.reviewNext'),
      help: t('help.menu.check.reviewNext'),
      shortcut: 'F9',
      inText: false,
      disabled: !rowView,
      run: () => window.dispatchEvent(new Event(REVIEW_EVENT)),
    },
    {
      id: 'originalNext',
      menu: 'check',
      tip: true,
      label: t('menu.check.originalNext'),
      help: t('help.inline.original'),
      shortcut: 'Shift+F9',
      inText: false,
      disabled: !rowView,
      run: () => window.dispatchEvent(new Event(ORIGINAL_EVENT)),
    },
    {
      id: 'fixAll',
      menu: 'check',
      tip: true,
      separator: true,
      label: t('menu.check.fixAll'),
      help: t('help.fixAll.open'),
      run: fixProject,
    },
    { id: 'qaErrors', menu: 'check', separator: true, label: t('menu.check.errors', { count: n(qa?.summary.errorRows ?? 0) }), help: t('help.menu.check.errors'), shortcut: 'F8', run: () => ui.go('qa', 'qa-error') },
    { id: 'qaWarnings', menu: 'check', label: t('menu.check.warnings', { count: n(qa?.summary.warningRows ?? 0) }), help: t('help.menu.check.warnings'), run: () => ui.go('qa', 'qa-warning') },
    { id: 'review', menu: 'check', separator: true, label: t('menu.check.review'), help: t('help.menu.check.review'), run: () => ui.go('queue', 'queue') },
    { id: 'glossaryCheck', menu: 'check', label: t('menu.check.glossary'), help: t('help.menu.check.glossary'), run: () => ui.go('queue', 'glossary') },
    // View
    ...NAV.map(
      (v): Command => ({
        id: `view.${v}`,
        menu: 'view',
        separator: NAV_GAP_BEFORE.has(v),
        label: t(`nav.${v}`),
        help: t(`help.nav.${v}`),
        shortcut: VIEW_SHORTCUTS[v],
        checked: view === v,
        run: () => goView(v),
      }),
    ),
    ...(['text', 'lua'] as const).map(
      (k, i): Command => ({
        id: `kind.${k}`,
        menu: 'view',
        separator: i === 0,
        label: t(`files.kind.${k}`),
        help: t(`help.files.kind.${k}`),
        checked: ui.kind === k,
        run: () => {
          ui.setKind(k);
          ui.go('translate');
        },
      }),
    ),
    { id: 'back', menu: 'view', separator: true, label: t('menu.view.back'), help: t('help.menu.view.back'), shortcut: 'Alt+Left', disabled: !canBack(ui.history), run: ui.back },
    { id: 'forward', menu: 'view', label: t('menu.view.forward'), help: t('help.menu.view.forward'), shortcut: 'Alt+Right', disabled: !canForward(ui.history), run: ui.forward },
    // Help
    { id: 'reset', menu: 'tools', tip: true, label: t('menu.tools.reset'), help: t('help.menu.tools.reset'), run: () => setResetOpen(true) },
    { id: 'guide', menu: 'help', label: t('menu.help.guide'), help: t('help.guide.open'), shortcut: 'F1', run: () => ui.setGuideOpen(true) },
    { id: 'checklist', menu: 'help', label: t('menu.help.checklist'), help: t('help.menu.help.checklist'), run: () => ui.go('home') },
    { id: 'update', menu: 'help', separator: true, label: t('menu.help.update'), help: t('help.menu.help.update'), run: () => useUpdates.getState().checkNow() },
    { id: 'version', menu: 'help', label: t('menu.help.version', { version: APP_VERSION }), help: t('help.menu.help.version'), disabled: true, run: () => undefined },
  ];
  useShortcuts(commands);

  const onStep = (id: StepId) => {
    if (id === 'sources') ui.setReportOpen(true);
    else if (id === 'base') ui.setImportOpen(true);
    else if (id === 'prepare') ui.go('prepare');
    else if (id === 'review') ui.go('queue', 'queue');
    else if (id === 'translate') {
      const kind = [ui.kind, ...FILE_KINDS].find((k) => fileToTranslate(project.files, k, selected) !== undefined);
      if (kind === undefined) ui.setFileFilter('needs-work');
      else {
        // First the file: the list opens a file of its own when the kind changes.
        select(fileToTranslate(project.files, kind, selected)!);
        if (kind !== ui.kind) ui.setKind(kind);
        ui.setFileFilter('untranslated');
      }
      ui.go('translate');
    } else if (id === 'qa') ui.go('qa', qaStart);
    else ui.go('export');
  };

  const crumbs = [t(`nav.${view}`)];
  if (view === 'translate' && ui.kind === 'lua') crumbs.push(t('files.kind.lua'));
  // The window title names the project and the view (M8 item 15).
  useEffect(() => {
    setWindowTitle(t('window.title', { project: project.config.game, view: crumbs[0] ?? '' }));
  });
  if (view === 'translate' && file) crumbs.push(shortName(file.path).name);
  if ((view === 'queue' || view === 'qa') && place.filter) {
    crumbs.push(place.filter.startsWith('rule:') ? t(`qa.rule.${place.filter.slice(5)}`) : filterLabel(t, place.filter));
  }

  return (
    <div className="flex h-full flex-col">
      <header className="border-b border-slate-200 bg-white">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-2 pt-1">
          <MenuBar commands={commands} />
          <div className="min-w-0 border-l border-slate-200 pl-3">
            <h1 className="truncate text-sm font-semibold text-slate-900">
              {project.config.game}
            </h1>
            <p className="text-[11px] text-slate-500">
              {t('header.languages', { source: languages.source, target: languages.target })}
              {languages.reference.length > 0 && <> {t('header.refs', { ids: languages.reference.map((r) => r.id).join(', ') })}</>}
            </p>
          </div>
          <div className="w-44">
            <div className="mb-1 flex justify-between text-[11px] text-slate-500">
              <span className={allDone ? 'font-medium text-emerald-700' : ''}>{t(allDone ? 'header.allTranslated' : 'header.translated')}</span>
              <span className="tabular-nums">{t('header.progress', { done: totals.translated, total: totals.total })}</span>
            </div>
            <Progress done={totals.translated} total={totals.total} />
          </div>
          {totals.kept > 0 && (
            <Tip text={t('help.header.kept', { skipped: totals.skipped })}>
              <button type="button" onClick={() => ui.go('queue', 'keep')} className="rounded-full bg-white px-2 py-0.5 text-[11px] tabular-nums text-slate-600 ring-1 ring-inset ring-slate-300 hover:bg-slate-50">
                {t('header.kept', { count: totals.kept })}
              </button>
            </Tip>
          )}
          <span
            className={`text-xs ${save === 'error' ? 'text-rose-700' : save === 'saved' ? 'text-slate-500' : 'text-amber-700'}`}
            role="status"
            title={saveError ? m(saveError) : undefined}
          >
            {t(`save.${save}`)}
            {saveError && <>: {m(saveError)}</>}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 px-3 py-1.5">
          <Tip text={t('help.menu.view.back')}>
            <button type="button" onClick={ui.back} disabled={!canBack(ui.history)} aria-label={t('menu.view.back')} className="rounded px-1.5 py-0.5 text-slate-600 hover:bg-slate-100 disabled:opacity-30">
              ←
            </button>
          </Tip>
          <Tip text={t('help.menu.view.forward')}>
            <button type="button" onClick={ui.forward} disabled={!canForward(ui.history)} aria-label={t('menu.view.forward')} className="rounded px-1.5 py-0.5 text-slate-600 hover:bg-slate-100 disabled:opacity-30">
              →
            </button>
          </Tip>
          <nav aria-label={t('nav.breadcrumb')} className="min-w-0 truncate text-sm text-slate-500">
            <span>{project.config.game}</span>
            {crumbs.map((c, i) => (
              <span key={i}>
                <span className="px-1.5 text-slate-300">›</span>
                <span className={i === crumbs.length - 1 ? 'font-medium text-slate-900' : ''} aria-current={i === crumbs.length - 1 ? 'page' : undefined}>
                  {c}
                </span>
              </span>
            ))}
          </nav>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <PageFind />
            {qa && (
              <Button
                quiet
                onClick={() => ui.go('qa', qa.summary.errorRows > 0 ? 'qa-error' : 'qa-warning')}
                help={t('help.header.qa')}
                aria-label={t('header.qaLabel', { errors: qa.summary.errorRows, warnings: qa.summary.warningRows })}
              >
                <span className={qa.summary.errorRows > 0 ? 'text-rose-700' : 'text-slate-700'}>{t('header.qaErrors', { count: qa.summary.errorRows })}</span>
                <span className="text-slate-400"> · </span>
                <span className="text-amber-700">{t('header.qaWarnings', { count: qa.summary.warningRows })}</span>
              </Button>
            )}
            <Button quiet onClick={() => ui.go('replace')} aria-pressed={view === 'replace'} help={t('help.header.replace')}>
              {t('header.replace')}
            </Button>
            <Button quiet onClick={() => ui.go('deepl')} aria-pressed={view === 'deepl'} help={t('help.header.deepl')}>
              {t('header.deepl')}
            </Button>
            <Button primary disabled={exporting} onClick={() => void runExport()} help={t('help.header.export', { policy: project.config.emptyPolicy })} align="end">
              {exporting ? t('header.exporting') : t('header.export')}
            </Button>
          </div>
        </div>
      </header>
      {ui.guideOpen && <HelpGuide onClose={() => ui.setGuideOpen(false)} />}
      {resetOpen && <ResetDialog name={project.config.game} onClose={() => setResetOpen(false)} />}
      {fixAll && <FixAllDialog rows={fixAll.rows} scope={fixAll.scope} onClose={() => setFixAll(undefined)} />}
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
      {(exported || exportError) && view !== 'export' && (
        <div
          role="status"
          className={`border-b px-4 py-1.5 text-xs ${exportError ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}
        >
          {exportError ? (
            <>
              {t('export.failed', { error: m(exportError) })}
              {exportError.code === 'export.qaErrors' && (
                <Tip text={t('help.export.showErrors')}>
                  <button type="button" className="ml-2 font-medium underline" onClick={() => ui.go('qa', 'qa-error')}>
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
      {ui.importOpen && newFiles > 0 && <ImportPanel project={project} newFiles={newFiles} onClose={() => ui.setImportOpen(false)} />}
      <RunReport />
      <BackupNotice />
      {/* Over the page, not in it: a table that moves after every edit makes the next click miss. */}
      <div className="pointer-events-none fixed inset-x-0 bottom-3 z-40 flex flex-col items-center gap-2 px-4 *:pointer-events-auto">
        {rowView && <SimilarNotice />}
        <FixNotice />
      </div>
      {ui.reportOpen && <Report project={project} loadMs={loadMs} />}
      <div className="flex min-h-0 flex-1">
        <NavRail
          active={view}
          onGo={goView}
        />
        <ResizeHandle panel="nav" label={t('panel.resizeNav')} />
        <main className="flex min-h-0 min-w-0 flex-1" aria-label={t(`nav.${view}`)}>
          {view === 'translate' ? (
            <>
              <FileList files={project.files} />
              <ResizeHandle panel="files" label={t('panel.resizeFiles')} />
              <section className="min-w-0 flex-1" aria-label={file ? t('workspace.file', { name: shortName(file.path).name }) : t('workspace.noFile')}>
                {file ? (
                  <Grid key={file.path} file={file} config={project.config} filter={ui.rowFilter} onFilter={ui.setRowFilter} focus={ui.jump} onFixAll={(rows) => setFixAll({ rows, scope: 'file' })} />
                ) : (
                  <p className="p-6 text-sm text-slate-500">{t('workspace.noFiles')}</p>
                )}
              </section>
            </>
          ) : (
            <section className="min-w-0 flex-1">
              {view === 'home' ? (
                <HomeView project={project} onStep={onStep} onMods={() => ui.go('mods')} onFixAll={fixProject} onConsistency={(f) => ui.go('consistency', f)} />
              ) : view === 'mods' ? (
                <GameModsView project={project} onExport={() => ui.go('export')} onTranslate={() => onStep('translate')} />
              ) : view === 'prepare' ? (
                <AutopreparePanel
                  onClose={ui.back}
                  onStep={onStep}
                  onDeepl={() => ui.go('deepl')}
                  onOpenFile={(p) => {
                    select(p);
                    ui.go('translate');
                  }}
                />
              ) : view === 'deepl' ? (
                <DeeplPanel project={project} currentFile={file?.path} onClose={ui.back} />
              ) : view === 'queue' ? (
                <QueuePanel project={project} filter={place.filter ?? 'all'} onFilter={ui.setFilter} onClose={ui.back} onOpen={openRow} onFixAll={(rows) => setFixAll({ rows, scope: 'list' })} />
              ) : view === 'qa' ? (
                <QaView project={project} filter={place.filter ?? qaStart} onFilter={ui.setFilter} onOpen={openRow} onFixAll={(rows) => setFixAll({ rows, scope: 'list' })} />
              ) : view === 'consistency' ? (
                <ConsistencyView project={project} filter={place.filter} onFilter={ui.setFilter} onOpen={openRow} onFixAll={(rows) => setFixAll({ rows, scope: 'list' })} />
              ) : view === 'replace' ? (
                <ReplacePanel project={project} currentFile={file?.path} onClose={ui.back} />
              ) : view === 'backups' ? (
                <BackupsView />
              ) : view === 'glossary' ? (
                <GlossaryView project={project} />
              ) : view === 'export' ? (
                <ExportView project={project} onShowErrors={() => ui.go('qa', 'qa-error')} onShowQa={(f) => ui.go('qa', f)} onMods={() => ui.go('mods')} />
              ) : (
                <SettingsView />
              )}
            </section>
          )}
        </main>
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
