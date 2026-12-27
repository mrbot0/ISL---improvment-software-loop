import { useEffect, useMemo, useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import { accentRgb } from '../charts.jsx';
import Overlay from '../fleet/Overlay.jsx';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { AGENT_META, Spinner } from '../ui.jsx';
import Chips from './Chips.jsx';
import PhaseStrip from './PhaseStrip.jsx';
import { momentsOf, sceneAt } from './replay.js';
import { elapsed } from './words.js';

const SPEEDS = [1, 2, 5];
const EACH_MS = 1000; // how long a moment stays, at speed 1
const MARK = { done: ['check', 'text-emerald-400', 'landed'], failed: ['x', 'text-rose-400', 'did not land'], pending: ['circle', 'text-slate-600', 'to do'] };

/** A run watched again like a film: one moment at a time, back and forth, with how everything stood at each. */
export default function Replay({ it, onClose }) {
  const res = useResource(`iteration-events:${it.id}`, () => api.iterationEvents(it.id));
  return (
    <Overlay side wide label={tr('Run #{id}, step by step', { id: it.id })} onClose={onClose}>
      <header className="flex items-start gap-3 border-b border-ink-800 px-5 py-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-[13px] font-semibold text-white">{tr('Run #{id}, step by step', { id: it.id })}</h2>
          <p className="break-words text-[12px] text-slate-500">{it.planTitle || tr('Run without a plan')}</p>
        </div>
        <button type="button" className="btn-ghost" onClick={onClose} aria-label={tr('Close')}><Icon name="x" /></button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4"><Resource {...res} rows={6} isEmpty={() => false}>{(events) => <Film it={it} events={events} />}</Resource></div>
    </Overlay>
  );
}

function Film({ it, events }) {
  const moments = useMemo(() => momentsOf(it, events), [it, events]);
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(SPEEDS[0]);
  const last = moments.length - 1;

  useEffect(() => {
    if (!playing) return undefined;
    if (at >= last) { setPlaying(false); return undefined; }
    const timer = setTimeout(() => setAt(at + 1), EACH_MS / speed);
    return () => clearTimeout(timer);
  }, [playing, at, last, speed]);

  const scene = useMemo(() => sceneAt(it, moments, at), [it, moments, at]);
  const { e, s } = moments[at];
  const after = elapsed(Math.max(0, e.ts - moments[0].e.ts));
  const go = (n) => { setPlaying(false); setAt(Math.min(last, Math.max(0, n))); };

  return (
    <div className="space-y-4">
      <section className="space-y-2 rounded-lg border border-ink-800 bg-ink-950/40 p-3" aria-label={tr('Controls')}>
        <input
          type="range" className="w-full accent-emerald-500" min={0} max={last} value={at} onChange={(ev) => go(Number(ev.target.value))}
          aria-label={tr('Moment of the run')} aria-valuetext={`${after}, ${s.text}`}
        />
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" className="btn-ghost" onClick={() => go(0)} disabled={!at} aria-label={tr('To the beginning')}><Icon name="restart" /></button>
          <button type="button" className="btn-ghost" onClick={() => go(at - 1)} disabled={!at} aria-label={tr('One step back')}><Icon name="chevron-right" className="rotate-180" /></button>
          <button type="button" className="btn-primary" onClick={() => { if (at >= last) setAt(0); setPlaying(!playing); }}><Icon name={playing ? 'pause' : 'play'} /> {playing ? tr('Pause') : tr('Play')}</button>
          <button type="button" className="btn-ghost" onClick={() => go(at + 1)} disabled={at >= last} aria-label={tr('One step forward')}><Icon name="chevron-right" /></button>
          <Chips label={tr('Speed')} value={speed} options={SPEEDS.map((n) => ({ id: n, label: `${n}×` }))} onChange={setSpeed} />
          <span className="ml-auto font-mono text-[11px] tabular-nums text-slate-400">{tr('{n} of {m}', { n: at + 1, m: last + 1 })} · {after}</span>
        </div>
      </section>

      <section aria-live={playing ? 'off' : 'polite'} className="flex items-start gap-3">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full" style={{ background: accentRgb(s.tint, 0.13), color: accentRgb(s.tint) }}><Icon name={s.icon} /></span>
        <div className="min-w-0"><p className="break-words text-[13px] font-medium text-slate-100">{s.text}</p>{s.sub && <p className="break-words text-[12px] text-slate-400">{say(s.sub)}</p>}</div>
      </section>

      <PhaseStrip phases={scene.phases} live />

      {scene.tasks.length > 0 && (
        <section>
          <h3 className="mb-1.5 text-[12px] font-medium text-slate-300">{tr('Tasks')}</h3>
          <ul className="space-y-1.5">
            {scene.tasks.map((t, i) => {
              const [icon, tint, label] = MARK[t.status] || [];
              return (
                <li key={i} className="flex items-start gap-2 text-[12px]">
                  {t.status === 'running' ? <Spinner className="mt-0.5 text-sky-300" /> : <span className={tint}><Icon name={icon} label={tr(label)} /></span>}
                  <span className="min-w-0 flex-1">
                    <span className={t.status === 'pending' ? 'text-slate-500' : 'text-slate-300'}>{t.title}</span>
                    {t.status === 'running' && t.last && <span className="block truncate font-mono text-[11px] text-slate-500">{t.last}</span>}
                  </span>
                  {t.agent && <span className={`text-[11px] ${AGENT_META[t.agent]?.tint || 'text-slate-500'}`}><Icon name={AGENT_META[t.agent]?.icon} /> {t.agent}</span>}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section>
        <h3 className="mb-1.5 text-[12px] font-medium text-slate-300">{tr('Just before')}</h3>
        <ol className="space-y-0.5">
          {moments.slice(Math.max(0, at - 6), at).reverse().map((m, i) => (
            <li key={at - i}><button type="button" className="flex w-full items-baseline gap-2 rounded px-1.5 py-1 text-left text-[12px] text-slate-400 hover:bg-ink-800" onClick={() => go(at - 1 - i)}><span className="min-w-0 flex-1 truncate">{m.s.text}{m.s.sub ? <span className="text-slate-500"> · {say(m.s.sub)}</span> : null}</span></button></li>
          ))}
          {!at && <li className="px-1.5 text-[12px] text-slate-500">{tr('This is where it begins.')}</li>}
        </ol>
      </section>
    </div>
  );
}
