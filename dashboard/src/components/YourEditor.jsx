import { useState } from 'react';
import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { t as tr } from '../i18n.js';
import Dialog from './Dialog.jsx';
import Icon from './Icon.jsx';
import { SessionList } from './Sessions.jsx';
import { useToast } from './Toast.jsx';

/** The extension for the editor, how to put it there, and the editors that are connected. */
export default function YourEditor({ onClose }) {
  const res = useResource('my-sessions', api.mySessions);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const editors = (res.data?.sessions ?? []).filter((s) => s.via?.startsWith('editor'));
  const end = async (s) => {
    setBusy(true);
    try { await api.endMySession(s.id); toast(tr('Signed out there'), { type: 'success' }); } catch (e) { toast(e.message, { type: 'error' }); }
    setBusy(false);
    res.refetch();
  };
  return (
    <Dialog wide title={tr('Your editor')} message={tr('From Visual Studio Code you can read the changes that wait for you, approve or reject them, and ask for new ones.')} onClose={onClose}>
      <ol className="mt-3 list-decimal space-y-2 pl-5 text-[12px] leading-relaxed text-slate-300">
        <li>
          {tr('Download the extension.')}{' '}
          <a className="btn-ghost ml-1 inline-flex" href="/api/editor/vscode.vsix" download data-autofocus><Icon name="download" /> {tr('Download')}</a>
        </li>
        <li>{tr('In Visual Studio Code open Extensions, press the three dots, choose “Install from VSIX…” and pick the file.')}</li>
        <li>{tr('Press the ISL icon on the side and then “Connect to ISL”. This page opens again and asks you to say yes.')}</li>
      </ol>
      {editors.length > 0 && (
        <section className="mt-4">
          <h3 className="text-[11px] text-slate-500">{tr('Connected now')}</h3>
          <div className="max-h-56 overflow-y-auto"><SessionList sessions={editors} busy={busy} onEnd={end} /></div>
        </section>
      )}
      <div className="mt-3 flex justify-end"><button type="button" className="btn-primary" onClick={onClose}>{tr('Close')}</button></div>
    </Dialog>
  );
}
