import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import { t as tr } from '../i18n.js';
import { MenuItem } from './Menu.jsx';

/** What does the work, and which work was asked of it: two choices that are easy to forget, each with the way to change it. */
export default function WorkingOn({ onGo }) {
  const { data: models } = useResource('models', api.models, { interval: SAFETY_NET_MS });
  const { data: scope } = useResource('scope', api.scope, { interval: SAFETY_NET_MS });
  const model = models?.effective?.default?.model;
  const [theme, share] = Object.entries(scope?.share ?? {}).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1])[0] ?? [];
  return (
    <>
      {model && <MenuItem icon="model" label={model.replace(/:latest$/, '')} hint={tr('The model that does the work')} onClick={() => onGo('models')} />}
      {theme && (
        <MenuItem
          icon="target" label={`${scope.themes?.[theme]?.label || theme} ${share}%`} onClick={() => onGo('scope')}
          hint={scope.scope?.enforce ? tr('The planner must respect this mix of work') : tr('Only a suggestion: the planner is free to ignore this mix')}
        />
      )}
    </>
  );
}
