import { t as tr } from '../../i18n.js';

/**
 * A refresh that failed over data already on screen. `Resource` replaces the content with the error; where
 * a person may be in the middle of something, the content stays and this says that it may be old.
 */
export default function Stale({ error, refetch }) {
  if (!error) return null;
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-900/50 bg-amber-950/30 px-3 py-2 text-[12px] text-amber-300">
      <span className="min-w-0 flex-1">{tr('Could not refresh, so what you see may be old: {why}', { why: error.message })}</span>
      <button type="button" onClick={refetch} className="btn-ghost">{tr('Retry')}</button>
    </div>
  );
}
