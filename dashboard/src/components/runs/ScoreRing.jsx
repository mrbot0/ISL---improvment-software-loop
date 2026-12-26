import { accentRgb } from '../charts.jsx';
import { t as tr } from '../../i18n.js';
import { scoreTone } from './pills.jsx';

/** One mark out of 100. A step that gave no mark shows a dash, never a zero. */
export function ScoreRing({ score, size = 52, label }) {
  const r = (size - 8) / 2;
  const around = 2 * Math.PI * r;
  const colour = accentRgb(scoreTone(score));
  return (
    <div className="flex flex-col items-center gap-1">
      <div className="relative grid place-items-center" style={{ width: size, height: size }}>
        <svg className="-rotate-90" width={size} height={size} aria-hidden="true">
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(var(--ink-800))" strokeWidth="4" />
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={colour} strokeWidth="4" strokeLinecap="round" strokeDasharray={`${around * ((score ?? 0) / 100)} ${around}`} />
        </svg>
        <span className="absolute text-xs font-bold" style={{ color: colour }}>{score ?? '—'}</span>
      </div>
      <span className="text-[11px] text-slate-500">{label}</span>
    </div>
  );
}

export function Scores({ scores }) {
  return (
    <div className="flex flex-wrap items-center justify-around gap-3 border-b border-ink-800 bg-ink-900/40 px-3 py-3">
      <ScoreRing score={scores.total} label={tr('Total')} size={62} />
      <ScoreRing score={scores.review} label={tr('Review')} />
      <ScoreRing score={scores.security} label={tr('Security')} />
      <ScoreRing score={scores.regression} label={tr('Regression')} />
      <ScoreRing score={scores.test} label={tr('Tests')} />
      <ScoreRing score={scores.workbench} label={tr('Boot check')} />
    </div>
  );
}
