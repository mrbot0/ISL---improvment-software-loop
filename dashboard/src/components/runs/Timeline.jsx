import { accentRgb } from '../charts.jsx';
import { ago } from '../ui.jsx';
import Icon from '../Icon.jsx';
import { getLocale, t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';

/** An unusable timestamp shows nothing rather than "Invalid Date". */
const clock = (ts) => (Number(ts) > 0 ? new Date(Number(ts)).toLocaleTimeString(getLocale(), { hour12: false }) : '');

/** What happened, newest first. Clock times: during a run most lines are seconds apart, and "just now" on each one orders nothing. */
export default function Timeline({ steps }) {
  return (
    <ol className="relative space-y-3 border-l border-ink-700 pl-5">
      {steps.map(({ e, s, count }, i) => (
        <li key={e.id ?? `${e.ts}-${i}`} className="relative">
          <span className="absolute -left-[28px] grid h-4 w-4 place-items-center rounded-full text-[10px]" style={{ background: accentRgb(s.tint, 0.13), color: accentRgb(s.tint) }}>
            <Icon name={s.icon} />
          </span>
          <div className="flex items-baseline gap-2">
            <span className="min-w-0 break-words text-[12px] text-slate-200">{s.text}</span>
            {count > 1 && <span className="pill bg-ink-800 text-slate-400" title={tr('{n} of these in a row', { n: count })}>×{count}</span>}
            <time className="ml-auto shrink-0 font-mono text-[11px] tabular-nums text-slate-500" title={ago(e.ts)}>{clock(e.ts)}</time>
          </div>
          {s.sub && <div className="truncate text-[11px] text-slate-500" title={say(s.sub)}>{say(s.sub)}</div>}
        </li>
      ))}
    </ol>
  );
}
