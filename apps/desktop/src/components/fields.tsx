// Form fields shared by the two "New project" forms.
import { backend } from '../backend.ts';
import { Tip, useI18n } from '../i18n/index.tsx';

export const input = 'w-full rounded-md border border-slate-300 px-2.5 py-1 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100';
export const small = 'rounded-md border border-slate-300 px-2 py-1 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100';

/** A folder path: typed, or chosen with the system dialog in the desktop app. */
export function FolderField({ label, help, value, onChange, optional = false }: { label: string; help: string; value: string; onChange: (v: string) => void; optional?: boolean }) {
  const t = useI18n((s) => s.t);
  return (
    <label className="block text-xs font-medium text-slate-700">
      {label}
      {optional && <span className="ml-1 font-normal text-slate-400">{t('newProject.optional')}</span>}
      <span className="mt-1 flex gap-2">
        <span className="min-w-0 flex-1">
          <Tip text={help} block>
            <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={t('newProject.pathPlaceholder')} className={`${input} font-normal`} />
          </Tip>
        </span>
        {backend.kind === 'tauri' && (
          <Tip text={t('help.newProject.choose')} align="end">
            <button
              type="button"
              onClick={async () => {
                const picked = await backend.pickAnyFolder(label);
                if (picked) onChange(picked);
              }}
              className="shrink-0 rounded-md bg-white px-3 py-1 text-sm font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50"
            >
              {t('newProject.choose')}
            </button>
          </Tip>
        )}
      </span>
    </label>
  );
}

export function LangField({ label, help, value, onChange }: { label: string; help: string; value: string; onChange: (v: string) => void }) {
  const t = useI18n((s) => s.t);
  return (
    <label className="block text-xs font-medium text-slate-700">
      {label}
      <Tip text={help} block>
        <input value={value} onChange={(e) => onChange(e.target.value.trim())} placeholder={t('newProject.langPlaceholder')} className={`mt-1 w-24 ${small} font-normal`} />
      </Tip>
    </label>
  );
}
