import { useState } from 'react';
import { api } from '../api.js';
import { invalidateResource, useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import Board from '../components/boards/Board.jsx';
import EditBoard, { FIRST } from '../components/boards/EditBoard.jsx';
import Wall, { PACES } from '../components/boards/Wall.jsx';
import Icon from '../components/Icon.jsx';
import More from '../components/More.jsx';
import Period from '../components/Period.jsx';
import { Resource } from '../components/Resource.jsx';
import { useAction } from '../components/rules/hooks.js';
import { useConfirm } from '../components/ConfirmDialog.jsx';
import { PageHeader, Pill } from '../components/ui.jsx';
import { copyLink } from '../components/CopyLink.jsx';
import { NOBODY_ELSE } from '../components/ShareWith.jsx';
import { useFilter } from '../filters.js';
import { t as tr } from '../i18n.js';


/**
 * The dashboards one has put together, and the ones that others share. Which one is open is in the address, so it can be
 * sent, kept among the favourites, or left open on a monitor (`?board=…&wall=1&every=60`).
 */
export default function Boards({ context, online, toast }) {
  const res = useResource('boards', api.boards, { interval: SAFETY_NET_MS });
  const [editing, setEditing] = useState(null); // the one being written: a new one has no id
  const [busy, act] = useAction(toast);
  const [wanted, setWanted] = useFilter('board', '');
  const [wall, setWall] = useFilter('wall', false);
  const [every, setEvery] = useFilter('every', 0);
  const [confirm, confirmUI] = useConfirm();
  const boards = res.data?.boards ?? [];
  const board = boards.find((b) => b.id === wanted) ?? boards[0];
  const create = () => setEditing(FIRST);

  const save = async (next) => {
    const saved = await act(() => (editing.id ? api.saveBoard(editing.id, { ...next, updatedAt: editing.updatedAt }) : api.createBoard(next)), tr('Dashboard saved'));
    invalidateResource('boards'); // also when it was refused: somebody else has changed it
    if (saved) { setEditing(null); setWanted(saved.id); }
  };
  const remove = async () => {
    if (!(await confirm({ title: tr('Delete "{name}"?', { name: board.name }), message: board.shared.everyone || board.shared.roles.length || board.shared.groups.length ? tr('It goes away for everybody who sees it. The figures stay where they are.') : tr('Only the dashboard goes away. The figures stay where they are.'), confirmLabel: tr('Delete') }))) return;
    if (await act(() => api.deleteBoard(board.id), tr('Dashboard deleted'))) { setWanted(''); invalidateResource('boards'); }
  };

  return (
    <div className="page">
      <PageHeader title={tr('Dashboards')} subtitle={tr('Pages you put together with the figures you follow. Keep them for yourself, share them, or leave one on a monitor.')}>
        {board && !editing && <Period />}
        {boards.length > 0 && !editing && <button type="button" data-key="n" className="btn-ghost" onClick={create}><Icon name="plus" /> {tr('New dashboard')}</button>}
      </PageHeader>
      {editing && <EditBoard key={editing.id ?? 'new'} start={editing} mayShareWith={res.data.mayShareWith} busy={busy} onSave={save} onClose={() => setEditing(null)} />}
      {!editing && (
        <Resource {...res} shape="page" isEmpty={(d) => !d?.boards?.length} emptyIcon="chart" emptyTitle={tr('No dashboard yet')} emptyHint={tr('Choose the panels you want beside each other: health, costs, projects, what waits for you.')} emptyAction={{ label: tr('New dashboard'), onClick: create }}>
          {() => (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex min-w-0 items-center gap-2 text-body text-slate-400"><span className="sr-only">{tr('Dashboard')}</span>
                  <select className="input w-auto max-w-full py-1.5 font-medium" value={board.id} onChange={(e) => setWanted(e.target.value)}>
                    {boards.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </select>
                </label>
                <SharedWith b={board} />
                <span className="flex-1" />
                <button type="button" className="btn-ghost" onClick={() => { setWanted(board.id); setWall(true); }}><Icon name="screen" /> {tr('Full screen')}</button>
                <More of={board.name} actions={[
                  board.mayChange && { label: tr('Change the dashboard'), icon: 'edit', onClick: () => setEditing(board) },
                  { label: tr('Make a copy of my own'), icon: 'copy', onClick: () => setEditing({ name: tr('{name}, copy', { name: board.name }), panels: board.panels, shared: NOBODY_ELSE }) },
                  { label: tr('Copy the link'), icon: 'link', onClick: () => copyLink(`boards?board=${board.id}`, toast) },
                  board.mayChange && { label: tr('Delete'), icon: 'trash', danger: true, disabled: busy, onClick: remove },
                ]} />
              </div>
              <Board key={board.id} panels={board.panels} context={context} />
            </>
          )}
        </Resource>
      )}
      {wall && board && !editing && <Wall boards={boards} start={board.id} every={PACES.includes(every) ? every : 0} onEvery={setEvery} onBoard={setWanted} context={context} online={online} onClose={() => setWall(false)} />}
      {confirmUI}
    </div>
  );
}

/** Who else sees it, in a few words: to whoever may change it all of them, to the others whose it is. */
function SharedWith({ b }) {
  if (!b.mine && !b.mayChange) return <span className="text-note text-slate-500">{b.owner ? tr('made by {name}', { name: b.owner }) : tr('made by somebody who is no longer here')}</span>;
  const names = [...(b.shared.roleNames ?? []), ...(b.shared.groupNames ?? [])];
  return <Pill icon={b.shared.everyone || names.length ? 'users' : 'lock'}>{b.shared.everyone ? tr('everybody sees it') : names.length ? tr('seen by: {names}', { names: names.join(', ') }) : tr('only you see it')}</Pill>;
}
