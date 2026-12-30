import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { Resource } from '../Resource.jsx';
import { t as tr } from '../../i18n.js';
import { useAction, useDraft } from './hooks.js';
import { Field, Panel, SaveButton, State } from './parts.jsx';

/** The brake: when the health of the code falls, the fleet stops applying changes by itself. */
export default function Autonomy({ toast, canWrite = true }) {
  const res = useResource('governance-autonomy', () => api.autonomy(), { interval: SAFETY_NET_MS });
  const form = useDraft(res.data && { guardDrop: res.data.guardDrop });
  const [busy, act] = useAction(toast);
  const slowed = res.data?.mode === 'stabilize';
  const save = async () => {
    const answer = await act(() => api.setAutonomy(form.value.guardDrop), tr('Saved'));
    if (answer) { form.replace({ guardDrop: answer.guardDrop }); res.refetch(); }
  };
  return (
    <Panel
      title={tr('Autonomy')}
      subtitle={tr('When the health of the code falls, the fleet stops applying changes by itself.')}
      state={res.data?.mode && <State ok={!slowed}>{slowed ? tr('slowed down') : tr('working normally')}</State>}
    >
      <Resource {...res} isEmpty={(d) => !d?.mode}>
        {(d) => {
          const below = Math.abs(d.drop);
          return (
            <>
              <p className="text-body leading-relaxed text-slate-300">
                {slowed
                  ? tr('Every change waits for a person and nothing is released by itself, until the health recovers.')
                  : tr('Agents that earned trust can apply their changes without waiting for you.')}
              </p>
              <p className="text-body leading-relaxed text-slate-500">
                {d.health == null
                  ? tr('The health of the code has not been measured yet, so this brake cannot act.')
                  : !below
                    ? tr('The health is {health}: the best of the recent measures.', { health: d.health })
                    : below === 1
                      ? tr('The health is {health}: 1 point below the recent best of {peak}.', { health: d.health, peak: d.peak })
                      : tr('The health is {health}: {n} points below the recent best of {peak}.', { health: d.health, n: below, peak: d.peak })}
              </p>
              <div className="flex flex-wrap items-end gap-3">
                <Field label={tr('Slow down after a drop of (points)')} hint={tr('From 1 to 25. A lower number makes the fleet more careful.')}>
                  <input type="number" min="1" max="25" className="input w-28" value={form.value.guardDrop} disabled={!canWrite} onChange={(e) => form.set({ guardDrop: e.target.value === '' ? '' : Number(e.target.value) })} />
                </Field>
                {canWrite && <SaveButton busy={busy} dirty={form.dirty} about="rules:autonomy" parts={['healthGuard']} onUndo={form.undo} disabled={!(form.value.guardDrop >= 1 && form.value.guardDrop <= 25)} onClick={save} />}
              </div>
            </>
          );
        }}
      </Resource>
    </Panel>
  );
}
