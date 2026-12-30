import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { invalidateResource, useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import ScopeMix from '../components/fleet/ScopeMix.jsx';
import Switch from '../components/fleet/Switch.jsx';
import { Resource } from '../components/Resource.jsx';
import { PageHeader } from '../components/ui.jsx';
import { t as tr } from '../i18n.js';
import Edits from '../components/Edits.jsx';

/** What the operator wants the fleet to spend its time on. */
export default function Scope({ toast }) {
  const res = useResource('scope', api.scope, { interval: SAFETY_NET_MS });
  return (
    <div className="page">
      <Resource {...res} shape="page" rows={6}>{(d) => <Editor data={d} toast={toast} />}</Resource>
    </div>
  );
}

/** The scope as this page edits it, always written the same way so that two of them can be compared. */
const formOf = (scope, themes) => {
  const only = (values, keep = () => true) => Object.fromEntries(Object.keys(themes).filter((k) => values?.[k] != null && keep(values[k])).map((k) => [k, Number(values[k])]));
  return {
    focus: only(scope.focus),
    // 100% limits nothing, and was once how a limit was taken away: it is shown as no limit.
    caps: only(scope.caps, (v) => Number(v) < 100),
    directives: scope.directives || '',
    exclude: Object.keys(themes).filter((k) => scope.exclude?.includes(k)),
    research: scope.research || '',
    enforce: !!scope.enforce,
  };
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function Editor({ data, toast }) {
  const { themes } = data;
  const [saved, setSaved] = useState(() => formOf(data.scope, themes));
  const [form, setForm] = useState(saved);
  const [busy, setBusy] = useState(false);
  const change = (patch) => setForm((f) => formOf({ ...f, ...patch }, themes));
  const take = (scope) => { const next = formOf(scope, themes); setSaved(next); setForm(next); };
  const dirty = !same(form, saved);

  // Somebody else changed it: follow, unless there is something here that was not saved yet.
  const incoming = JSON.stringify(formOf(data.scope, themes));
  useEffect(() => { if (!dirty) take(JSON.parse(incoming)); }, [incoming]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async (fn, done, undo = null) => {
    setBusy(true);
    try {
      const { scope } = await fn();
      take(scope);
      invalidateResource('scope');
      toast?.(done, { type: 'success', undo });
    } catch (e) {
      toast?.(e.message, { type: 'error' });
    } finally {
      setBusy(false);
    }
  };
  const save = () => {
    // The server keeps the limits it is not told about: one that was removed is sent as null.
    const gone = Object.keys(data.scope.caps || {}).filter((k) => themes[k] && form.caps[k] == null);
    return send(() => api.setScope({ ...form, caps: { ...form.caps, ...Object.fromEntries(gone.map((k) => [k, null])) } }), tr('Saved: the next runs follow it'));
  };
  // Weights, limits, directions and research topics go back to how they were at the start, and can come back.
  const reset = () => {
    const before = saved;
    const none = Object.fromEntries(Object.keys(themes).map((k) => [k, null]));
    return send(() => api.resetScope(), tr('Back to the balanced mix'), async () => {
      const { scope } = await api.setScope({ ...before, caps: { ...none, ...before.caps } });
      take(scope);
      invalidateResource('scope');
    });
  };

  return (
    <div className="space-y-4" data-edits>
      <PageHeader title={tr('Scope')} subtitle={tr('You decide what the agents spend their time on: which kind of work, how much of it, and with which directions.')}>
        <button type="button" onClick={reset} disabled={busy} className="btn-ghost">{tr('Balanced mix')}</button>
        <button type="button" onClick={save} disabled={busy || !dirty} className="btn-primary">{tr('Save')}</button>
        <Edits dirty={dirty} about="rules:work" onUndo={() => setForm(saved)} />
      </PageHeader>

      <section className="card flex items-center gap-4 px-4 py-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-lead font-medium text-slate-200">{tr('The mix is a rule')}</h3>
          <p className="text-body text-slate-500">{form.enforce ? tr('The planner must respect this mix of work') : tr('Only a suggestion: the planner is free to ignore this mix')}</p>
        </div>
        <Switch checked={form.enforce} onChange={(enforce) => change({ enforce })} label={tr('The mix is a rule')} />
      </section>

      <ScopeMix form={form} themes={themes} actual={data.actual} onChange={change} />

      <div className="grid gap-3 lg:grid-cols-2">
        <Text title={tr('Directions for the agents')} hint={tr('Every agent reads this text before each run. Name the part you mean and the result you want.')} max={2000} value={form.directives} onChange={(directives) => change({ directives })} placeholder={tr('For example: the import must also work with very large files. Error messages must say what to do next.')} />
        <Text title={tr('What to look for online')} hint={tr('When ISL looks for ideas, it starts from here. If empty, it uses the directions.')} max={1000} value={form.research} onChange={(research) => change({ research })} placeholder={tr('For example: how similar tools explain errors, ways to speed up large imports.')} />
      </div>

      {data.brief && (
        <details className="card px-4 py-3 text-body">
          <summary className="cursor-pointer text-slate-400">{tr('The exact text the agents read')}</summary>
          <pre className="mt-3 max-h-56 overflow-auto whitespace-pre-wrap text-note leading-relaxed text-slate-300">{data.brief}</pre>
        </details>
      )}
    </div>
  );
}

const Text = ({ title, hint, value, max, placeholder, onChange }) => (
  <label className="card block p-4">
    <span className="block text-lead font-medium text-slate-200">{title}</span>
    <span className="mb-2 mt-0.5 block text-body leading-relaxed text-slate-500">{hint}</span>
    <textarea value={value} maxLength={max} rows={6} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="input resize-y text-body" />
  </label>
);
