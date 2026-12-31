// "Settle with AI" in Consistency (§9, experimental): Gemini says for every difference which text
// should stay; its answers are a list of ticked proposals, and only Apply changes rows, as one step.
import {
  type AiDifference,
  aiDifferences,
  aiKey,
  type AiProposal,
  type Consistency,
  consistencyTask,
  differingRanges,
  estimateAi,
  excerptAround,
  type Project,
  readProposal,
  samePlace,
  settleDifference,
  type TextRange,
} from '@tw/core';
import { memo, useEffect, useMemo, useState } from 'react';
import { useAi } from '../ai.ts';
import { backend, type KeyStatus } from '../backend.ts';
import { consultProject, geminiModel } from '../consult.ts';
import { Rich, Tip, useI18n } from '../i18n/index.tsx';
import { loadPref, savePref } from '../logic/prefs.ts';
import { useStore } from '../store.ts';
import { TextPart } from './cells.tsx';
import { shortName } from './FileList.tsx';
import { FilterChip } from './FilterChip.tsx';
import { KeySetting } from './KeySetting.tsx';

const SAMPLE = 20;
const SHOWN = 30;
const LONG = 260;
const button = 'rounded-md px-3 py-1.5 text-xs font-medium disabled:opacity-40';
const plain = `${button} bg-white text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50`;
const isAmount = (v: unknown): v is number => typeof v === 'number' && v > 0;

/** A variant, the corrected text, or -1: right as it is. */
type Choice = number | string;
type Kind = 'change' | 'keep' | 'look';
const KINDS: Kind[] = ['change', 'keep', 'look'];

interface Item {
  d: AiDifference;
  proposal: AiProposal | undefined;
  kind: Kind;
}

const proposedChoice = (p: AiProposal | undefined): Choice | undefined => (p ? (p.corrected ?? p.use) : undefined);
const kindOf = (p: AiProposal | undefined): Kind => (!p?.sure ? 'look' : p.use < 0 ? 'keep' : 'change');

/** Questions from the whole list, not only its beginning, so a sample shows every kind. */
const spread = <T,>(list: readonly T[], count: number) => (list.length <= count ? [...list] : Array.from({ length: count }, (_, i) => list[Math.floor((i * list.length) / count)]!));

export function AiConsistency({ project, found, query, onOpen }: { project: Project; found: Consistency; query: string; onOpen: (file: string, key: string) => void }) {
  const { t, n, m } = useI18n();
  const ctx = useStore((s) => s.qa?.ctx);
  const changeRows = useStore((s) => s.changeRows);
  const { answers, ledger, running, last, load, start, stop } = useAi();
  const [key, setKey] = useState<KeyStatus | undefined>();
  const [cap, setCap] = useState(() => loadPref('', 'ai.cap', 2, isAmount));
  const [filter, setFilter] = useState<Kind | undefined>();
  const [shown, setShown] = useState(SHOWN);
  const [choices, setChoices] = useState<ReadonlyMap<string, Choice>>(new Map());
  const [ticks, setTicks] = useState<ReadonlyMap<string, boolean>>(new Map());
  const model = geminiModel();
  const task = useMemo(() => consistencyTask(consultProject()), []);

  useEffect(() => {
    void load();
    backend.geminiKey.status().then(setKey, () => setKey({ source: 'none', hint: null }));
  }, [load]);

  const all = useMemo(() => (ctx ? aiDifferences(found, project.config.languages.reference, ctx) : []), [found, project, ctx]);
  const { items, open } = useMemo(() => {
    const done: Item[] = [];
    const rest: AiDifference[] = [];
    for (const d of all) {
      const a = answers.get(aiKey(task, model, d.text));
      if (!a || !ctx) {
        rest.push(d);
        continue;
      }
      const proposal = readProposal(d, a, ctx);
      done.push({ d, proposal, kind: kindOf(proposal) });
    }
    return { items: done.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind)), open: rest };
  }, [all, answers, task, model, ctx]);

  const sample = useMemo(() => spread(open, SAMPLE), [open]);
  const cost = (list: readonly AiDifference[]) => estimateAi(task, model, list.map((d) => d.text), ledger);
  const usd = (x: number) => t('ai.usd', { amount: x > 0 && x < 0.01 ? '0.01' : x.toFixed(2) });
  const whole = useMemo(() => cost(open), [open, ledger]); // eslint-disable-line react-hooks/exhaustive-deps
  const spent = ledger.reduce((x, e) => x + e.usd, 0);
  const ask = (list: readonly AiDifference[]) => void start(task, model, list.map((d) => d.text), cap);

  const choiceOf = (i: Item) => choices.get(i.d.text) ?? proposedChoice(i.proposal);
  const ticked = (i: Item) => choiceOf(i) !== undefined && (ticks.get(i.d.text) ?? i.proposal?.sure ?? false);
  const visible = items.filter(
    (i) => (!filter || i.kind === filter) && (query === '' || [i.d.source, ...i.d.variants.map((v) => v.target)].some((x) => x.toLocaleLowerCase().includes(query))),
  );
  const chosen = visible.filter(ticked);
  const rows = chosen.reduce((x, i) => x + i.d.variants.reduce((y, v) => y + v.units.length, 0), 0);
  const tickAll = (on: boolean) => setTicks(new Map([...ticks, ...visible.map((i): [string, boolean] => [i.d.text, on])]));
  const apply = () => {
    if (ctx) changeRows('ai', chosen.flatMap((i) => settleDifference(i.d, choiceOf(i)!, ctx)));
  };

  const noKey = key?.source === 'none' || last?.error?.code === 'gemini.key';
  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-slate-50 p-4">
      <div className="mx-auto max-w-5xl space-y-3">
        <section className="rounded-lg bg-white p-3 text-sm shadow-sm ring-1 ring-slate-200">
          <p className="text-xs text-slate-600">{t('ai.consistency.intro')}</p>
          {noKey && (
            <div className="mt-2">
              <KeySetting service="gemini" onSaved={setKey} />
            </div>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {running ? (
              <>
                <progress className="w-56" value={running.done} max={running.total} aria-label={t('ai.progress')} />
                <span role="status" className="text-xs text-slate-700">
                  {t('ai.running', { done: n(running.done), total: n(running.total), usd: usd(running.usd) })}
                  {running.wait > 0 && ` ${t('ai.waiting', { count: running.wait })}`}
                </span>
                <Tip text={t('help.ai.stop')}>
                  <button type="button" className={plain} disabled={running.stopping} onClick={stop}>
                    {t('ai.stop')}
                  </button>
                </Tip>
              </>
            ) : open.length === 0 ? (
              <span className="text-xs text-slate-700">{t(all.length === 0 ? 'consistency.nothing' : 'ai.allAsked')}</span>
            ) : (
              <>
                {open.length > SAMPLE && (
                  <Tip text={t('help.ai.sample')}>
                    <button type="button" className={plain} disabled={noKey} onClick={() => ask(sample)}>
                      {t('ai.sample', { count: SAMPLE, usd: usd(cost(sample).usd) })}
                    </button>
                  </Tip>
                )}
                <Tip text={t('help.ai.all', { requests: n(whole.requests) })}>
                  <button type="button" className={`${button} bg-violet-600 text-white hover:bg-violet-700`} disabled={noKey} onClick={() => ask(open)}>
                    {t(items.length > 0 ? 'ai.rest' : 'ai.all', { count: open.length, usd: usd(whole.usd) })}
                  </button>
                </Tip>
                <Tip text={t('help.ai.cap')}>
                  <label className="flex items-center gap-1 text-xs text-slate-700">
                    {t('ai.cap')}
                    <input
                      type="number"
                      min={0.1}
                      step={0.5}
                      value={cap}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (!isAmount(v)) return;
                        setCap(v);
                        savePref('', 'ai.cap', v);
                      }}
                      className="w-16 rounded border border-slate-300 px-1.5 py-0.5"
                    />
                  </label>
                </Tip>
              </>
            )}
          </div>
          <p className="mt-1.5 text-[11px] text-slate-500">
            {t('ai.model', { model })} · {t(whole.measured ? 'ai.measured' : 'ai.guessed')}
            {spent > 0 && ` · ${t('ai.spent', { usd: usd(spent) })}`}
          </p>
          {last && !running && (last.stopped || last.left > 0) && (
            <p role="alert" className="mt-1.5 text-xs text-amber-800">
              {last.error ? m(last.error) : t(`ai.stopped.${last.stopped ?? 'unread'}`, { count: last.left })}
            </p>
          )}
        </section>

        {items.length > 0 && (
          <div className="sticky -top-4 z-10 flex flex-wrap items-center gap-2 bg-slate-50 py-2">
            {KINDS.map((k) => (
              <FilterChip key={k} label={t(`ai.kind.${k}`)} count={items.filter((i) => i.kind === k).length} help={t(`help.ai.kind.${k}`)} active={filter === k} onClick={() => setFilter(filter === k ? undefined : k)} />
            ))}
            <Tip text={t('help.ai.tickAll')}>
              <button type="button" className="text-xs underline" onClick={() => tickAll(true)}>
                {t('replace.selectAll')}
              </button>
            </Tip>
            <Tip text={t('help.ai.tickNone')}>
              <button type="button" className="text-xs underline" onClick={() => tickAll(false)}>
                {t('replace.selectNone')}
              </button>
            </Tip>
            <span className="ml-auto" />
            <Tip text={t('help.ai.apply')} align="end">
              <button type="button" className={`${button} bg-emerald-600 text-white hover:bg-emerald-700`} disabled={chosen.length === 0} onClick={apply}>
                {t('ai.apply', { count: chosen.length, rows: n(rows) })}
              </button>
            </Tip>
          </div>
        )}
        <ul className="space-y-2" aria-label={t('ai.list')}>
          {visible.slice(0, shown).map((i) => (
            <Proposal
              key={i.d.text}
              item={i}
              choice={choiceOf(i)}
              ticked={ticked(i)}
              onTick={(on) => setTicks(new Map(ticks).set(i.d.text, on))}
              onChoice={(c) => {
                setChoices(new Map(choices).set(i.d.text, c));
                setTicks(new Map(ticks).set(i.d.text, true));
              }}
              onOpen={onOpen}
            />
          ))}
        </ul>
        {visible.length > shown && (
          <p className="text-center">
            <Tip text={t('help.consistency.more')}>
              <button type="button" className={plain} onClick={() => setShown(shown + SHOWN)}>
                {t('consistency.more', { count: visible.length - shown })}
              </button>
            </Tip>
          </p>
        )}
      </div>
    </div>
  );
}

const Proposal = memo(function Proposal({
  item: { d, proposal },
  choice,
  ticked,
  onTick,
  onChoice,
  onOpen,
}: {
  item: Item;
  choice: Choice | undefined;
  ticked: boolean;
  onTick: (on: boolean) => void;
  onChoice: (c: Choice) => void;
  onOpen: (file: string, key: string) => void;
}) {
  const { t } = useI18n();
  const [whole, setWhole] = useState(false);
  const corrected = proposal?.corrected;
  const options = useMemo(() => {
    const texts: { value: Choice; text: string; count: number }[] = d.variants.map((v, i) => ({ value: i, text: v.target, count: v.units.length }));
    if (corrected !== undefined) texts.unshift({ value: corrected, text: corrected, count: 0 });
    // One translation stands for "leave it", so it is not offered twice.
    return d.same ? texts : texts.map((o) => (o.value === 0 ? { ...o, value: -1 } : o));
  }, [d, corrected]);
  const marks = useMemo(() => options.map((o, i) => (options.length < 2 ? [] : differingRanges(options[i === 0 ? 1 : 0]!.text, o.text))), [options]);
  const place = (i: number): TextRange => ({ start: marks[i]?.[0]?.start ?? 0, end: marks[i]?.at(-1)?.end ?? 0 });
  const part = (text: string, at: TextRange) => (whole ? { start: 0, end: text.length } : excerptAround(text, at, LONG));
  const beside = (text: string) => <TextPart text={text} range={part(text, samePlace(options[0]!.text, place(0), text))} />;
  const first = d.variants[0]!.units[0]!;
  const long = d.source.length > LONG || options.some((o) => o.text.length > LONG);
  const name = `ai-${first.file}-${first.key}`;
  const suggested = proposedChoice(proposal);
  const badge = <span className="ml-1.5 rounded bg-violet-100 px-1 text-[10px] font-medium text-violet-800">{t('ai.pick')}</span>;

  return (
    <li className={`flex items-start gap-2 rounded-lg bg-white p-3 text-sm shadow-sm ring-1 ${ticked ? 'ring-emerald-300' : 'ring-slate-200'}`}>
      <Tip text={t('help.ai.tick')}>
        <input type="checkbox" className="mt-1" checked={ticked} disabled={choice === undefined} aria-label={t('ai.tick', { text: d.source.slice(0, 80) })} onChange={(e) => onTick(e.target.checked)} />
      </Tip>
      <div className="min-w-0 flex-1 select-text">
        <p className="font-medium text-slate-900">{beside(d.source)}</p>
        {[...new Set(Object.entries(first.refs).filter(([, x]) => x))].map(([id, x]) => (
          <p key={id} className="text-xs text-slate-500">
            {id}: {beside(x)}
          </p>
        ))}
        <div role="radiogroup" aria-label={t('ai.options')} className="mt-1.5 space-y-1 border-t border-slate-100 pt-1.5">
          {options.map((o, i) => (
            <Tip key={String(o.value)} text={t('help.ai.option')} block>
              <label className={`flex w-full cursor-pointer items-start gap-2 rounded px-1.5 py-0.5 ${choice === o.value ? 'bg-emerald-50' : 'hover:bg-slate-50'}`}>
                <input type="radio" name={name} className="mt-1" checked={choice === o.value} onChange={() => onChoice(o.value)} />
                <span className="w-9 shrink-0 text-right text-xs leading-5 tabular-nums text-slate-500">{o.count > 0 ? t('consistency.times', { count: o.count }) : t('ai.new')}</span>
                <span className="min-w-0 flex-1">
                  <TextPart text={o.text} range={part(o.text, place(i))} marks={marks[i]!} />
                  {suggested === o.value && badge}
                </span>
              </label>
            </Tip>
          ))}
          {d.same && (
            <Tip text={t('help.ai.optionKeep')} block>
              <label className={`flex w-full cursor-pointer items-start gap-2 rounded px-1.5 py-0.5 text-slate-600 ${choice === -1 ? 'bg-emerald-50' : 'hover:bg-slate-50'}`}>
                <input type="radio" name={name} className="mt-1" checked={choice === -1} onChange={() => onChoice(-1)} />
                <span className="ml-11">
                  {t('ai.keep')}
                  {suggested === -1 && badge}
                </span>
              </label>
            </Tip>
          )}
        </div>
        <p className="mt-1.5 flex flex-wrap gap-x-3 text-xs text-slate-600">
          <span>{proposal ? <Rich text={t(proposal.sure ? 'ai.why' : 'ai.whyUnsure', { why: proposal.why })} /> : t('ai.unreadable')}</span>
          {long && (
            <Tip text={t('help.consistency.whole')}>
              <button type="button" className="text-blue-700 underline" aria-expanded={whole} onClick={() => setWhole(!whole)}>
                {t(whole ? 'consistency.part' : 'consistency.whole')}
              </button>
            </Tip>
          )}
          <Tip text={t('help.queue.open', { file: first.file })}>
            <button type="button" className="max-w-xs truncate text-blue-700 underline" onClick={() => onOpen(first.file, first.key)}>
              {t('consistency.place', { file: shortName(first.file).name, key: first.key })}
            </button>
          </Tip>
        </p>
      </div>
    </li>
  );
});
