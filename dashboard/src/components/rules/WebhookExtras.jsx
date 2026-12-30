import { useState } from 'react';
import { t as tr } from '../../i18n.js';
import { Ago, filled } from '../ui.jsx';
import { useDraft } from './hooks.js';
import { Field, SaveButton } from './parts.jsx';
import VaultHint, { keptHint } from '../VaultHint.jsx';
import { weekday, zone, zoneName } from '../../dates.js';

const INSIDE_EXAMPLE = 'chat.local, 192.168.1.20:8065';

/** Computers of this network that may be called. Everything else inside is refused, whoever asks. */
export function Inside({ hosts, busy, onSave }) {
  const [text, setText] = useState(hosts.join(', '));
  const list = text.split(/[\s,]+/).filter(Boolean);
  return (
    <form className="flex flex-wrap items-end gap-3 border-t border-ink-800 pt-3" onSubmit={(e) => { e.preventDefault(); onSave(list); }}>
      <Field label={tr('Computers of this network that ISL may call')} className="min-w-0 flex-1 basis-56" hint={tr('Without this, an address of this network is refused: otherwise whoever adds one could reach what is behind the firewall. Names or addresses, separated by commas.')}>
        <input className="input" value={text} placeholder={INSIDE_EXAMPLE} onChange={(e) => setText(e.target.value)} />
      </Field>
      <button type="submit" className="btn-ghost" disabled={busy || list.join() === hosts.join()}>{tr('Save')}</button>
    </form>
  );
}

const ENCRYPTION = { starttls: 'STARTTLS (587)', tls: 'TLS (465)', none: 'None: only inside this network' };

/** The server the emails are sent through. The password goes in and is never shown again. */
export function MailServer({ mail, busy, onSave }) {
  const { value, dirty, set, undo } = useDraft(mail);
  const [password, setPassword] = useState('');
  const text = (key, more = {}) => ({ className: 'input', value: value[key] ?? '', onChange: (e) => set({ [key]: e.target.value }), ...more });
  const submit = async (e) => {
    e.preventDefault();
    const { host, port, security, user, from } = value;
    if (await onSave({ host, port: Number(port), security, user, from, ...(password ? { password } : {}) })) setPassword('');
  };
  return (
    <details className="border-t border-ink-800 pt-3">
      <summary className="cursor-pointer text-body text-slate-300">{tr('Mail server')} <span className="text-slate-500">{mail.host || tr('not set up: no email leaves')}</span></summary>
      <form className="mt-3 space-y-3" onSubmit={submit}>
        <div className="flex flex-wrap gap-3">
          <Field label={tr('Server')} className="min-w-0 flex-1 basis-48"><input {...text('host', { placeholder: 'smtp.example.com' })} /></Field>
          <Field label={tr('Encryption')} className="basis-44">
            <select {...text('security')}>
              {Object.entries(ENCRYPTION).map(([id, label]) => <option key={id} value={id}>{tr(label)}</option>)}
            </select>
          </Field>
          <Field label={tr('Port')} className="basis-24"><input {...text('port', { type: 'number', min: 1, max: 65535 })} /></Field>
        </div>
        <div className="flex flex-wrap gap-3">
          <Field label={tr('Sent from')} className="min-w-0 flex-1 basis-48"><input {...text('from', { type: 'email', placeholder: 'isl@example.com' })} /></Field>
          <Field label={tr('User')} className="min-w-0 flex-1 basis-40"><input {...text('user', { autoComplete: 'off' })} /></Field>
          <Field label={tr('Password')} className="min-w-0 flex-1 basis-40" hint={mail.passwordInVault ? keptHint(true, mail.passwordInVault) : mail.hasPassword ? tr('There is one. If the server, the port or the user changes, write it again.') : null}>
            <input type="password" autoComplete="new-password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
        </div>
        <VaultHint />
        <SaveButton busy={busy} dirty={dirty || !!password} onUndo={() => { undo(); setPassword(''); }} />
      </form>
    </details>
  );
}

const DAYS = [1, 2, 3, 4, 5, 6, 0];

/** When the summary leaves by itself. The hour is the one of the machine where ISL runs. */
export function DigestTime({ digest, busy, canWrite, onSave }) {
  const { value, dirty, set, undo } = useDraft({ every: digest.every, hour: digest.hour, weekday: digest.weekday });
  const on = value.every !== 'never';
  return (
    <form className="flex flex-wrap items-end gap-3 border-t border-ink-800 pt-3" onSubmit={(e) => { e.preventDefault(); onSave(value); }}>
      <Field label={tr('Send the summary')} className="basis-36">
        <select className="input" value={value.every} disabled={!canWrite} onChange={(e) => set({ every: e.target.value })}>
          <option value="never">{tr('Never')}</option><option value="day">{tr('Every day')}</option><option value="week">{tr('Every week')}</option>
        </select>
      </Field>
      {value.every === 'week' && (
        <Field label={tr('Day')} className="basis-32"><select className="input" value={value.weekday} disabled={!canWrite} onChange={(e) => set({ weekday: Number(e.target.value) })}>{DAYS.map((d) => <option key={d} value={d}>{weekday(d, 'long')}</option>)}</select></Field>
      )}
      {on && (
        <Field label={tr('Hour')} className="basis-24"><select className="input" value={value.hour} disabled={!canWrite} onChange={(e) => set({ hour: Number(e.target.value) })}>{Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{`${String(h).padStart(2, '0')}:00`}</option>)}</select></Field>
      )}
      {canWrite && <SaveButton busy={busy} dirty={dirty} onUndo={undo} />}
      <p className="basis-full text-note text-slate-500" role="status">
        {on && !digest.listeners ? tr('No address asks for the summary yet: choose it in one of them.') : digest.sent ? filled(tr('Sent the last time {when}.'), { when: <Ago ts={digest.sent} /> }) : tr('It goes to the addresses that ask for it.')}
        {on && digest.zone !== zone() && ` ${tr('The hour is the one of the machine where ISL runs ({zone}).', { zone: zoneName(digest.zone) })}`}
      </p>
    </form>
  );
}
