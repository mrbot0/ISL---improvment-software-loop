import { useState } from 'react';
import { api } from '../../api.js';
import { invalidateResource, useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import { RunEstimate } from '../../runEstimate.jsx';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { say } from '../../serverText.js';
import { Spinner } from '../ui.jsx';
import ContextQuestions, { useDrafts } from './ContextQuestions.jsx';
import { startJob, useJobEnd } from './contextJob.js';

const STEPS = ['The folder', 'What the project is', 'What to work on', 'The first run'];

/**
 * From a new project to its first run without looking for the next page: open it, let ISL read it, answer what it
 * asks, say what matters, start. Every step can be left for later, and what was done stays done.
 */
export default function FirstRun({ project, activeId, events, onSwitch, onNavigate, onClose, toast }) {
  const [step, setStep] = useState(1);
  const open = activeId === project.id;
  return (
    <section className="card p-4" aria-label={tr('Get {name} going', { name: project.name })}>
      <div className="flex items-start gap-3">
        <h3 className="min-w-0 flex-1 text-[13px] font-medium text-slate-200">{tr('Get {name} going', { name: project.name })}</h3>
        <button type="button" className="btn-ghost" onClick={onClose}>{tr('Do the rest later')}</button>
      </div>
      <ol className="my-4 flex flex-wrap gap-x-6 gap-y-2 text-[12px]">
        {STEPS.map((name, i) => (
          <li key={name} aria-current={i === step ? 'step' : undefined} className={`flex items-center gap-2 ${i === step ? 'text-slate-100' : i < step ? 'text-emerald-300' : 'text-slate-500'}`}>
            {i < step ? <Icon name="check" /> : <span className="tabular-nums">{i + 1}.</span>} {tr(name)}
          </li>
        ))}
      </ol>
      {!open ? <Open project={project} onSwitch={onSwitch} toast={toast} />
        : step === 1 ? <Read project={project} onNavigate={onNavigate} events={events} toast={toast} onNext={() => setStep(2)} />
          : step === 2 ? <Focus toast={toast} onNext={() => setStep(3)} onNavigate={onNavigate} />
            : <Start toast={toast} onNavigate={onNavigate} onClose={onClose} />}
    </section>
  );
}

const Line = ({ children }) => <p className="max-w-2xl text-[12px] leading-relaxed text-slate-400">{children}</p>;

/** One button that does something and says when it could not. */
function useDoing(toast) {
  const [busy, setBusy] = useState(false);
  return [busy, async (fn) => {
    setBusy(true);
    try { await fn(); } catch (e) { toast?.(tr(e.message), { type: 'error' }); } finally { setBusy(false); }
  }];
}

function Open({ project, onSwitch, toast }) {
  const [busy, act] = useDoing(toast);
  return (
    <div className="space-y-3">
      <Line>{tr('ISL works on one project at a time: open this one and the work on the other stops where it is.')}</Line>
      <button type="button" className="btn-primary" disabled={busy} onClick={() => act(() => onSwitch(project.id))}>{busy && <Spinner />} {tr('Open the project')}</button>
    </div>
  );
}

/** Whoever added the project wanted the online researchers first: how far they are, or why they cannot. */
function LookingOnline({ onNavigate }) {
  const res = useResource('research', api.researchDesk, { interval: 5000 });
  if (!res.data) return null;
  const { closed, notes } = res.data;
  const left = notes.filter((n) => ['waiting', 'working'].includes(n.state)).length;
  return (
    <p role="status" className="max-w-2xl text-[12px] leading-relaxed text-slate-300">
      {closed ? tr('Nobody can look online: {why}.', { why: say(closed) })
        : left ? tr('The researchers are looking online: {n} answers still to come. The first run plans better when they are there.', { n: left })
          : tr('The researchers have finished: the agents read what they found.')}{' '}
      <button type="button" className="underline underline-offset-2" onClick={() => onNavigate?.('research')}>{tr('Online research')}</button>
    </p>
  );
}

function Read({ project, events, toast, onNext, onNavigate }) {
  const nothingYet = project.kind === 'new'; // there is no code: what the agents know is what was answered
  const [job, setJob] = useState(null);
  const [asking, act] = useDoing(toast);
  const res = useResource('context:status', api.context, { interval: job ? 5000 : null });
  const answers = useDrafts(res.data?.questions);
  useJobEnd(job, res.data, events, () => setJob(null));
  return (
    <Resource {...res} rows={3}>
      {(c) => (
        <div className="space-y-3">
          {project.look && <LookingOnline onNavigate={onNavigate} />}
          {!c.profile && !job && <Line>{nothingYet ? tr('There is nothing to read yet: this is what the agents know. ISL reads the project when there is some code.') : tr('ISL reads the documents and the code, writes down what the project is, and asks what it cannot find out alone. It can take a few minutes.')}</Line>}
          <div role="status" className="empty:hidden">{job && <Line><Spinner className="mr-1 inline" /> {tr('ISL is reading the project. It can take a few minutes: this page fills in by itself.')}</Line>}</div>
          {c.profile && <p className="max-w-2xl text-[13px] leading-relaxed text-slate-200">{c.profile.summary}</p>}
          {(c.profile || nothingYet) && !job && <ContextQuestions questions={c.questions || []} answers={answers} onSaved={res.refetch} toast={toast} />}
          <div className="flex flex-wrap gap-2">
            {!c.profile && !nothingYet && <button type="button" className="btn-primary" disabled={asking || !!job} onClick={() => act(async () => setJob((await startJob('build', c, events)).job))}>{(asking || job) && <Spinner />} {tr('Read the project')}</button>}
            <button type="button" className={c.profile || nothingYet ? 'btn-primary' : 'btn-ghost'} onClick={onNext}>{c.profile || nothingYet ? tr('Go on') : tr('Skip')}</button>
          </div>
        </div>
      )}
    </Resource>
  );
}

function Focus({ toast, onNext, onNavigate }) {
  const res = useResource('scope', api.scope);
  const [picked, setPicked] = useState([]);
  const [busy, act] = useDoing(toast);
  const save = () => act(async () => {
    if (picked.length) {
      // What was picked shares the time, and something is left for the rest: a focus is not a ban.
      const share = Math.floor(80 / picked.length);
      await api.setScope({ focus: Object.fromEntries(Object.keys(res.data.themes).map((t) => [t, picked.includes(t) ? share : 0])) });
      invalidateResource('scope');
    }
    onNext();
  });
  return (
    <Resource {...res} rows={3}>
      {({ themes }) => (
        <div className="space-y-3">
          <Line>{tr('Choose what matters most now, or nothing for a balanced mix. You can change it at any time.')}</Line>
          <fieldset className="flex flex-wrap gap-2">
            <legend className="sr-only">{tr('What to work on')}</legend>
            {Object.entries(themes).map(([id, theme]) => (
              <label key={id} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-[12px] ${picked.includes(id) ? 'border-sky-500/50 text-slate-100' : 'border-ink-700 text-slate-400'}`}>
                <input type="checkbox" className="accent-brand" checked={picked.includes(id)} onChange={(e) => setPicked(e.target.checked ? [...picked, id] : picked.filter((p) => p !== id))} /> {tr(theme.label)}
              </label>
            ))}
          </fieldset>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary" disabled={busy} onClick={save}>{busy && <Spinner />} {tr('Go on')}</button>
            <button type="button" className="btn-ghost" onClick={() => onNavigate?.('scope')}>{tr('Set it in detail')}</button>
          </div>
        </div>
      )}
    </Resource>
  );
}

function Start({ toast, onNavigate, onClose }) {
  const [busy, act] = useDoing(toast);
  const go = (fn, done) => act(async () => { await fn(); toast?.(done, { type: 'success' }); onClose(); onNavigate?.('runs'); });
  return (
    <div className="space-y-3">
      <Line>{tr('A run chooses what to improve, writes the changes, tests them and shows them to you. It works on a branch of its own: your branch is not touched, and risky changes wait for you.')}</Line>
      <RunEstimate className="block text-[12px] text-slate-500" />
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary" disabled={busy} onClick={() => go(api.controlRun, tr('The first run has started'))}>{busy && <Spinner />} {tr('Do one run')}</button>
        <button type="button" className="btn-ghost" disabled={busy} onClick={() => go(api.controlStart, tr('ISL now works on its own'))}>{tr('Start and go on by itself')}</button>
      </div>
    </div>
  );
}
