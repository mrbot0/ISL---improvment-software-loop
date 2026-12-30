import { useState } from 'react';
import { api } from '../../api.js';
import { whereNow } from '../../filters.js';
import { invalidateResource, useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { usePref } from '../../prefs.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import Dialog from '../Dialog.jsx';
import Icon from '../Icon.jsx';
import Menu, { MenuTitle } from '../Menu.jsx';
import { Resource } from '../Resource.jsx';
import { useAction } from '../rules/hooks.js';
import ShareWith, { NOBODY_ELSE, isShared } from '../ShareWith.jsx';
import { useToast } from '../Toast.jsx';

const MOST = 30;

/** Pages with their filters, kept under a name: one's own, which follow the person on every computer, and the ones the others share. */
export default function SavedViews({ title }) {
  const [views, setViews] = usePref('views', []);
  const [name, setName] = useState('');
  const [sharing, setSharing] = useState(null); // { name, to, shared }
  const toast = useToast();
  const [busy, act] = useAction(toast);
  const [confirm, confirmUI] = useConfirm();
  const stop = async (v) => {
    if (!await confirm({ title: tr('Stop sharing {name}', { name: v.name }), message: tr('Nobody finds it among the views of the team any more. Whoever kept it among theirs still has it.'), confirmLabel: tr('Stop sharing') })) return;
    if (await act(() => api.removeTeamView(v.id), tr('Nobody else sees it now'))) invalidateResource('team-views');
  };
  const keep = (view) => setViews([...views.filter((v) => v.name !== view.name), { name: view.name, to: view.to }].slice(-MOST));
  const save = (e) => {
    e.preventDefault();
    keep({ name: name.trim() || title, to: whereNow() || 'overview' });
    setName('');
  };
  return (
    <>
      <Menu trigger={<Icon name="pin" />} label={tr('Saved views')} className="btn-ghost h-8 px-2" panelClass="w-80" align="right">
        {(close) => (
          <div className="max-h-[70vh] overflow-y-auto p-2 text-body">
            {!views.length && <p className="px-2 py-1.5 text-slate-500">{tr('A page with the filters you use every day, under a name of yours.')}</p>}
            <ul>
              {views.map((v) => (
                <View key={v.name} view={v} onGo={close}>
                  <Small icon="users" label={tr('Share {name}', { name: v.name })} onClick={() => { close(false); setSharing({ ...v, shared: NOBODY_ELSE }); }} />
                  <Small icon="x" label={tr('Remove {name}', { name: v.name })} onClick={() => setViews(views.filter((o) => o !== v))} />
                </View>
              ))}
            </ul>
            <form onSubmit={save} className="mt-1 flex items-end gap-2 border-t border-ink-800 px-2 pt-2">
              <label className="min-w-0 flex-1 text-slate-400">{tr('Keep this page as')}
                <input className="input mt-1" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder={title} />
              </label>
              <button type="submit" className="btn-primary">{tr('Save')}</button>
            </form>
            <OfTheTeam mine={views} onGo={close} onKeep={(v) => { keep(v); toast(tr('It is among your views now'), { type: 'success' }); }} onShare={(v) => { close(false); setSharing(v); }} onStop={(v) => { close(false); stop(v); }} busy={busy} />
          </div>
        )}
      </Menu>
      {confirmUI}
      {sharing && <Share view={sharing} toast={toast} onClose={() => setSharing(null)} />}
    </>
  );
}

const Small = ({ icon, label, ...rest }) => <button type="button" className="btn-ghost h-7 px-1.5" aria-label={label} title={label} {...rest}><Icon name={icon} /></button>;

const View = ({ view, by, onGo, children }) => (
  <li className="flex items-center gap-2">
    <a href={`#/${view.to}`} onClick={() => onGo()} className="min-w-0 flex-1 rounded-lg px-2 py-1.5 text-slate-200 hover:bg-ink-800">
      <span className="block truncate">{view.name}</span>
      {by && <span className="block truncate text-note text-slate-500">{by}</span>}
    </a>
    {children}
  </li>
);

/** What the others share with this person, and what this person shares. Asked for when the menu opens. */
function OfTheTeam({ mine, onGo, onKeep, onShare, onStop, busy }) {
  const { data } = useResource('team-views', api.teamViews, { interval: SAFETY_NET_MS });
  if (!data?.views.length) return null;
  return (
    <section className="mt-2 border-t border-ink-800 pt-1" aria-label={tr('Of the team')}>
      <MenuTitle>{tr('Of the team')}</MenuTitle>
      <ul>
        {data.views.map((v) => (
          <View key={v.id} view={v} onGo={onGo} by={v.mine ? tr('shared by you') : v.owner ? tr('shared by {name}', { name: v.owner }) : tr('shared by somebody who is no longer here')}>
            {!v.mine && !mine.some((m) => m.to === v.to) && <Small icon="pin" label={tr('Keep {name} among mine', { name: v.name })} onClick={() => onKeep(v)} />}
            {v.mine && <Small icon="users" label={tr('Change who sees {name}', { name: v.name })} onClick={() => onShare(v)} />}
            {v.mayChange && <Small icon="x" disabled={busy} label={tr('Stop sharing {name}', { name: v.name })} onClick={() => onStop(v)} />}
          </View>
        ))}
      </ul>
    </section>
  );
}

function Share({ view, toast, onClose }) {
  const res = useResource('team-views', api.teamViews, { interval: SAFETY_NET_MS });
  const [shared, setShared] = useState({ everyone: view.shared.everyone, roles: view.shared.roles, groups: view.shared.groups });
  const [busy, act] = useAction(toast);
  const send = async (e) => {
    e.preventDefault();
    if (!await act(() => api.shareView({ name: view.name, to: view.to, shared }), tr('The others find it among the views of the team'))) return;
    invalidateResource('team-views');
    onClose();
  };
  return (
    <Dialog wide title={tr('Share “{name}”', { name: view.name })} message={tr('The others open the same page with the same filters, and see in it what their role shows them.')} onClose={onClose}>
      <Resource {...res} rows={3} isEmpty={(d) => !d}>
        {({ mayShareWith }) => (
          <form className="mt-3 space-y-4" onSubmit={send}>
            <ShareWith shared={shared} mayShareWith={mayShareWith} onChange={setShared} />
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-ghost" onClick={onClose}>{tr('Cancel')}</button>
              <button type="submit" className="btn-primary" disabled={busy || !isShared(shared)}>{tr('Share')}</button>
            </div>
          </form>
        )}
      </Resource>
    </Dialog>
  );
}
