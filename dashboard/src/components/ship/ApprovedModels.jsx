import { api } from '../../api.js';
import { invalidateResource, useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { useToast } from '../Toast.jsx';
import { useDraft } from '../rules/hooks.js';
import { Check, Field, Panel, SaveButton, State } from '../rules/parts.jsx';
import { approvedBy, tidy } from './modelNames.js';
import { useAction } from './useAction.js';

const USES = { default: 'Default model', chat: 'Alfred, your assistant', embed: 'Search by meaning', implement: 'Implement', review: 'Review', security: 'Security', plan: 'Plan', research: 'Research' };
const usesOf = (uses) => uses.map((u) => (USES[u] ? tr(USES[u]) : u)).join(', ');
const linesOf = (text) => [...new Set(text.split('\n').map((s) => s.trim()).filter(Boolean))];

/** The models the agents may use, the same for all. One that is not here is refused, whoever chose it and wherever. */
export default function ApprovedModels() {
  const res = useResource('admin:approved-models', api.approvedModels);
  return (
    <Panel
      title={tr('Approved models')}
      subtitle={tr('Which models may be used, in every project and by every agent. Where the code may be sent is another choice, in the rules of each project.')}
      state={res.data && (res.data.on ? <State ok>{tr('only the ones in the list')}</State> : <span className="text-body text-slate-500">{tr('all of them')}</span>)}
    >
      <Resource {...res} rows={4}>{(d) => <Form data={d} onSaved={res.refetch} />}</Resource>
    </Panel>
  );
}

function Form({ data, onSaved }) {
  const form = useDraft({ on: data.on, text: data.models.join('\n') });
  const [busy, run] = useAction();
  const [confirm, confirmUI] = useConfirm();
  const toast = useToast();
  const { on, text } = form.value;
  const list = linesOf(text);
  const approved = approvedBy(list);
  const outside = data.inUse.filter((m) => !approved(m.model));
  const toAdd = [...new Map([...data.inUse.map((m) => m.model), ...data.known].map((m) => [tidy(m), m])).values()].filter((m) => !approved(m));
  const save = async (e) => {
    e.preventDefault();
    if (on && outside.length && !(await confirm({
      title: tr('Leave out models that are in use?'),
      message: tr('Not in the list: {models}. The runs that need them stop until another model is chosen or these are approved.', { models: outside.map((m) => m.model).join(', ') }),
      confirmLabel: tr('Leave them out'),
    }))) return;
    const answer = await run('models', () => api.saveApprovedModels({ on, models: list }));
    if (!answer) return;
    form.replace({ on: answer.on, text: answer.models.join('\n') });
    toast(tr('Saved'), { type: 'success' });
    onSaved();
    invalidateResource('models*');
  };
  return (
    <form className="space-y-3" onSubmit={save}>
      {confirmUI}
      <Check label={tr('Use only the models in this list')} hint={tr('While this is off the list is kept, but every model can be used.')} checked={on} onChange={(v) => form.set({ on: v })} />
      <Field label={tr('Models, one per line')} hint={tr('An asterisk stands for anything: qwen3-coder:* is every size of that model.')}>
        <textarea className="input font-mono" rows={5} value={text} spellCheck={false} onChange={(e) => form.set({ text: e.target.value })} />
      </Field>
      {toAdd.length > 0 && (
        <div role="group" aria-label={tr('Models to add')} className="flex flex-wrap gap-2">
          {toAdd.slice(0, 20).map((m) => <button key={m} type="button" className="max-w-full truncate rounded border border-ink-700 px-2 py-0.5 font-mono text-note text-slate-400 hover:text-slate-200" onClick={() => form.set({ text: [...list, m].join('\n') })}>+ {m}</button>)}
        </div>
      )}
      <div>
        <h4 className="text-note font-medium text-slate-400">{tr('In use now')}</h4>
        <ul className="mt-1 space-y-1">
          {data.inUse.map((m) => {
            const good = !on || approved(m.model);
            return (
              <li key={m.model} className="flex flex-wrap items-baseline gap-x-2 text-body">
                <span className={good ? 'text-good' : 'text-warn'}><Icon name={good ? 'check' : 'alert'} label={good ? tr('approved') : tr('not in the list')} /></span>
                <span className="break-all font-mono text-slate-300">{m.model}</span>
                <span className="text-note text-slate-500">{usesOf(m.uses)}</span>
              </li>
            );
          })}
          {!data.inUse.length && <li className="text-body text-slate-500">{tr('No model is chosen yet.')}</li>}
        </ul>
      </div>
      <SaveButton busy={!!busy} dirty={form.dirty} about="rules:company" parts={['models']} onUndo={form.undo} disabled={on && !list.length} />
    </form>
  );
}
