import { ITER_STATUS } from '../ui.jsx';
import { accentRgb } from '../charts.jsx';
import { t as tr } from '../../i18n.js';
import { runStatus } from './states.js';

/* The words for the states of a proposal and of a review. English here, translated when drawn. */

const QUIET = 'bg-slate-500/15 text-slate-400';

export const PROPOSAL_STATUS = {
  verifying: { label: 'being checked', pill: 'bg-sky-500/15 text-sky-300' },
  verified: { label: 'checks passed', pill: 'bg-emerald-500/15 text-emerald-300' },
  failed: { label: 'checks failed', pill: 'bg-rose-500/15 text-rose-300' },
  approved: { label: 'approved', pill: 'bg-emerald-500/25 text-emerald-200' },
  applied: { label: 'landed', pill: 'bg-emerald-600/25 text-emerald-200' },
  apply_failed: { label: 'could not be applied', pill: 'bg-rose-600/25 text-rose-200' },
  rejected: { label: 'rejected', pill: QUIET },
  stale: { label: 'no longer applies', pill: 'bg-amber-500/15 text-amber-300' },
  idea: { label: 'idea', pill: 'bg-indigo-500/15 text-indigo-300' },
};

export const SEVERITY = {
  critical: { label: 'critical severity', pill: 'bg-rose-600/25 text-rose-200' },
  high: { label: 'high severity', pill: 'bg-orange-500/20 text-orange-300' },
  medium: { label: 'medium severity', pill: 'bg-amber-500/15 text-amber-300' },
  low: { label: 'low severity', pill: QUIET },
};

export const RISK = {
  high: { label: 'high risk', pill: 'bg-rose-500/15 text-rose-300' },
  medium: { label: 'medium risk', pill: 'bg-amber-500/15 text-amber-300' },
  low: { label: 'low risk', pill: QUIET },
};

export const TRUST = {
  proven: { label: 'proven agent', what: 'Its changes wait only when they touch delicate code, or code a lot depends on', pill: 'bg-emerald-500/15 text-emerald-300' },
  trusted: { label: 'trusted agent', what: 'Its changes wait also when they are big, or other files depend on them', pill: 'bg-sky-500/15 text-sky-300' },
  probation: { label: 'agent on trial', what: 'All its changes wait for you', pill: QUIET },
};

export const REVIEW_STATUS = {
  pending: { label: 'waiting', pill: 'bg-amber-500/15 text-amber-300' },
  approved: { label: 'approved', pill: 'bg-emerald-500/15 text-emerald-300' },
  rejected: { label: 'rejected', pill: 'bg-rose-500/15 text-rose-300' },
  auto: { label: 'approved automatically', pill: QUIET },
};

/** A state from one of the tables above. One that is not there is shown by its own name, not hidden. */
export const Tag = ({ of, is }) => (is == null ? null : (
  <span className={`pill ${of[is]?.pill || QUIET}`}>
    {of[is] ? tr(of[is].label) : String(is).replaceAll('_', ' ')}
  </span>
));

export const RunStatus = ({ status }) => <span className={`pill ${ITER_STATUS[status] || QUIET}`}>{runStatus(status)}</span>;

export const scoreTone = (s) => (s == null ? 'slate' : s >= 80 ? 'emerald' : s >= 60 ? 'amber' : 'rose');
export const Score = ({ value, className = '' }) => (value == null ? null : (
  <span className={`font-mono text-[12px] font-bold ${className}`} style={{ color: accentRgb(scoreTone(value)) }} title={tr('Score')}>{value}</span>
));
