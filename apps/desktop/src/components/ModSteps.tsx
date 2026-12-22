// Choosing installed mods in three steps (M9 step 3): the original, the translation to continue and
// the references. Each step asks one question and lists only the mods that can answer it, so a mod
// cannot get a role by accident. Titles and dates come from Steam's own files.
import { groupMods, type InstalledMod, type ModKind, packFileName, packPlace, type Reference, type ScannedMod, sharedFiles, suggestOriginals } from '@tw/core';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { backend } from '../backend.ts';
import { Rich, Tip, useI18n } from '../i18n/index.tsx';
import { type Choices, choose, matches, type Role } from '../logic/mods.ts';
import { scanPlace, useMods } from '../mods.ts';

const small = 'rounded-md border border-slate-300 bg-white px-2 py-1 text-sm font-normal outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100';
const plain = 'shrink-0 rounded-md bg-white px-3 py-1 text-sm font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:opacity-50';

const KIND_BADGE: Record<ModKind, string> = {
  main: 'bg-blue-100 text-blue-800',
  addon: 'bg-slate-100 text-slate-600',
  translation: 'bg-emerald-100 text-emerald-800',
  game: 'bg-slate-100 text-slate-600',
};

const unknownMod = (place: string): InstalledMod => ({ place, file: packFileName(place), title: packFileName(place), size: 0, updated: 0, waiting: undefined });

function Step({ number, title, help, children }: { number: number; title: string; help: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="rounded-lg p-3 ring-1 ring-slate-200">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs text-white" aria-hidden>
          {number}
        </span>
        {title}
      </h3>
      <p className="mb-2 ml-8 mt-0.5 text-xs text-slate-600">
        <Rich text={help} />
      </p>
      <div className="space-y-2">{children}</div>
    </section>
  );
}

/** A list that is folded away until asked for, or while it holds a chosen mod. */
function More({ label, open, children }: { label: string; open: boolean; children: ReactNode }) {
  const [shown, setShown] = useState(false);
  const { t } = useI18n();
  return (
    <div>
      <Tip text={t('help.steps.more')}>
        <button type="button" aria-expanded={shown || open} onClick={() => setShown(!shown)} className="px-2 py-1 text-xs font-medium text-slate-600 hover:text-slate-900">
          <span aria-hidden>{shown || open ? '▾' : '▸'}</span> {label}
        </button>
      </Tip>
      {(shown || open) && children}
    </div>
  );
}

export function ModSteps({ choices, onChange, references }: { choices: Choices; onChange: (next: Choices) => void; references: readonly Reference[] }) {
  const { t, m, day } = useI18n();
  const { games, mods, loading, error, loadGames, loadMods } = useMods();
  const [appId, setAppId] = useState('');
  const [search, setSearch] = useState('');
  const [byHand, setByHand] = useState<ScannedMod[]>([]);

  useEffect(() => void loadGames(), [loadGames]);
  // The game is known when there is only one, or when a chosen pack lies in its data folder.
  const folder = Object.keys(choices).map((p) => /^data:([^/]+)\//.exec(p)?.[1]).find((f) => f !== undefined);
  const game = games?.find((g) => g.appId === appId) ?? games?.find((g) => g.folder === folder) ?? (games?.length === 1 ? games[0] : undefined);
  useEffect(() => {
    if (game) void loadMods(game);
  }, [game, loadMods]);
  const installed = game ? mods[game.appId] : undefined;

  const known = useMemo(() => {
    const listed = [...byHand.filter((x) => !installed?.some((y) => y.place === x.place)), ...(installed ?? [])];
    // Packs of the project that are not installed any more are shown too, so they can be taken out.
    const lost = installed || games?.length === 0 ? Object.keys(choices).filter((p) => !listed.some((x) => x.place === p)) : [];
    return [...lost.map((p): ScannedMod => ({ ...unknownMod(p), text: ['?'], textSize: 0, official: false })), ...listed];
  }, [byHand, installed, games, choices]);
  const groups = useMemo(() => groupMods(known), [known]);
  const kinds = useMemo(() => new Map(groups.flatMap((g) => g.mods.map((x) => [x.mod.place, x.kind] as const))), [groups]);

  const role = (x: ScannedMod): Role | undefined => choices[x.place]?.role;
  const originals = known.filter((x) => role(x) === 'source');
  const target = known.find((x) => role(x) === 'target');
  const suggested = target ? suggestOriginals(known, originals, target) : [];
  const setMany = (list: readonly ScannedMod[], r: Role | undefined) => onChange(list.reduce((c, x) => choose(c, x.place, r), choices));
  const found = (x: ScannedMod) => role(x) !== undefined || matches(x, search);

  const addFiles = async () => {
    const places = (await backend.pickPacks(t('steps.addFile'), true)).map(packPlace);
    const added = await Promise.all(places.filter((p) => !known.some((x) => x.place === p)).map((p) => scanPlace(unknownMod(p))));
    setByHand((old) => [...old, ...added]);
  };

  const row = (x: ScannedMod, r: Role, badge: boolean) => {
    const on = role(x) === r;
    const kind = kinds.get(x.place) ?? 'main';
    const shared = r === 'source' || originals.length === 0 ? undefined : sharedFiles(x, originals);
    return (
      <li key={x.place} className={`flex items-center gap-3 rounded-md px-2 py-1.5 ${on ? 'bg-blue-50 ring-1 ring-blue-200' : 'hover:bg-slate-50'}`}>
        <span className="min-w-0 flex-1">
          <Tip text={t(`help.steps.pick.${r}`)} block>
            <label className="flex min-w-0 cursor-pointer items-center gap-3">
              <input
                type={r === 'target' ? 'radio' : 'checkbox'}
                name={r === 'target' ? 'steps-target' : undefined}
                checked={on}
                onChange={(e) => onChange(choose(choices, x.place, e.target.checked ? r : undefined))}
              />
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-slate-900">
                  {x.title}
                  {badge && <span className={`ml-2 rounded-full px-2 py-0.5 text-[11px] font-medium ${KIND_BADGE[kind]}`}>{t(`steps.kind.${kind}`)}</span>}
                </span>
                <span className="block truncate text-xs text-slate-500">
                  {x.file} · {t('steps.textFiles', { count: x.text.length })}
                  {shared !== undefined && ` · ${t('steps.shared', { count: shared })}`}
                </span>
              </span>
            </label>
          </Tip>
        </span>
        {on && r === 'reference' && (
          <Tip text={t('help.steps.lang')} align="end">
            <input
              value={choices[x.place]!.lang}
              onChange={(e) => onChange({ ...choices, [x.place]: { role: r, lang: e.target.value.trim() } })}
              aria-label={t('steps.lang')}
              placeholder={t('steps.langPlaceholder')}
              className={`w-20 ${small}`}
            />
          </Tip>
        )}
        <span className="shrink-0 text-right text-xs text-slate-600">
          {x.updated > 0 && <span className="block">{t('steps.updated', { date: day(new Date(x.updated * 1000)) })}</span>}
          {x.waiting && <span className="block font-medium text-amber-800">{t('steps.waiting', { date: day(new Date(x.waiting * 1000)) })}</span>}
        </span>
      </li>
    );
  };

  const list = (items: readonly ScannedMod[], r: Role, badge = false) => <ul className="space-y-0.5">{items.map((x) => row(x, r, badge))}</ul>;

  /** Steps 2 and 3: translations first, those with the most files of the original on top. */
  const others = (r: Role) => {
    const free = known.filter((x) => x.text.length > 0 && !x.official && (role(x) === undefined || role(x) === r) && found(x));
    const likely = free.filter((x) => kinds.get(x.place) === 'translation').sort((a, b) => sharedFiles(b, originals) - sharedFiles(a, originals));
    const rest = free.filter((x) => kinds.get(x.place) !== 'translation');
    return (
      <>
        {likely.length > 0 ? list(likely, r) : <p className="px-2 text-xs text-slate-500">{t('steps.noTranslations')}</p>}
        {rest.length > 0 && (
          <More label={t('steps.notTranslations', { count: rest.length })} open={rest.some((x) => role(x) === r)}>
            {list(rest, r)}
          </More>
        )}
      </>
    );
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="block text-xs font-medium text-slate-700">
          {t('steps.game')}
          <Tip text={t('help.steps.game')} block>
            <select value={game?.appId ?? ''} onChange={(e) => setAppId(e.target.value)} disabled={!games || games.length === 0} className={`mt-1 min-w-52 ${small}`}>
              {!game && <option value="">{games?.length === 0 ? t('steps.noGames') : t('steps.chooseGame')}</option>}
              {games?.map((g) => (
                <option key={g.appId} value={g.appId}>
                  {g.name}
                </option>
              ))}
            </select>
          </Tip>
        </label>
        <label className="block min-w-40 flex-1 text-xs font-medium text-slate-700">
          {t('steps.search')}
          <Tip text={t('help.steps.search')} block>
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('steps.searchPlaceholder')} className={`mt-1 w-full ${small}`} />
          </Tip>
        </label>
        <Tip text={t('help.steps.refresh')} align="end">
          <button type="button" className={plain} disabled={!game || loading} onClick={() => game && void loadMods(game, true)}>
            {t('steps.refresh')}
          </button>
        </Tip>
        {backend.kind === 'tauri' && (
          <Tip text={t('help.steps.addFile')} align="end">
            <button type="button" className={plain} onClick={() => void addFiles()}>
              {t('steps.addFile')}
            </button>
          </Tip>
        )}
      </div>
      {loading && <p className="text-sm text-slate-600">{t('steps.loading')}</p>}
      {error && (
        <p role="alert" className="text-sm text-rose-800">
          {m(error)}
        </p>
      )}
      {!loading && games?.length === 0 && known.length === 0 && <p className="text-sm text-slate-600">{t('steps.noGamesHelp')}</p>}

      {known.length > 0 && (
        <>
          <Step number={1} title={t('steps.source')} help={t('steps.source.help')}>
            {groups.map((g) => {
              const free = g.mods.filter((x) => (role(x.mod) === undefined || role(x.mod) === 'source') && found(x.mod));
              const main = free.filter((x) => x.kind === 'main').map((x) => x.mod);
              const addons = free.filter((x) => x.kind === 'addon').map((x) => x.mod);
              // Only shown when chosen: a translation or a pack of the game is rarely the original.
              const odd = free.filter((x) => (x.kind === 'translation' || x.kind === 'game') && role(x.mod) === 'source').map((x) => x.mod);
              const game = free.filter((x) => x.kind === 'game' && role(x.mod) !== 'source').map((x) => x.mod);
              if (free.length === 0) return null;
              if (g.name === '') {
                return (
                  <div key="other">
                    {odd.length > 0 && list(odd, 'source', true)}
                    {main.length + addons.length > 0 && (
                      <More label={t('steps.others', { count: main.length + addons.length })} open={[...main, ...addons].some(role) || search !== ''}>
                        {list([...main, ...addons], 'source')}
                      </More>
                    )}
                    {game.length > 0 && (
                      <More label={t('steps.gamePacks', { count: game.length })} open={false}>
                        <p className="px-2 pb-1 text-xs text-slate-600">{t('steps.gamePacks.help')}</p>
                        {list(game, 'source')}
                      </More>
                    )}
                  </div>
                );
              }
              const allMain = main.every((x) => role(x) === 'source');
              return (
                <div key={g.name} className="rounded-md bg-slate-50/60 p-2 ring-1 ring-slate-200">
                  <div className="flex items-center gap-2 px-2 pb-1">
                    <h4 className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900">{g.name}</h4>
                    {main.length > 0 && (
                      <Tip text={t('help.steps.allMain')} align="end">
                        <button type="button" className={plain} disabled={allMain} onClick={() => setMany(main, 'source')}>
                          {allMain ? t('steps.allMainDone') : t('steps.allMain', { count: main.length })}
                        </button>
                      </Tip>
                    )}
                  </div>
                  {list([...main, ...odd], 'source', true)}
                  {addons.length > 0 && (
                    <More label={t('steps.addons', { count: addons.length })} open={addons.some(role)}>
                      <p className="px-2 pb-1 text-xs text-slate-600">{t('steps.addons.help')}</p>
                      {list(addons, 'source', true)}
                    </More>
                  )}
                </div>
              );
            })}
            {originals.some((x) => kinds.get(x.place) === 'translation') && (
              <p role="alert" className="rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-900 ring-1 ring-amber-200">
                {t('steps.sourceIsTranslation')}
              </p>
            )}
          </Step>

          <Step number={2} title={t('steps.target')} help={t('steps.target.help')}>
            <Tip text={t('help.steps.none')} block>
              <label className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 text-sm text-slate-900 hover:bg-slate-50">
                <input type="radio" name="steps-target" checked={!Object.values(choices).some((c) => c.role === 'target')} onChange={() => target && onChange(choose(choices, target.place, undefined))} />
                {t('steps.none')}
              </label>
            </Tip>
            {others('target')}
            {suggested.length > 0 && (
              <div role="note" className="flex items-center gap-3 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-200">
                <p className="min-w-0 flex-1">{t('steps.suggest', { mods: suggested.map((x) => `“${x.title}”`).join(', ') })}</p>
                <Tip text={t('help.steps.suggest')} align="end">
                  <button type="button" className={plain} onClick={() => setMany(suggested, 'source')}>
                    {t('steps.suggestAdd')}
                  </button>
                </Tip>
              </div>
            )}
          </Step>

          <Step number={3} title={t('steps.reference')} help={t('steps.reference.help')}>
            {references.length > 0 && <p className="px-2 text-xs text-slate-600">{t('steps.haveRefs', { refs: references.map((r) => `${r.id} (${r.lang})`).join(', ') })}</p>}
            {others('reference')}
          </Step>
        </>
      )}
    </div>
  );
}
