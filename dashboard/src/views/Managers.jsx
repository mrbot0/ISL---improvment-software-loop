import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useConfirm } from '../components/ConfirmDialog.jsx';
import Icon from '../components/Icon.jsx';
import ManagerDetail from '../components/managers/ManagerDetail.jsx';
import Steps from '../components/Steps.jsx';
import OverTime from '../components/managers/OverTime.jsx';
import ManagerRules from '../components/managers/ManagerRules.jsx';
import { useToast } from '../components/Toast.jsx';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import ManagerCard, { lastDecision } from '../components/fleet/ManagerCard.jsx';
import { useAgents } from '../components/fleet/useAgents.js';
import { Ago, Empty, PageHeader } from '../components/ui.jsx';
import { t as tr } from '../i18n.js';
import { useOpened } from '../opened.js';
import { say } from '../serverText.js';

export const KIND = { request: 'question', answer: 'answer', withdrawn: 'question withdrawn', unanswered: 'no answer', decision: 'decision', alert: 'warning', report: 'report', error: 'error', risk: 'risk', insight: 'insight', blocker: 'blocker' };
const TONE = { warn: 'text-warn', error: 'text-bad', critical: 'text-bad' };

/** Those who supervise the agents: what each one decided, for whom, and what it wants from a person. */
export default function Managers({ managers, isAdmin = true }) {
  const briefs = managers?.briefs || [];
  const messages = managers?.messages || [];
  // Who answers for which agent, and the choices of model with their date. Without it the cards still
  // have what the briefs carry.
  const { data } = useResource('model-assignments', api.modelAssignments, { interval: SAFETY_NET_MS });
  const { nameOf } = useAgents();
  const toast = useToast();
  const [busy, setBusy] = useState(null);
  const [open, setOpen] = useOpened('manager'); // the name of a manager, or 'rules'
  const [confirm, confirmUI] = useConfirm();
  const [chosen, setChosen] = useState({}); // what was just switched, until the managers say it themselves
  useEffect(() => { setChosen({}); }, [managers]);
  const isOn = (b) => chosen[b.name] ?? b.enabled !== false;
  const turn = async (name, enabled) => {
    setBusy(name);
    try {
      if (!enabled) {
        const { stops } = await api.manager(name);
        const message = <span className="block space-y-2">{stops.map((s) => <span key={s} className="block">{say(s)}</span>)}</span>;
        if (!await confirm({ title: tr('Without {name}', { name }), message, confirmLabel: tr('Switch it off') })) return;
      }
      const now = await api.setManagerEnabled(name, enabled);
      setChosen((c) => ({ ...c, [name]: now.enabled }));
    } catch (e) {
      toast(e.message, { type: 'error' });
    } finally {
      setBusy(null);
    }
  };
  const agentsOf = (b) => data?.agents.filter((a) => a.manager === b.name).map((a) => a.agent) ?? (b.models || []).map((d) => d.agent);
  const alert = (b) => b.status === 'alert' && isOn(b);
  const waiting = briefs.filter(alert).length;
  const ordered = [...briefs].sort((a, b) => alert(b) - alert(a));

  return (
    <div className="page">
      <PageHeader title={tr('Managers')} subtitle={tr('Each one watches a part of the work and guides its agents. They do not write code.')}>
        {waiting > 0 && <span className="text-body text-warn">{waiting === 1 ? tr('1 needs attention') : tr('{n} need attention', { n: waiting })}</span>}
        <button type="button" className="btn-ghost" onClick={() => setOpen('rules')}><Icon name="sliders" /> {tr('Their rules')}</button>
      </PageHeader>

      {!briefs.length && <div className="card"><Empty icon="managers" title={tr('The managers are starting')} hint={tr('They report here within a few seconds.')} /></div>}
      <div className="grid gap-3 lg:grid-cols-2">
        {ordered.map((b) => (
          <ManagerCard key={b.name} brief={b} agents={agentsOf(b)} models={data?.agents ?? b.models} decision={lastDecision(b, messages, data?.history)} nameOf={nameOf} on={isOn(b)} busy={busy === b.name} onSwitch={isAdmin ? (enabled) => turn(b.name, enabled) : undefined} onOpen={() => setOpen(b.name)} record={managers?.record?.[b.name]} />
        ))}
      </div>

      {briefs.length > 0 && <OverTime onOpen={setOpen} />}

      <section className="card">
        <div className="border-b border-ink-800 px-4 py-3">
          <h3 className="text-lead font-medium text-slate-200">{tr('What they tell each other')}</h3>
        </div>
        {messages.length ? (
          <ul className="max-h-96 divide-y divide-ink-800 overflow-y-auto">
            {messages.map((m) => (
              <li key={m.id} className="px-4 py-2.5 text-body leading-relaxed">
                <span className="flex flex-wrap items-baseline gap-x-2 text-note text-slate-500">
                  <span className="text-slate-300">{m.from} → {m.to === 'broadcast' ? tr('everyone') : m.to}</span>
                  <span className={TONE[m.severity] || ''}>{tr(KIND[m.kind] || m.kind)}</span>
                  <span><Ago ts={m.ts} /></span>
                </span>
                {m.title && <span className="block break-words text-slate-400">{say(m.title)}</span>}
              </li>
            ))}
          </ul>
        ) : <Empty>{tr('No messages yet.')}</Empty>}
      </section>
      {open === 'rules' ? <ManagerRules onClose={() => setOpen(null)} /> : open && <ManagerDetail key={open} steps={<Steps ids={ordered.map((b) => b.name)} current={open} onGo={setOpen} />} name={open} onClose={() => setOpen(null)} />}
      {confirmUI}
    </div>
  );
}
