import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { t as tr, useLocale } from '../i18n.js';
import { Logo } from './Logo.jsx';
import { Note } from './rules/parts.jsx';
import { Spinner } from './ui.jsx';

const ASKED = /^#connect-editor\.(\d{2,5})\.([\w-]{43})\.([\w-]{16,64})\.([\w-]{0,400})$/;
const nameIn = (coded) => { try { return new TextDecoder().decode(Uint8Array.from(atob(coded.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))).slice(0, 60); } catch { return ''; } };

/** What an editor asks by opening this page (`editors/vscode/lib/connect.js`), or null. */
export function askedByAnEditor(hash = location.hash) {
  const [, port, challenge, state, name] = ASKED.exec(hash) ?? [];
  return port ? { port: Number(port), challenge, state, name: nameIn(name), letters: challenge.replace(/[^a-z0-9]/gi, '').slice(0, 6).toUpperCase() } : null;
}

export function useAskedByAnEditor() {
  const [asked, setAsked] = useState(() => askedByAnEditor());
  useEffect(() => {
    const look = () => setAsked(askedByAnEditor());
    window.addEventListener('hashchange', look);
    return () => window.removeEventListener('hashchange', look);
  }, []);
  return [asked, () => { history.replaceState(history.state, '', location.pathname + location.search); setAsked(null); }];
}

/** The whole page: whoever is signed in says whether the editor may work in their name. */
export default function ConnectEditor({ asked, user, onNo, go = (url) => location.replace(url) }) {
  useLocale();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const yes = async () => {
    setBusy(true);
    setError(null);
    try {
      const { code } = await api.connectEditor({ challenge: asked.challenge, name: asked.name });
      go(`http://127.0.0.1:${asked.port}/?${new URLSearchParams({ code, state: asked.state })}`);
    } catch (e) { setError(e.message); setBusy(false); }
  };
  return (
    <main className="grid min-h-screen place-items-center bg-ink-950 px-4 py-8">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex justify-center"><Logo size={34} subtitle={tr('Improvement Software Loop')} /></div>
        <div className="card space-y-4 p-6">
          <h1 className="text-title font-semibold text-white">{tr('Connect your editor?')}</h1>
          <p className="text-body leading-relaxed text-slate-400">{asked.name ? tr('Visual Studio Code on {name} asks to work in your name.', { name: asked.name }) : tr('Visual Studio Code asks to work in your name.')} {tr('Say yes only if you have just asked for it there, and it shows the same letters:')}</p>
          <p className="rounded-lg border border-ink-700 bg-ink-900 py-3 text-center font-mono text-title tracking-[0.3em] text-white">{asked.letters}</p>
          <ul className="list-disc space-y-1 pl-4 text-body leading-relaxed text-slate-300">
            <li>{tr('It can read what you can read, approve or reject changes, and add to the backlog.')}</li>
            <li>{tr('It cannot change settings, release, or touch an account.')}</li>
            <li>{tr('You can sign it out whenever you want, from “Where you are signed in”.')}</li>
          </ul>
          {error && <Note tone="bad" role="alert">{error}</Note>}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={onNo}>{tr('No')}</button>
            <button type="button" className="btn-primary" disabled={busy} onClick={yes}>{busy && <Spinner />} {tr('Yes, connect it')}</button>
          </div>
        </div>
        <p className="mt-3 text-center text-note text-slate-500">{user.email}</p>
      </div>
    </main>
  );
}
