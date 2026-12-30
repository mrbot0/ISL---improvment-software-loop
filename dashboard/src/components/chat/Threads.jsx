import { useState } from 'react';
import { api } from '../../api.js';
import { invalidateResource, useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { useToast } from '../Toast.jsx';
import { Ago } from '../ui.jsx';

export const threadTitle = (t) => (t.shared ? tr('Before each person had their own') : t.title);

/** The conversations of this person, newest first. The search looks in the titles and in everything that was said. */
export default function Threads({ current, onOpen, onGone }) {
  const [find, setFind] = useState('');
  const [renaming, setRenaming] = useState(null); // { id, title }
  const toast = useToast();
  const q = find.trim();
  const res = useResource(`chat-threads:${q}`, () => api.chatThreads(q), { keep: true });
  const failed = (e) => toast?.(e.message, { type: 'error' });
  const again = () => invalidateResource('chat-threads:*');

  const rename = async (e) => {
    e.preventDefault();
    const title = renaming.title.trim();
    setRenaming(null);
    if (title) await api.renameChat(renaming.id, title).then(again, failed);
  };
  const remove = async (t) => {
    try {
      const { undo } = await api.deleteChat(t.id);
      again();
      onGone(t.id);
      toast?.(tr('Conversation deleted: "{title}"', { title: threadTitle(t) }), { type: 'success', undo: undo ? () => api.undo(undo).then(again) : null });
    } catch (err) { failed(err); }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="p-3"><input type="search" className="input py-1.5 text-body" value={find} onChange={(e) => setFind(e.target.value)} aria-label={tr('Search in the conversations')} placeholder={tr('Search in the conversations')} /></div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        <Resource {...res} rows={4} isEmpty={(d) => !d?.length} emptyIcon="chat" emptyTitle={q ? tr('No conversation has these words') : tr('No conversation yet')} emptyHint={q ? tr('Try with fewer words, or with others.') : tr('What you ask and what is answered stays here, to be found again.')}>
          {(list) => (
            <ul className="space-y-1">
              {list.map((t) => (
                <li key={t.id} className={`flex items-center gap-1 rounded-lg px-1 ${t.id === current ? 'bg-ink-800' : 'hover:bg-ink-900'}`}>
                  {renaming?.id === t.id ? (
                    <form onSubmit={rename} className="flex flex-1 items-center gap-1 py-1">
                      <input autoFocus className="input py-1 text-body" maxLength={70} value={renaming.title} aria-label={tr('Title of the conversation')} onChange={(e) => setRenaming({ ...renaming, title: e.target.value })} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setRenaming(null); } }} />
                      <button type="submit" className="btn-ghost h-8 px-2" aria-label={tr('Save the title')}><Icon name="check" /></button>
                    </form>
                  ) : (
                    <>
                      <button type="button" onClick={() => onOpen(t.id)} aria-current={t.id === current || undefined} className="min-w-0 flex-1 px-1.5 py-2 text-left">
                        <span className="block truncate text-body text-slate-200">{threadTitle(t)}</span>
                        <span className="block text-note text-slate-500"><Ago ts={t.updatedAt} /> · {t.messages === 1 ? tr('1 message') : tr('{n} messages', { n: t.messages })}</span>
                      </button>
                      {!t.shared && <button type="button" onClick={() => setRenaming({ id: t.id, title: t.title })} className="btn-ghost h-8 border-transparent px-2" aria-label={tr('Change the title of "{title}"', { title: t.title })}><Icon name="edit" /></button>}
                      <button type="button" onClick={() => remove(t)} className="btn-ghost h-8 border-transparent px-2" aria-label={tr('Delete "{title}"', { title: threadTitle(t) })}><Icon name="trash" /></button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Resource>
      </div>
    </div>
  );
}
