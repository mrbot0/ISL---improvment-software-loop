import { useEffect, useState } from 'react';
import { api } from '../api.js';
import Icon from './Icon.jsx';
import { t as tr } from '../i18n.js';
import { usePref } from '../prefs.js';
import { recentOf } from '../recent.js';
import { hasRight } from '../rights.js';

const NONE = [];

/**
 * First-run guided tour (ISL_Frontend §15, P2).
 *
 * ISL has a real prerequisite chain — a project, then analysed context, then embeddings, then the
 * loop — and getting it wrong produces a system that looks broken rather than unconfigured: the loop
 * runs, finds nothing useful, and the operator concludes the product does not work. The tour exists
 * to make that chain visible once.
 *
 * Who does not run the fleet has another first day: who approves, who only follows, who looks after ISL for a company. Each
 * of them gets the steps that are theirs, and nobody the ones they could not do.
 *
 * Two decisions keep it from becoming the thing everyone dismisses on sight:
 *
 *   1. **It checks reality instead of tracking progress.** Each step asks the API whether it is
 *      already done, so an operator who set things up before ever seeing this sees a completed
 *      checklist, not a tutorial for work they finished. A tour that insists on being followed after
 *      the fact is the reason people close tours.
 *   2. **It shows only when there is something to do**, and dismissal is permanent per user
 *      (server-side, so it does not return on another machine). What is only useful does not call
 *      back somebody who has been here for months: it is for who has just arrived.
 */

const DISMISS_KEY = 'tourDismissed';
const NEW_FOR = 30 * 86_400_000; // an account younger than this is of somebody who is still finding their way

/**
 * Each step names what it needs, who can do it, and how to tell whether it is already true. A step without `check` is
 * something to have a look at: it is done when its page has been opened.
 *
 * `right` is one of the open project, `platform` one of who looks after ISL. `unless`: who can do this has other steps.
 */
export const STEPS = [
  {
    id: 'project', group: 'project',
    title: 'Point ISL at a codebase',
    body: 'Everything else is relative to this. A project is a folder on disk that ISL reads, analyses and improves.',
    view: 'projects', right: 'loop.run',
    check: async (projects) => (projects?.list?.length || 0) > 0,
  },
  {
    id: 'context', group: 'project',
    title: 'Build the context',
    body: 'ISL reads the repository and writes down what it is: languages, layout, services, hotspots. Without this the agents plan against a codebase they have never seen.',
    view: 'context', right: 'context.write',
    check: async () => {
      const r = await api.context().catch(() => null);
      return !!r?.profile; // the profile is what building the context writes
    },
  },
  {
    id: 'embeddings', group: 'project',
    title: 'Build the embeddings (optional but worth it)',
    body: 'Turns keyword search into "where is payment retry handled?". Without it retrieval falls back to lexical matching, which still works — just less well.',
    view: 'context', right: 'context.write',
    optional: true,
    check: async () => {
      const r = await api.knowledge('probe').catch(() => null);
      return (r?.stats?.embedded || 0) > 0;
    },
  },
  {
    id: 'scope', group: 'project',
    title: 'Set the improvement focus',
    optional: true,
    body: 'Decide what the fleet should work on — UX, frontend, backend, security. Left alone, ISL defaults to user-visible work rather than writing tests forever.',
    view: 'scope', right: 'scope.write',
    check: async () => {
      const r = await api.scope().catch(() => null);
      return r?.chosen === true; // a default focus always exists: what counts is that somebody chose
    },
  },
  {
    id: 'loop', group: 'project',
    title: 'Arm the loop',
    body: 'ISL starts proposing and landing changes on its own work branch. Your main branch is never touched, and risky changes wait for you in the approval inbox.',
    view: 'overview', right: 'loop.run',
    check: async () => {
      const r = await api.state().catch(() => null);
      return !!(r?.iteration?.controller?.looping || (r?.iteration?.controller?.todayCount || 0) > 0);
    },
  },
  {
    id: 'people', group: 'company', platform: 'users.manage', optional: true,
    title: 'Invite who works with you',
    body: 'Each with a role: who only looks, who runs the fleet, who approves. What a role can do is written beside it.',
    view: 'admin?show=users',
    check: async () => (await api.users()).length > 1,
  },
  {
    id: 'ways-in', group: 'company', platform: 'admin', optional: true,
    title: 'Decide how people sign in',
    body: 'With the account of the company or with a password, and who needs a second factor.',
    view: 'admin?show=company',
    check: async () => (await api.adminSecurity()).secondFactor !== 'nobody',
  },
  {
    id: 'backups', group: 'company', platform: 'data.manage', optional: true,
    title: 'Have a copy made by itself',
    body: 'What ISL has learnt and decided is in its databases. It can save them every day, and keep only the last copies.',
    view: 'admin?show=backups',
    check: async () => (await api.backups()).settings.everyHours > 0,
  },
  {
    id: 'look', group: 'company', platform: 'platform.settings', optional: true,
    title: 'Give ISL the name of your company',
    body: 'The name, the logo, the colours, and what the page to sign in on says to who arrives.',
    view: 'admin?show=look',
    check: async () => { const l = await api.look(); return !!(l.name || l.logo || l.color); },
  },
  {
    id: 'queue', group: 'decide', right: 'review.decide', unless: 'governance.write', optional: true,
    title: 'See what waits for a yes or a no',
    body: 'Here are the changes ISL does not let through by itself. Each says why it stopped, what it changes and what the checks found.',
    view: 'review',
  },
  {
    id: 'rules', group: 'decide', right: 'review.decide', unless: 'governance.write', optional: true,
    title: 'Read what a change has to pass',
    body: 'The checks, the protected files and who has to approve what. It explains why a change comes to you and another does not.',
    view: 'governance',
  },
  {
    id: 'away', group: 'decide', right: 'review.decide', unless: 'governance.write', optional: true,
    title: 'Name who decides when you are not there',
    body: 'Your reviews go to them on the days you are away, and when one waits for too long.',
    view: 'review',
    check: async (_projects, prefs) => !!prefs.away?.substitute,
  },
  {
    id: 'today', group: 'follow', right: 'project.read', unless: ['loop.run', 'review.decide'], optional: true,
    title: 'Start from what happened since yesterday',
    body: 'What was changed, what is stuck and what comes next, on one page.',
    view: 'today',
  },
  {
    id: 'summary', group: 'follow', right: 'project.read', unless: ['loop.run', 'review.decide'], optional: true,
    title: 'Read what was changed',
    body: 'Each change in words: what it does, why, and how it was checked. There is no need to read the code.',
    view: 'summary',
  },
  {
    id: 'helping', group: 'follow', right: 'project.read', unless: ['loop.run', 'review.decide'], optional: true,
    title: 'See whether it is helping',
    body: 'The health of the code before and after, measured on the files.',
    view: 'insight',
  },
  {
    id: 'told', group: 'follow', right: 'project.read', unless: 'loop.run', optional: true,
    title: 'Choose when you are told',
    body: 'Which notifications, and at what hours. They can arrive with this page closed too.',
    view: 'notifications',
  },
];

const GROUPS = { project: 'The project', company: 'The company', decide: 'When you decide on the changes', follow: 'To follow the project' };

/** The steps of one person: `mine` are their capabilities in the open project, or nothing when it is not known yet. */
export function stepsFor(user, mine) {
  const can = (c) => !mine || mine.includes(c);
  const looksAfter = (r) => !!user && (r === 'admin' ? user.role === 'admin' : hasRight(user, r));
  return STEPS.filter((s) => (s.platform ? looksAfter(s.platform) : can(s.right)) && ![s.unless ?? []].flat().some(can));
}

export default function OnboardingTour({ user, onNavigate }) {
  const [state, setState] = useState(null); // { steps, done: Set<id> }
  const [open, setOpen] = useState(false);
  const [toured, setToured] = usePref('toured', NONE);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const prefs = await api.preferences().catch(() => ({ prefs: {} }));
      if (prefs?.prefs?.[DISMISS_KEY]) return;
      // What somebody's role does not let them do is not theirs to do, and asking how far it is would be refused.
      const projects = await api.projects().catch(() => null);
      const steps = stepsFor(user, projects?.access?.capabilities);
      const been = new Set([...(prefs?.prefs?.toured ?? []), ...steps.filter((s) => !s.check && recentOf(user?.id).some((to) => to.split(/[?/]/)[0] === s.view)).map((s) => s.id)]);
      // Checks run in parallel and each failure is a "not done", never an error the operator sees:
      // an endpoint this build does not have must not block onboarding.
      const results = await Promise.all(steps.map((s) => (s.check ? s.check(projects, prefs?.prefs ?? {}).then((v) => !!v).catch(() => false) : been.has(s.id))));
      if (cancelled) return;
      const done = new Set(steps.filter((_, i) => results[i]).map((s) => s.id));
      const remaining = steps.filter((s) => !done.has(s.id));
      setState({ steps, done });
      setOpen(remaining.some((s) => !s.optional) || (remaining.length > 0 && Date.now() - (user?.createdAt ?? 0) < NEW_FOR));
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const dismiss = () => {
    setOpen(false);
    // Persisted server-side so it does not reappear on another machine.
    api.savePreferences({ [DISMISS_KEY]: true }).catch(() => { /* best effort */ });
  };
  const goTo = (step) => {
    if (!step.check && !toured.includes(step.id)) setToured([...toured, step.id]);
    onNavigate?.(step.view);
  };

  if (!open || !state) return null;

  const doneCount = state.steps.filter((s) => state.done.has(s.id)).length;
  const groups = Object.keys(GROUPS).map((id) => [id, state.steps.filter((s) => s.group === id)]).filter(([, steps]) => steps.length);
  const setsUp = groups.some(([id]) => id === 'project');

  return (
    <section className="card" aria-label={setsUp ? tr('Getting ISL working') : tr('Your first days here')}>
      <div className="card-head">
        <h2 className="card-title">{setsUp ? tr('Getting ISL working') : tr('Your first days here')}</h2>
        <span className="text-note text-slate-500">{tr('{n} of {m} done', { n: doneCount, m: state.steps.length })}</span>
        <div className="flex-1" />
        <button type="button" onClick={dismiss} className="btn-ghost" title={tr('Do not show this again')}>{tr('Dismiss')}</button>
      </div>
      <div className={`grid gap-6 p-4 ${groups.length > 1 ? 'lg:grid-cols-2' : ''}`}>
        {groups.map(([id, steps]) => (
          <div key={id}>
            <h3 className="mb-2 text-note font-medium text-slate-500">{tr(GROUPS[id])}</h3>
            <ol className="space-y-3">{steps.map((s) => <Step key={s.id} step={s} done={state.done.has(s.id)} onGo={() => goTo(s)} />)}</ol>
          </div>
        ))}
      </div>
      {setsUp && <p className="border-t border-ink-800 px-4 py-3 text-note leading-relaxed text-slate-500">{tr('These build on each other: skipping one does not break ISL, it makes it work on a codebase it does not understand.')}</p>}
    </section>
  );
}

function Step({ step, done, onGo }) {
  return (
    <li className="flex items-start gap-3 text-body leading-relaxed">
      <span className={`mt-0.5 shrink-0 ${done ? 'text-good' : 'text-slate-600'}`}><Icon name={done ? 'check' : 'circle'} label={done ? tr('Done') : tr('To do')} /></span>
      <div className="min-w-0 flex-1">
        <button type="button" onClick={onGo} className={`text-left ${done ? 'text-slate-500' : 'font-medium text-slate-200 underline decoration-ink-500 underline-offset-2 hover:text-white'}`}>{tr(step.title)}</button>
        {step.optional && step.group === 'project' && <span className="ml-2 text-note text-slate-500">{tr('optional')}</span>}
        {!done && <p className="text-slate-400">{tr(step.body)}</p>}
      </div>
    </li>
  );
}
