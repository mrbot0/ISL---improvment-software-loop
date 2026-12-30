import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { useFocusTrap } from '../../useFocusTrap.js';
import CopyLink from '../CopyLink.jsx';
import DiffViewer from '../DiffViewer.jsx';
import { useLineComments } from '../lineComments.js';
import { SendComments } from '../LineComments.jsx';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { t as tr } from '../../i18n.js';

/** One landed change, over the page: how the agent went about it, and the diff. */
export default function CommitDrawer({ steps, commit, onClose }) {
  const trapRef = useFocusTrap(true, onClose);
  const comments = useLineComments(`run:${commit.id}`);
  const res = useResource(`commit:${commit.id}`, () => api.commitDetail(commit.id));
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60" onClick={onClose}>
      <div
        ref={trapRef}
        role="dialog"
        aria-modal="true"
        aria-label={commit.title || tr('Change from run #{id}', { id: commit.id })}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-3xl flex-col border-l border-ink-700 bg-ink-900 shadow-2xl"
      >
        <div className="flex items-center gap-2 border-b border-ink-800 px-4 py-3">
          <code className="font-mono text-note text-slate-500">{commit.sha?.slice(0, 8)}</code>
          <h2 className="min-w-0 flex-1 truncate text-lead font-semibold text-slate-200">{commit.title || tr('Change from run #{id}', { id: commit.id })}</h2>
          <CopyLink to={`summary?commit=${commit.id}`} />
          {steps}
          <button type="button" onClick={onClose} className="btn-ghost" aria-label={tr('Close')}><Icon name="x" /></button>
        </div>
        <Resource {...res} rows={8}>
          {(d) => (
            <>
              {d.plan?.approach && (
                <div className="border-b border-ink-800 px-4 py-3">
                  <h3 className="text-note text-slate-500">{tr('How it was done')}</h3>
                  <p className="mt-0.5 text-body leading-relaxed text-slate-300">{d.plan.approach}</p>
                </div>
              )}
              <div className="min-h-0 flex-1"><DiffViewer diff={d.diff} comments={comments} /></div>
              <SendComments comments={comments} about={commit.title || `Run #${commit.id}`} />
            </>
          )}
        </Resource>
      </div>
    </div>
  );
}
