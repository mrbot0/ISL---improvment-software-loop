import { accentRgb } from '../charts.jsx';
import { t as tr } from '../../i18n.js';
import { DraftForm, NumberField, numbers, useDraft } from './draft.jsx';
import { CHECKS } from './parts.jsx';

/**
 * How a run is judged: how much each check counts, and the two scores below which its changes are undone.
 *
 * A weight is worth what it is worth next to the others, so what is shown is the share of the score and
 * not the raw number: five sliders at 0.2 and five at 1 mean the same thing.
 */
export default function ScoreForm({ kpi, onSave, onDirty }) {
  const draft = useDraft(kpi);
  const weight = (id) => Number(draft.value(`weight.${id}`)) || 0;
  const sum = CHECKS.reduce((a, c) => a + weight(c.id), 0);
  const share = (id) => (sum ? Math.round((weight(id) / sum) * 100) : 0);
  // The newer name wins on the server when both are there.
  const reviewFloor = kpi && 'floor.review' in kpi ? 'floor.review' : 'review_floor';

  return (
    <DraftForm draft={draft} onDirty={onDirty} onSave={(changed) => onSave(numbers(changed))} saved={tr('Saved: it applies from the next run')}>
      <div className="space-y-4">
        {CHECKS.map((c) => (
          <label key={c.id} className="block">
            <span className="flex items-baseline justify-between gap-3 text-[12px]">
              <span className="font-medium text-slate-300">{tr(c.label)}</span>
              <span className="tabular-nums text-slate-300">{share(c.id)}%</span>
            </span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={weight(c.id)}
              onChange={(e) => draft.set(`weight.${c.id}`, e.target.value)}
              className="w-full"
              style={{ accentColor: accentRgb(c.accent) }}
              aria-label={tr(c.label)}
              aria-valuetext={tr('{n}% of the score', { n: share(c.id) })}
            />
            <span className="block text-[11px] text-slate-500">{tr(c.hint)}</span>
          </label>
        ))}
      </div>
      {!sum && <p role="alert" className="text-[12px] text-amber-300">{tr('With every check at zero no run gets a score.')}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <NumberField draft={draft} name="rollback_threshold" min={0} max={100} label={tr('Lowest total score')} hint={tr('Below this score, out of 100, the changes of the run are undone.')} />
        <NumberField draft={draft} name={reviewFloor} min={0} max={100} label={tr('Lowest review score')} hint={tr('Below this review score the changes are undone, however good the other checks are.')} />
      </div>
    </DraftForm>
  );
}
