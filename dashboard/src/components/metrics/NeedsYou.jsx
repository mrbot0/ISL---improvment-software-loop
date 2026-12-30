import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { placeOf } from '../inbox/place.js';
import { Panel, num } from './parts.jsx';
import { Pill } from '../ui.jsx';

const LEVEL = { urgent: ['urgent', 'bad'], soon: ['soon', 'warn'], whenever: ['when you can', 'slate'] };

/** Second question: does it need me? The three most urgent things, and the way to the rest. */
export default function NeedsYou({ onNavigate }) {
  const res = useResource('inbox', api.inbox, { interval: SAFETY_NET_MS });
  const items = (res.data?.items || []).filter((i) => !i.later);
  const missing = res.data?.unavailable || [];
  const rest = items.length - 3;
  return (
    <Panel title={tr('Needs you')} level={2} rank={items.length ? 'main' : undefined} onOpen={items.length ? () => onNavigate?.('inbox') : null} openLabel={rest > 0 ? tr('See all {n}', { n: num(items.length) }) : tr('Open')}>
      {/* "Nothing is waiting" is a promise: it is not made when part of the list could not be read. */}
      {missing.length > 0 && <p role="alert" className="mb-2 text-body text-warn">{tr('This list is incomplete. Could not read: {what}.', { what: missing.join(', ') })}</p>}
      <Resource {...res} rows={2} isEmpty={() => false}>
        {() => (!items.length ? (
          !missing.length && <p className="flex items-center gap-2 text-body text-good"><Icon name="check" /> {tr('Nothing is waiting for you')}</p>
        ) : (
          <ul className="divide-y divide-ink-800">
            {items.slice(0, 3).map((item) => {
              const [label, accent] = LEVEL[item.level] || LEVEL.whenever;
              return (
                <li key={item.id}>
                  <button type="button" onClick={() => onNavigate?.(item.kind === 'access' ? 'inbox' : placeOf(item))} className="flex w-full items-start gap-3 py-2 text-left text-body text-slate-300 hover:text-white">
                    <Pill tone={accent} className="mt-0.5 shrink-0">{tr(label)}</Pill>
                    <span className="line-clamp-2 min-w-0 flex-1 break-words">{item.key ? tr(item.key, item.vars) : say(item.title)}</span>
                    <span className="mt-0.5 shrink-0 text-slate-500"><Icon name="chevron-right" /></span>
                  </button>
                </li>
              );
            })}
          </ul>
        ))}
      </Resource>
    </Panel>
  );
}
