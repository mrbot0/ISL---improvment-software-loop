import { t as tr } from '../../i18n.js';
import { Check, Field } from '../rules/parts.jsx';
import { TRACKERS } from '../rules/trackerKinds.js';

const HOSTS = Object.entries(TRACKERS).filter(([, k]) => k.requests);
export const NOWHERE = { kind: '', site: '', place: '', user: '', token: '', make: true, requests: true };

/** What the server is told: nothing when there is no repository online. */
export const repositoryOf = ({ kind, site, place, user, token, make, requests }, { copied, fresh }) => (kind ? {
  kind, place: place.trim(), token: token.trim(), ...(site.trim() ? { site: site.trim() } : {}), ...(user.trim() ? { user: user.trim() } : {}), ...(fresh ? { make } : {}), requests: requests && !(copied && !token.trim()),
} : null);

/** The repository of a project on GitHub and the like: where it is, or where it has to be. */
export default function OnlineRepository({ value: v, onChange, copied, fresh }) {
  const set = (patch) => onChange({ ...v, ...patch });
  const text = (key, more = {}) => ({ className: 'input', value: v[key], onChange: (e) => set({ [key]: e.target.value }), spellCheck: false, autoComplete: 'off', ...more });
  const is = TRACKERS[v.kind];
  return (
    <fieldset className="space-y-3 border-t border-ink-800 pt-4">
      <legend className="sr-only">{tr('Repository online')}</legend>
      <div className="flex flex-wrap gap-3">
        <Field label={copied ? tr('Where') : tr('Repository online (optional)')} className="basis-56">
          <select className="input" value={v.kind} onChange={(e) => set({ kind: e.target.value })}>
            {!copied && <option value="">{tr('Only on this computer')}</option>}
            {HOSTS.map(([id, k]) => <option key={id} value={id}>{k.name}</option>)}
          </select>
        </Field>
        {is && <Field label={is.ownSite ? tr('Address') : tr('Address, only if it is another one')} className="min-w-0 flex-1 basis-56"><input {...text('site', { type: 'url', placeholder: is.site, required: !!is.ownSite })} /></Field>}
        {is && <Field label={tr(is.place[0])} hint={tr(is.place[1])} className="min-w-0 flex-1 basis-44"><input {...text('place', { required: true })} /></Field>}
      </div>
      {is && (
        <>
          <div className="flex flex-wrap gap-3">
            {is.person && <Field label={tr(is.person)} className="min-w-0 flex-1 basis-56"><input {...text('user')} /></Field>}
            <Field label={copied ? tr('Token (empty if everybody can read the repository)') : tr('Token')} hint={tr(is.token)} className="min-w-0 flex-1 basis-72"><input {...text('token', { type: 'password', autoComplete: 'new-password', required: !copied })} /></Field>
          </div>
          <div className="space-y-2">
            {fresh && <Check label={tr('Make the repository if it is not there yet')} hint={tr('Private. The token has to be allowed to make one, and to use it afterwards: one limited to chosen repositories is not.')} checked={v.make} onChange={(make) => set({ make })} />}
            {(!copied || v.token.trim()) && <Check label={tr('Send the changes there, with a pull request')} hint={tr('On the branch of the agents. What the reviewers write on it becomes a correction.')} checked={v.requests} onChange={(requests) => set({ requests })} />}
          </div>
          <p className="max-w-2xl text-[11px] leading-relaxed text-slate-500">
            {copied ? tr('Without a token ISL only copies it: it sends nothing back.') : tr('If the repository is still empty, ISL sends it the base branch. The token is kept encrypted.')}
          </p>
        </>
      )}
    </fieldset>
  );
}
