import { useState } from 'react';
import { api } from '../../api.js';
import { invalidateResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import { takePrefs, usePref } from '../../prefs.js';
import Dialog from '../Dialog.jsx';
import { useAction, useDraft, useRights } from '../rules/hooks.js';
import { Check, Field, Panel, SaveButton, State } from '../rules/parts.jsx';
import { Spinner } from '../ui.jsx';
import { dueWords } from './dueWords.js';

const TIMES = [[24, '1 working day'], [48, '2 working days'], [72, '3 working days'], [120, '5 working days']];
const Times = ({ value }) => (
  <>
    {TIMES.map(([h, label]) => <option key={h} value={h}>{tr(label)}</option>)}
    {!TIMES.some(([h]) => h === value) && <option value={value}>{tr('{n} hours', { n: value })}</option>}
  </>
);

/** Who is expected to decide on one change, and handing it to somebody else. It never keeps the others out. */
export function GivenTo({ item, duty, user, toast }) {
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState('');
  const [hours, setHours] = useState(duty?.hours ?? 48);
  const [busy, act] = useAction(toast);
  const able = (duty?.people || []).filter((p) => item.couldDecide?.includes(p.id) && p.id !== item.assignedTo);
  const mine = item.assignedTo && item.assignedTo === user?.id;
  if (!item.assignedTo && !able.length) return null;
  const give = async (body) => {
    if (await act(() => api.giveReview(item.id, body))) setOpen(false);
    invalidateResource('review:*');
  };
  return (
    <div className="space-y-2 text-body">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-slate-300">
        <span>
          {!item.assignedTo ? tr('Given to nobody: whoever can decide may take it.')
            : mine ? tr('It was given to you.') : tr('It was given to {name}.', { name: item.assignedName || tr('somebody who is no longer here') })}
          {item.assignedTo && item.dueAt && <> <span className={item.dueAt <= Date.now() ? 'text-bad' : 'text-slate-500'}>{tr('To decide: {when}', { when: dueWords(item.dueAt) })}</span></>}
        </span>
        {!open && !item.assignedTo && able.some((p) => p.id === user?.id) && <button type="button" className="btn-ghost" disabled={busy} onClick={() => give({ to: user.id })}>{busy && <Spinner />} {tr('Take it')}</button>}
        {able.length > 0 && <button type="button" className="btn-ghost" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? tr('Cancel') : item.assignedTo ? tr('Hand it over') : tr('Give it to somebody')}</button>}
        {item.assignedTo && item.couldDecide && <button type="button" className="btn-ghost" disabled={busy} onClick={() => give({ to: null })}>{tr('Leave it to everybody')}</button>}
      </p>
      {open && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); give({ to, hours: Number(hours) }); }}>
          <Field label={tr('Who decides')} className="min-w-0 flex-1 basis-44">
            <select className="input" value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="" disabled>{tr('Choose')}</option>
              {able.map((p) => <option key={p.id} value={p.id}>{p.id === user?.id ? tr('{name} (you)', { name: p.name }) : p.away ? tr('{name} (away now)', { name: p.name }) : p.name}</option>)}
            </select>
          </Field>
          <Field label={tr('Time to decide')} className="basis-40">
            <select className="input" value={hours} onChange={(e) => setHours(e.target.value)}><Times value={duty?.hours} /></select>
          </Field>
          <button type="submit" className="btn-primary" disabled={busy || !to}>{busy && <Spinner />}{tr('Give it')}</button>
        </form>
      )}
    </div>
  );
}

/** The same for many changes at once: only who can decide all of them is in the list. */
export function GiveTogether({ items, duty, user, onClose, onGive }) {
  const [to, setTo] = useState('');
  const [hours, setHours] = useState(duty?.hours ?? 48);
  const [busy, setBusy] = useState(false);
  const able = (duty?.people || []).filter((p) => items.every((i) => i.couldDecide?.includes(p.id)));
  const nameOf = (p) => (p.id === user?.id ? tr('{name} (you)', { name: p.name }) : p.away ? tr('{name} (away now)', { name: p.name }) : p.name);
  return (
    <Dialog wide title={items.length === 1 ? tr('Give 1 change to somebody') : tr('Give {n} changes to somebody', { n: items.length })} onClose={onClose}>
      {!able.length ? (
        <>
          <p className="mt-2 text-body text-slate-400">{tr('Nobody can decide all of these. Select fewer: who started a change cannot decide it.')}</p>
          <div className="mt-4 flex justify-end"><button type="button" className="btn-ghost" onClick={onClose}>{tr('Close')}</button></div>
        </>
      ) : (
        <form className="mt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); setBusy(true); onGive({ to, hours: Number(hours) }, able.find((p) => p.id === to).name); }}>
          <Field label={tr('Who decides')}>
            <select data-autofocus className="input" value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="" disabled>{tr('Choose')}</option>
              {able.map((p) => <option key={p.id} value={p.id}>{nameOf(p)}</option>)}
            </select>
          </Field>
          <Field label={tr('Time to decide')}><select className="input" value={hours} onChange={(e) => setHours(e.target.value)}><Times value={duty?.hours} /></select></Field>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={onClose}>{tr('Cancel')}</button>
            <button type="submit" className="btn-primary" disabled={busy || !to}>{busy && <Spinner />}{tr('Give it')}</button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

/** Whether every change that waits is given to somebody by itself, and how long they have. */
export function DutySettings({ duty, toast }) {
  const { can } = useRights();
  const mayWrite = can('governance.write');
  const form = useDraft({ automatic: duty.automatic, hours: duty.hours });
  const [busy, act] = useAction(toast);
  const save = async () => {
    const answer = await act(() => api.setReviewDuty(form.value), tr('Saved'));
    if (answer) { form.replace(answer); invalidateResource('review:*'); }
  };
  return (
    <Panel title={tr('Who gets the changes to review')} subtitle={tr('A change that waits for somebody waits for nobody. Given to one person it has a name and a day. Everybody else who can decide still can.')}>
      <Check label={tr('Give every new change to somebody')} hint={tr('To whoever has the fewest, never to who made it and never to who is away.')} checked={form.value.automatic} disabled={!mayWrite} onChange={(automatic) => form.set({ automatic })} />
      <Field label={tr('Time to decide')} hint={tr('Saturday and Sunday do not count. When it is over, the change goes to the substitute, or to the next person.')} className="max-w-xs">
        <select className="input" value={form.value.hours} disabled={!mayWrite} onChange={(e) => form.set({ hours: Number(e.target.value) })}><Times value={duty.hours} /></select>
      </Field>
      {mayWrite && <SaveButton busy={busy} dirty={form.dirty} onUndo={form.undo} onClick={save} />}
    </Panel>
  );
}

const pad = (n) => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

/** When this person is not there, and who decides in their place. It holds in every project. */
export function Away({ people, user, toast }) {
  const [saved] = usePref('away', null);
  const form = useDraft({ from: saved?.from ?? '', until: saved?.until ?? '', substitute: saved?.substitute ?? '' });
  const [busy, act] = useAction(toast);
  const { from, until, substitute } = form.value;
  const half = !from !== !until;
  const backwards = !!from && !!until && until < from;
  const away = saved?.from && saved?.until && saved.from <= today() && today() <= saved.until;
  const others = people.filter((p) => p.id !== user?.id);
  const store = async (value) => {
    if (!(await act(() => api.savePreferences({ away: value }), tr('Saved')))) return;
    takePrefs({ away: value });
    form.replace(null);
    invalidateResource('review:*');
  };
  const save = (e) => { e.preventDefault(); store(from || substitute ? { from: from || null, until: until || null, substitute: substitute || null } : null); };
  return (
    <Panel
      title={tr('When you are away')}
      subtitle={tr('In those days no review is given to you, and the ones you have go to your substitute. Your substitute also gets the ones you do not decide in time. It holds in all your projects.')}
      state={away ? <State>{tr('you are away')}</State> : null}
    >
      <form className="space-y-3" onSubmit={save}>
        <div className="flex flex-wrap items-end gap-3">
          <Field label={tr('First day away')} className="basis-40"><input type="date" className="input" value={from} onChange={(e) => form.set({ from: e.target.value })} /></Field>
          <Field label={tr('Last day away')} className="basis-40"><input type="date" className="input" min={from || undefined} value={until} onChange={(e) => form.set({ until: e.target.value })} /></Field>
          <Field label={tr('Your substitute')} className="min-w-0 flex-1 basis-48">
            <select className="input" value={substitute} onChange={(e) => form.set({ substitute: e.target.value })}>
              <option value="">{tr('Nobody')}</option>
              {others.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              {substitute && !others.some((p) => p.id === substitute) && <option value={substitute}>{tr('Somebody who cannot decide in this project')}</option>}
            </select>
          </Field>
        </div>
        {half && <p role="alert" className="text-body text-warn">{tr('Write both the first and the last day.')}</p>}
        {backwards && <p role="alert" className="text-body text-warn">{tr('The last day comes before the first.')}</p>}
        <div className="flex flex-wrap gap-2">
          <SaveButton busy={busy} dirty={form.dirty} onUndo={form.undo} disabled={half || backwards} />
          {saved?.from && <button type="button" className="btn-ghost" disabled={busy} onClick={() => store(saved.substitute ? { from: null, until: null, substitute: saved.substitute } : null)}>{tr('I am back')}</button>}
        </div>
      </form>
    </Panel>
  );
}
