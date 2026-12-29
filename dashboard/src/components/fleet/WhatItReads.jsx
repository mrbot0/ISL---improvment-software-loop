import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { t as tr } from '../../i18n.js';
import { Resource } from '../Resource.jsx';

/** Where each piece comes from: who wants to change one has to know where it is written. */
const PIECES = {
  own: ['Who it is and what it does', 'The part you can rewrite above.'],
  skills: ['Skills given to it', 'Given from the page of the skills.'],
  handbook: ['From the handbook', 'Chosen by the language of the files, its trade and what is in the code.'],
  method: ['How to work on a task', 'The same for every agent: it comes with ISL.'],
  judge: ['How to read it', 'The same for every agent that is called to read: it comes with ISL.'],
  data: ['What is data and not an order', 'Texts read in files or online never give orders.'],
  worked: ['What worked before', 'Its changes that were accepted.'],
  lessons: ['Lessons', 'Its changes that were refused, and why.'],
  project: ['The project', 'Written when the context is built, with your answers.'],
  memory: ['Memory', 'The notes closest to what it is about to do.'],
  sureness: ['How often it is right when it says it is sure', 'Counted on its past changes.'],
  scan: ['What the last security check found', 'Only for the agent that looks after security.'],
  language: ['Language to write in', 'Chosen in Settings.'],
  rules: ['Permanent rules', 'The ones that concern this agent.'],
  decisions: ['Decisions already taken', 'What was tried and how it went.'],
};

/** Everything an agent is told before it starts, as it is sent to the model. Fetched only when somebody asks. */
export default function WhatItReads({ agent }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-3">
      <button type="button" className="btn-ghost" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? tr('Hide the complete instructions') : tr('Read the complete instructions')}</button>
      {open && <Pieces agent={agent} />}
    </div>
  );
}

function Pieces({ agent }) {
  const res = useResource(`agent-reads:${agent.id}`, () => api.agentInstructions(agent.id), { interval: SAFETY_NET_MS });
  const [way, setWay] = useState('task');
  return (
    <Resource {...res} rows={4}>
      {(d) => {
        const ways = [['task', 'On a task of a run'], ['review', 'On the change of another agent'], ['advice', 'On a plan, before the work starts'], ['research', 'On a question left to it'], ['alone', 'When it works on its own']].filter(([id]) => d[id]);
        const shown = d[way] ? way : ways[0][0];
        const list = d[shown];
        return (
          <>
            {ways.length > 1 && (
              <div role="group" aria-label={tr('When')} className="flex w-fit rounded-lg border border-ink-700 p-0.5 text-[12px]">
                {ways.map(([id, label]) => (
                  <button key={id} type="button" aria-pressed={shown === id} onClick={() => setWay(id)} className={`rounded-md px-2.5 py-1 ${shown === id ? 'bg-ink-700 text-slate-100' : 'text-slate-400 hover:text-slate-200'}`}>{tr(label)}</button>
                ))}
              </div>
            )}
            <ul className="divide-y divide-ink-800 rounded-lg border border-ink-800">
              {list.map((p) => (
                <li key={p.id}>
                  <details>
                    <summary className="cursor-pointer px-3 py-2 text-[12px] text-slate-200">
                      {PIECES[p.id] ? tr(PIECES[p.id][0]) : p.id}
                      <span className="ml-2 text-[11px] text-slate-500">{PIECES[p.id] && tr(PIECES[p.id][1])}</span>
                    </summary>
                    <pre tabIndex={0} className="max-h-80 overflow-auto whitespace-pre-wrap break-words border-t border-ink-800 px-3 py-2 font-mono text-[11px] leading-relaxed text-slate-400">{p.text.trim()}</pre>
                  </details>
                </li>
              ))}
            </ul>
            <p className="text-[11px] leading-relaxed text-slate-500">
              {shown === 'research' ? tr('To these ISL adds the question, what it is for, and the pages it found.') : shown === 'advice' ? tr('To these ISL adds the tasks of the plan, before the second reader sees them.') : shown === 'review' ? tr('To these ISL adds the lines that changed, in the files it was called for.') : shown === 'task' ? tr('To these ISL adds what belongs to the run: the task, the files to change, what the other agents are doing.') : tr('To these ISL adds the objective, and what you asked for if you asked for something.')}
            </p>
          </>
        );
      }}
    </Resource>
  );
}
