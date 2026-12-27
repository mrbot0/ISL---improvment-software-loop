import { accentRgb } from '../charts.jsx';
import { Spinner } from '../ui.jsx';
import Icon from '../Icon.jsx';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import { PHASES, phaseLabel, phaseWhat } from './phases.js';

const TONE = { ok: 'emerald', error: 'rose', running: 'sky', interrupted: 'amber' };

export default function PhaseStrip({ phases, live }) {
  const byName = Object.fromEntries((phases || []).map((p) => [p.phase, p]));
  return (
    <ol className="flex items-center gap-1 overflow-x-auto">
      {PHASES.map((name, i) => {
        const p = byName[name];
        // A step still "running" in a run that is over was cut short: it must not spin for ever.
        const status = p?.status === 'running' && !live ? 'interrupted' : p?.status;
        const tone = TONE[status] || 'slate';
        return (
          <li key={name} className="flex items-center gap-1">
            <div
              className="flex flex-col items-center rounded-md px-2 py-1"
              style={{ background: status ? accentRgb(tone, 0.09) : 'transparent', minWidth: 60 }}
              title={status === 'interrupted' ? tr('Cut short during this step') : say(p?.summary) || phaseWhat(name)}
            >
              <span className={`flex items-center gap-1 whitespace-nowrap text-[11px] font-medium ${status ? '' : 'text-slate-500'}`} style={status ? { color: accentRgb(tone) } : undefined}>
                {status === 'running' && <Spinner className="h-2.5 w-2.5" />}
                {status === 'interrupted' && <Icon name="pause" label={tr('interrupted')} />}
                {status === 'error' && <Icon name="x" label={tr('error')} />}
                {phaseLabel(name)}
              </span>
              {p?.score != null && <span className="text-[11px] text-slate-500">{p.score}</span>}
            </div>
            {i < PHASES.length - 1 && <span className="text-[11px] text-slate-600" aria-hidden="true">›</span>}
          </li>
        );
      })}
    </ol>
  );
}
