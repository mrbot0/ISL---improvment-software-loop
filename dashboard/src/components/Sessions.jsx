import { useState } from 'react';
import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { getLocale, t as tr } from '../i18n.js';
import Dialog from './Dialog.jsx';
import { Resource } from './Resource.jsx';
import { useToast } from './Toast.jsx';
import { ago } from './ui.jsx';

const BROWSERS = [[/Edg\//, 'Edge'], [/OPR\//, 'Opera'], [/Firefox\//, 'Firefox'], [/Chrome\//, 'Chrome'], [/Safari\//, 'Safari']];
const SYSTEMS = [[/iPhone|iPad/, 'iOS'], [/Android/, 'Android'], [/Windows/, 'Windows'], [/Mac OS/, 'macOS'], [/Linux/, 'Linux']];
const found = (list, agent) => list.find(([re]) => re.test(agent))?.[1];
/** A browser says forty words about itself, and people know it by two. */
export const browserName = (agent) => (agent?.startsWith('Visual Studio Code') ? agent : [found(BROWSERS, agent || ''), found(SYSTEMS, agent || '')].filter(Boolean).join(', ') || agent || tr('Unknown browser'));

/** Where an account is signed in, with the way to sign out of one place only. `onEnd` is missing where one may only look. */
export const SessionList = ({ sessions, busy, onEnd }) => (
  <ul className="divide-y divide-ink-800">
    {sessions.map((s) => (
      <li key={s.id} className="flex items-center gap-3 py-2 text-[12px]">
        <span className="min-w-0 flex-1">
          <span className="text-slate-200" title={s.agent || undefined}>{browserName(s.agent)}</span>
          {s.current && <span className="pill ml-2 bg-emerald-500/15 text-emerald-300">{tr('this one')}</span>}
          <span className="block text-[11px] text-slate-500">{[s.ip, tr('since {time}', { time: ago(s.createdAt) }), tr('ends {date}', { date: new Date(s.expiresAt).toLocaleDateString(getLocale(), { dateStyle: 'medium' }) })].filter(Boolean).join(' · ')}</span>
        </span>
        {onEnd && !s.current && <button type="button" className="btn-ghost" disabled={busy} onClick={() => onEnd(s)} aria-label={tr('Sign out of {place}', { place: browserName(s.agent) })}>{tr('Sign out')}</button>}
      </li>
    ))}
  </ul>
);

/** Everybody can see where their own account is open, and close what they do not recognise. */
export default function MySessions({ onClose }) {
  const res = useResource('my-sessions', api.mySessions);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const end = async (s) => {
    setBusy(true);
    try { await api.endMySession(s.id); toast(tr('Signed out there'), { type: 'success' }); } catch (e) { toast(e.message, { type: 'error' }); }
    setBusy(false);
    res.refetch();
  };
  return (
    <Dialog wide title={tr('Where you are signed in')} message={tr('If you do not recognise one, sign out of it and change your password.')} onClose={onClose}>
      <div className="mt-3">
        <Resource {...res} rows={2} isEmpty={(d) => !d?.sessions?.length}>
          {(d) => <div className="max-h-72 overflow-y-auto"><SessionList sessions={d.sessions} busy={busy} onEnd={end} /></div>}
        </Resource>
      </div>
      <div className="mt-3 flex justify-end"><button type="button" className="btn-primary" onClick={onClose}>{tr('Close')}</button></div>
    </Dialog>
  );
}
