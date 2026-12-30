import { t as tr } from '../../i18n.js';
import { Remedy } from '../Failure.jsx';

/**
 * A refresh that failed over data already on screen. `Resource` replaces the content with the error; where
 * a person may be in the middle of something, the content stays and this says that it may be old.
 */
export default function Stale({ error, refetch }) {
  if (!error) return null;
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-warn bg-warn-soft px-3 py-2 text-body text-warn">
      <span className="min-w-0 flex-1">{tr('Could not refresh, so what you see may be old: {why}', { why: error.message })}<Remedy error={error} /></span>
      <button type="button" onClick={refetch} className="btn-ghost">{tr('Retry')}</button>
    </div>
  );
}
