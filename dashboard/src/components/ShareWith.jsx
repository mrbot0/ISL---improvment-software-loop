import { roleName } from '../rights.js';
import { t as tr } from '../i18n.js';

export const NOBODY_ELSE = Object.freeze({ everyone: false, roles: [], groups: [] });
/** Is there anybody it is shared with? */
export const isShared = (s) => !!s && (s.everyone || s.roles.length > 0 || s.groups.length > 0);

/** Who else sees something of one's own: everybody, who has a role in the open project, who is in a group. */
export default function ShareWith({ shared, mayShareWith, onChange, hint, className = '' }) {
  const share = (kind, id, on) => onChange({ ...shared, [kind]: on ? [...shared[kind], id] : shared[kind].filter((x) => x !== id) });
  const people = [
    ['roles', tr('Who has one of these roles in the open project'), mayShareWith.roles.map((r) => ({ id: r.id, name: r.builtIn ? roleName(r.id) : r.name }))],
    ['groups', tr('Who is in one of these groups'), mayShareWith.groups],
  ];
  return (
    <fieldset className={`space-y-3 ${className}`}>
      <legend className="sr-only">{tr('Who else sees it')}</legend>
      <p className="text-body font-medium text-slate-300">{tr('Who else sees it')}</p>
      {hint && <p className="max-w-3xl text-note text-slate-500">{hint}</p>}
      <label className="flex items-center gap-2 text-body text-slate-300"><input type="checkbox" className="accent-pick" checked={shared.everyone} onChange={(e) => onChange({ ...shared, everyone: e.target.checked })} /> {tr('Everybody who uses ISL')}</label>
      {!shared.everyone && people.map(([kind, label, list]) => list.length > 0 && (
        <div key={kind} role="group" aria-label={label}>
          <p className="text-note text-slate-400">{label}</p>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-2">
            {list.map((x) => <label key={x.id} className="flex items-center gap-2 text-body text-slate-300"><input type="checkbox" className="accent-pick" checked={shared[kind].includes(x.id)} onChange={(e) => share(kind, x.id, e.target.checked)} /> {x.name}</label>)}
          </div>
        </div>
      ))}
    </fieldset>
  );
}
