// The list of installed mods (M9 step 3): choose the game, then say what each mod is for. Titles
// and dates come from Steam's own files, so nobody has to know where the packs are.
import { packFileName, packPlace, type ScannedMod, suggestOriginals } from '@tw/core';
import { useEffect, useState } from 'react';
import { backend } from '../backend.ts';
import { Tip, useI18n } from '../i18n/index.tsx';
import { type Choices, choose, type Role, visibleMods } from '../logic/mods.ts';
import { scanPlace, useMods } from '../mods.ts';

const small = 'rounded-md border border-slate-300 bg-white px-2 py-1 text-sm font-normal outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100';
const plain = 'shrink-0 rounded-md bg-white px-3 py-1 text-sm font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:opacity-50';

const ROLE_ROW: Record<Role, string> = { source: 'bg-blue-50', target: 'bg-emerald-50', reference: 'bg-violet-50' };

export function ModPicker({ choices, onChange, roles }: { choices: Choices; onChange: (next: Choices) => void; roles: readonly Role[] }) {
  const { t, n, m, day } = useI18n();
  const { games, mods, loading, error, loadGames, loadMods } = useMods();
  const [appId, setAppId] = useState('');
  const [search, setSearch] = useState('');
  const [all, setAll] = useState(false);
  const [byHand, setByHand] = useState<ScannedMod[]>([]);

  useEffect(() => void loadGames(), [loadGames]);
  // The game is known when there is only one, or when a chosen pack lies in its data folder.
  const folder = Object.keys(choices).map((p) => /^data:([^/]+)\//.exec(p)?.[1]).find((f) => f !== undefined);
  const game = games?.find((g) => g.appId === appId) ?? games?.find((g) => g.folder === folder) ?? (games?.length === 1 ? games[0] : undefined);
  useEffect(() => {
    if (game) void loadMods(game);
  }, [game, loadMods]);

  const installed = game ? mods[game.appId] : undefined;
  const listed = installed ?? [];
  const places = new Set([...listed, ...byHand].map((x) => x.place));
  // Packs of the project that are not installed any more are shown too, so they can be taken out.
  const lost: ScannedMod[] =
    installed || games?.length === 0
      ? Object.keys(choices).filter((p) => !places.has(p)).map((place) => ({ place, file: packFileName(place), title: packFileName(place), size: 0, updated: 0, waiting: undefined, text: [], textSize: 0, official: false }))
      : [];
  const known = [...byHand.filter((x) => !listed.some((y) => y.place === x.place)), ...lost, ...listed];
  const shown = visibleMods(known, choices, search, all);
  const chosen = (test: (r: Role) => boolean) => known.filter((x) => choices[x.place] && test(choices[x.place]!.role));
  const suggested = suggestOriginals(known, { source: chosen((r) => r === 'source'), other: chosen((r) => r !== 'source') });

  const addFiles = async () => {
    const added = await Promise.all(
      (await backend.pickPacks(t('picker.addFile'), true)).map((path) => {
        const place = packPlace(path);
        const file = packFileName(place);
        return listed.find((x) => x.place === place) ?? scanPlace({ place, file, title: file, size: 0, updated: 0, waiting: undefined });
      }),
    );
    setByHand((old) => [...old.filter((x) => !added.some((a) => a.place === x.place)), ...added]);
    onChange(added.reduce((c, x) => choose(c, x.place, 'source'), choices));
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <label className="block text-xs font-medium text-slate-700">
          {t('picker.game')}
          <Tip text={t('help.picker.game')} block>
            <select value={game?.appId ?? ''} onChange={(e) => setAppId(e.target.value)} disabled={!games || games.length === 0} className={`mt-1 min-w-52 ${small}`}>
              {!game && <option value="">{games?.length === 0 ? t('picker.noGames') : t('picker.chooseGame')}</option>}
              {games?.map((g) => (
                <option key={g.appId} value={g.appId}>
                  {g.name}
                </option>
              ))}
            </select>
          </Tip>
        </label>
        <label className="block min-w-40 flex-1 text-xs font-medium text-slate-700">
          {t('picker.search')}
          <Tip text={t('help.picker.search')} block>
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('picker.searchPlaceholder')} className={`mt-1 w-full ${small}`} />
          </Tip>
        </label>
        <Tip text={t('help.picker.refresh')} align="end">
          <button type="button" className={plain} disabled={!game || loading} onClick={() => game && void loadMods(game, true)}>
            {t('picker.refresh')}
          </button>
        </Tip>
        {backend.kind === 'tauri' && (
          <Tip text={t('help.picker.addFile')} align="end">
            <button type="button" className={plain} onClick={() => void addFiles()}>
              {t('picker.addFile')}
            </button>
          </Tip>
        )}
      </div>

      {suggested.length > 0 && (
        <div role="note" className="flex items-center gap-3 rounded-md bg-blue-50 px-3 py-2 text-xs text-blue-900 ring-1 ring-blue-200">
          <p className="min-w-0 flex-1">{t('picker.suggest', { mods: suggested.map((x) => `“${x.title}”`).join(', ') })}</p>
          <Tip text={t('help.picker.suggest')} align="end">
            <button type="button" className={plain} onClick={() => onChange(suggested.reduce((c, x) => choose(c, x.place, 'source'), choices))}>
              {t('picker.suggestAdd')}
            </button>
          </Tip>
        </div>
      )}

      <div className="h-72 overflow-y-auto rounded-md ring-1 ring-slate-200">
        {loading && <p className="p-3 text-sm text-slate-600">{t('picker.loading')}</p>}
        {error && (
          <p role="alert" className="p-3 text-sm text-rose-800">
            {m(error)}
          </p>
        )}
        {!loading && games?.length === 0 && known.length === 0 && <p className="p-3 text-sm text-slate-600">{t('picker.noGamesHelp')}</p>}
        {!loading && !game && (games?.length ?? 0) > 1 && <p className="p-3 text-sm text-slate-600">{t('picker.chooseGameFirst')}</p>}
        {!loading && installed && shown.length === 0 && <p className="p-3 text-sm text-slate-600">{t('picker.nothing')}</p>}
        <ul aria-label={t('picker.list')} className="divide-y divide-slate-100">
          {shown.map((x) => {
            const c = choices[x.place];
            return (
              <li key={x.place} className={`flex items-center gap-3 px-3 py-1.5 ${c ? ROLE_ROW[c.role] : ''}`}>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-900">{x.title}</p>
                  <p className="truncate text-xs text-slate-500">
                    {x.file}
                    {x.problem ? ` · ${t('picker.unreadable')}` : x.text.length > 0 ? ` · ${t('picker.textFiles', { count: x.text.length })}` : ` · ${t('picker.noText')}`}
                    {x.official && ` · ${t('picker.official')}`}
                  </p>
                </div>
                <div className="shrink-0 text-right text-xs text-slate-600">
                  {x.updated > 0 && <p>{t('picker.updated', { date: day(new Date(x.updated * 1000)) })}</p>}
                  {x.waiting && <p className="font-medium text-amber-800">{t('picker.waiting', { date: day(new Date(x.waiting * 1000)) })}</p>}
                </div>
                {c?.role === 'reference' && (
                  <Tip text={t('help.picker.lang')} align="end">
                    <input
                      value={c.lang}
                      onChange={(e) => onChange({ ...choices, [x.place]: { ...c, lang: e.target.value.trim() } })}
                      aria-label={t('picker.lang')}
                      placeholder={t('picker.langPlaceholder')}
                      className={`w-20 ${small}`}
                    />
                  </Tip>
                )}
                <Tip text={t('help.picker.role')} align="end">
                  <select
                    value={c?.role ?? ''}
                    disabled={!c && x.text.length === 0}
                    onChange={(e) => onChange(choose(choices, x.place, (e.target.value || undefined) as Role | undefined))}
                    aria-label={t('picker.role', { mod: x.title })}
                    className={`w-44 ${small} disabled:opacity-50`}
                  >
                    <option value="">{t('picker.role.none')}</option>
                    {roles.map((r) => (
                      <option key={r} value={r}>
                        {t(`picker.role.${r}`)}
                      </option>
                    ))}
                  </select>
                </Tip>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <Tip text={t('help.picker.all')}>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
            {t('picker.all')}
          </label>
        </Tip>
        {installed && <span>{t('picker.count', { shown: n(shown.length), total: n(known.length) })}</span>}
      </div>
    </div>
  );
}
