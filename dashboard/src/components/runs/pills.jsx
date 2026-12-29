import { ITER_STATUS, Pill } from '../ui.jsx';
import { accentRgb } from '../charts.jsx';
import { t as tr } from '../../i18n.js';
import { runStatus } from './states.js';

/* The words for the states of a proposal and of a review. English here, translated when drawn. */

const QUIET = 'quiet';

export const PROPOSAL_STATUS = {
  verifying: { label: 'being checked', tone: 'info' },
  verified: { label: 'checks passed', tone: 'good' },
  failed: { label: 'checks failed', tone: 'bad' },
  approved: { label: 'approved', tone: 'good' },
  applied: { label: 'landed', tone: 'good' },
  apply_failed: { label: 'could not be applied', tone: 'bad' },
  rejected: { label: 'rejected', tone: 'quiet' },
  stale: { label: 'no longer applies', tone: 'warn' },
  idea: { label: 'idea', tone: 'info' },
};

export const SEVERITY = {
  critical: { label: 'critical severity', tone: 'bad' },
  high: { label: 'high severity', tone: 'bad' },
  medium: { label: 'medium severity', tone: 'warn' },
  low: { label: 'low severity', tone: 'quiet' },
};

export const RISK = {
  high: { label: 'high risk', tone: 'bad' },
  medium: { label: 'medium risk', tone: 'warn' },
  low: { label: 'low risk', tone: 'quiet' },
};

export const TRUST = {
  proven: { label: 'proven agent', what: 'Its changes wait only when they touch delicate code, or code a lot depends on', tone: 'good' },
  trusted: { label: 'trusted agent', what: 'Its changes wait also when they are big, or other files depend on them', tone: 'info' },
  probation: { label: 'agent on trial', what: 'All its changes wait for you', tone: 'quiet' },
};

export const REVIEW_STATUS = {
  pending: { label: 'waiting', tone: 'warn' },
  approved: { label: 'approved', tone: 'good' },
  rejected: { label: 'rejected', tone: 'bad' },
  auto: { label: 'approved automatically', tone: 'quiet' },
};

/** A state from one of the tables above. One that is not there is shown by its own name, not hidden. */
export const Tag = ({ of, is }) => (is == null ? null : (
  <Pill tone={of[is]?.tone || QUIET}>
    {of[is] ? tr(of[is].label) : String(is).replaceAll('_', ' ')}
  </Pill>
));

export const RunStatus = ({ status }) => <Pill tone={ITER_STATUS[status] || QUIET}>{runStatus(status)}</Pill>;

export const scoreTone = (s) => (s == null ? 'slate' : s >= 80 ? 'good' : s >= 60 ? 'warn' : 'bad');
export const Score = ({ value, className = '' }) => (value == null ? null : (
  <span className={`font-mono text-body font-bold ${className}`} style={{ color: accentRgb(scoreTone(value)) }} title={tr('Score')}>{value}</span>
));
