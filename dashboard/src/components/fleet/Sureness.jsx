import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { t as tr } from '../../i18n.js';

/** How sure an agent says it is, next to how it went. Null until there is enough to compare. */
export function useSureness(agentId) {
  const { data } = useResource('calibration', api.calibration, { interval: SAFETY_NET_MS });
  const s = data?.agents?.find((a) => a.agentId === agentId);
  return s?.enough ? s : null;
}

const verdict = (gap) => (gap >= 15 ? tr('It is less right than it says.') : gap <= -15 ? tr('It is more right than it says.') : tr('What it says can be relied on.'));

export default function Sureness({ agentId }) {
  const s = useSureness(agentId);
  if (!s) return null;
  return (
    <p className={`text-[12px] leading-relaxed ${s.gap >= 15 ? 'text-amber-300' : 'text-slate-400'}`}>
      {tr('It says it is {said}% sure on average, and {happened}% of its last {n} proposals were accepted.', { said: s.said, happened: s.happened, n: s.decided })} {verdict(s.gap)}
    </p>
  );
}
