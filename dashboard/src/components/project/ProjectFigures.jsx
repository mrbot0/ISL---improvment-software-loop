import { t as tr } from '../../i18n.js';
import { TONE_TEXT, num, tone } from '../metrics/parts.jsx';
import { Ago, filled } from '../ui.jsx';

const ENDED = { committed: 'its change was kept', promoted: 'its change was kept', rolled_back: 'its change was undone', rejected: 'its change was refused', error: 'it broke half way', empty: 'it found nothing to change', interrupted: 'it was interrupted', running: 'it was interrupted' };

/** How a project is doing, in one line of figures. What is not known is left out: it is not a zero. */
export default function ProjectFigures({ f }) {
  if (!f) return null;
  if (!f.started) return <p className="mt-2 text-body text-slate-500">{tr('Never opened yet: there is nothing to say about it.')}</p>;
  const moved = f.health != null && f.healthBefore != null ? f.health - f.healthBefore : 0;
  const waiting = [
    f.reviews > 0 && (f.reviews === 1 ? tr('1 change to review') : tr('{n} changes to review', { n: num(f.reviews) })),
    f.questions > 0 && (f.questions === 1 ? tr('1 question to answer') : tr('{n} questions to answer', { n: num(f.questions) })),
    f.warnings > 0 && (f.warnings === 1 ? tr('1 manager needs attention') : tr('{n} managers need attention', { n: num(f.warnings) })),
  ].filter(Boolean);
  return (
    <dl className="mt-2 flex flex-wrap gap-x-6 gap-y-2 text-body">
      {f.health != null && (
        <Fact label={tr('Health')}>
          <span className={`tabular-nums ${TONE_TEXT[tone(f.health)]}`}>{f.health}</span><span className="text-slate-500">/100</span>
          {moved !== 0 && <span className="text-slate-500"> ({moved > 0 ? tr('{n} more than a month ago', { n: moved }) : tr('{n} less than a month ago', { n: -moved })})</span>}
        </Fact>
      )}
      {f.runs && <Fact label={tr('In the last 7 days')}>{f.runs.total === 0 ? tr('no runs') : tr('{landed} of {total} runs kept their changes', { landed: f.runs.landed, total: f.runs.total })}</Fact>}
      <Fact label={tr('Now')}>
        {f.working ? <span className="text-info">{tr('working')}</span> : f.last ? filled(tr('last run {time}: {how}'), { time: <Ago ts={f.last.at} />, how: tr(ENDED[f.last.status] || 'it ended') }) : tr('no run yet')}
      </Fact>
      {f.backlog != null && <Fact label={tr('Still to do')}>{f.backlog === 1 ? tr('1 entry') : tr('{n} entries', { n: num(f.backlog) })}</Fact>}
      <Fact label={tr('Waiting for you')}>{waiting.length ? <span className="text-warn">{waiting.join(', ')}</span> : tr('nothing')}</Fact>
    </dl>
  );
}

const Fact = ({ label, children }) => <div className="min-w-0"><dt className="text-note text-slate-500">{label}</dt><dd className="text-slate-300">{children}</dd></div>;
