// The key of a paid service (DeepL, Gemini) in Settings, and where it is first needed. It is kept in
// the system keychain by the Rust side; the page only sees its last characters.
import { GEMINI_DEFAULT_MODEL, type GeminiModel, messageOf } from '@tw/core';
import { useCallback, useEffect, useState } from 'react';
import { backend, type KeyStatus } from '../backend.ts';
import { geminiModel, setGeminiModel } from '../consult.ts';
import { Tip, useI18n } from '../i18n/index.tsx';
import { openPage } from '../updates.tsx';

/** Google's own page for keys. */
const GEMINI_KEY_PAGE = 'https://aistudio.google.com/apikey';

type Check = { kind: 'ok'; text: string } | { kind: 'fail'; detail: string } | undefined;

export function KeySetting({ service, onSaved }: { service: 'deepl' | 'gemini'; onSaved?: (status: KeyStatus) => void }) {
  const { t, m } = useI18n();
  const keys = service === 'deepl' ? backend.deeplKey : backend.geminiKey;
  const [models, setModels] = useState<GeminiModel[]>([]);
  const [model, setModel] = useState(geminiModel);
  const errorText = useCallback((e: unknown) => m(messageOf(e)), [m]);
  const [status, setStatus] = useState<KeyStatus>();
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [check, setCheck] = useState<Check>();
  const [problem, setProblem] = useState<string>();

  const verify = useCallback(async () => {
    try {
      if (service === 'gemini') {
        setModels(await backend.gemini.models());
        setCheck({ kind: 'ok', text: t('settings.gemini.ok') });
      } else {
        const u = await backend.deepl.usage();
        setCheck({ kind: 'ok', text: t('settings.deepl.ok', { left: Math.max(0, u.limit - u.count).toLocaleString() }) });
      }
    } catch (e) {
      setCheck({ kind: 'fail', detail: errorText(e) });
    }
  }, [errorText, service, t]);

  useEffect(() => {
    keys.status().then(setStatus, () => setStatus({ source: 'none', hint: null }));
  }, [keys]);

  async function save() {
    setBusy(true);
    setProblem(undefined);
    setCheck(undefined);
    try {
      await keys.save(draft);
      setDraft('');
      const now = await keys.status();
      setStatus(now);
      onSaved?.(now);
      await verify();
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setProblem(undefined);
    setCheck(undefined);
    try {
      await keys.clear();
      setStatus(await keys.status());
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const input =
    'w-full rounded-md border border-slate-300 bg-white px-2 py-1 font-mono text-sm font-normal outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100';
  const button =
    'rounded-md bg-white px-2 py-1 text-xs font-medium text-slate-700 shadow-sm ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:opacity-50';
  return (
    <div className="flex flex-col gap-1 text-xs">
      <span className="font-medium text-slate-700">{t(`settings.${service}`)}</span>
      <p className="text-slate-500" role="status">
        {status === undefined
          ? '…'
          : status.source === 'none'
            ? t(`settings.${service}.none`)
            : t(`settings.${service}.source.${status.source}`, { hint: status.hint ?? '' })}
      </p>
      <Tip text={t(`help.settings.${service}.input`)} block>
        <input
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && draft.trim() && !busy && void save()}
          placeholder={t(`settings.${service}.placeholder`)}
          aria-label={t(`settings.${service}.input`)}
          className={input}
        />
      </Tip>
      <div className="flex flex-wrap gap-2">
        <Tip text={t(`help.settings.${service}.save`)}>
          <button type="button" disabled={busy || !draft.trim()} onClick={() => void save()} className={button}>
            {t(`settings.${service}.save`)}
          </button>
        </Tip>
        {status && status.source !== 'none' && (
          <Tip text={t(`help.settings.${service}.check`)}>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setCheck(undefined);
                void verify();
              }}
              className={button}
            >
              {t(`settings.${service}.check`)}
            </button>
          </Tip>
        )}
        {status?.source === 'keychain' && (
          <Tip text={t(`help.settings.${service}.remove`)}>
            <button type="button" disabled={busy} onClick={() => void remove()} className={button}>
              {t(`settings.${service}.remove`)}
            </button>
          </Tip>
        )}
      </div>
      {check?.kind === 'ok' && (
        <p className="text-emerald-700" role="status">
          {check.text}
        </p>
      )}
      {check?.kind === 'fail' && (
        <p className="text-red-700" role="alert">
          {t(`settings.${service}.fail`, { detail: check.detail })}
        </p>
      )}
      {service === 'gemini' && (
        <>
          {status?.source === 'none' && (
            <Tip text={t('help.settings.gemini.get')}>
              <button type="button" onClick={() => void openPage(GEMINI_KEY_PAGE)} className="self-start text-blue-700 underline">
                {t('settings.gemini.get')}
              </button>
            </Tip>
          )}
          <p className="text-slate-500">{t('settings.gemini.note')}</p>
          {status && status.source !== 'none' && (
            <label className="flex flex-col gap-1 text-slate-700">
              {t('settings.gemini.model')}
              <Tip text={t('help.settings.gemini.model')} block>
                <select
                  value={model}
                  onChange={(e) => {
                    setModel(e.target.value);
                    setGeminiModel(e.target.value);
                  }}
                  className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                >
                  <option value={GEMINI_DEFAULT_MODEL}>{t('settings.gemini.newest')}</option>
                  {model !== GEMINI_DEFAULT_MODEL && !models.some((x) => x.id === model) && <option value={model}>{model}</option>}
                  {models
                    .filter((x) => x.id !== GEMINI_DEFAULT_MODEL)
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name === x.id ? x.id : `${x.name} (${x.id})`}
                      </option>
                    ))}
                </select>
              </Tip>
            </label>
          )}
        </>
      )}
      {problem && (
        <p className="text-red-700" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}
