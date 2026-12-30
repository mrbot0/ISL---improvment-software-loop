import { t as tr } from '../../i18n.js';

/** The parts the settings of a project are made of, as they are in its file and in the history of what was changed. */
export const PARTS = {
  checks: 'Checks', approvals: 'Approvals', protectedPaths: 'Protected paths', autonomy: 'How far it goes by itself', schedule: 'When it works', work: 'What it works on',
  managers: 'Managers', agents: 'Agents and their instructions', handbook: 'How much of the handbook the agents read first', models: 'Smaller models for simple work', language: 'Language of what is written',
};

const SHORT = 240;

/** What a value was, or what it is now. A long one (the instructions of an agent) is folded under its beginning. */
function Side({ sign, tone, text }) {
  const said = text ?? tr('nothing');
  if (said.length <= SHORT) return <div className={`whitespace-pre-wrap ${tone}`}>{sign} {said}</div>;
  return (
    <details className={tone}>
      <summary className="cursor-pointer">{sign} {said.slice(0, SHORT).trimEnd()}…</summary>
      <div className="mt-1 whitespace-pre-wrap border-l border-ink-700 pl-3">{said}</div>
    </details>
  );
}

/** What was and what is, one value under the other. `changes`: `[{ what, from, to, hidden }]`. */
export default function Differences({ changes }) {
  return (
    <ul className="space-y-2 text-note">
      {changes.map((c) => (
        <li key={c.what} className="break-words">
          <span className="font-mono text-slate-400">{c.what || tr('all of it')}</span>
          {c.hidden ? <p className="text-slate-500">{tr('It was changed. Your role does not read these words.')}</p> : <><Side sign="−" tone="text-bad" text={c.from} /><Side sign="+" tone="text-good" text={c.to} /></>}
        </li>
      ))}
    </ul>
  );
}
