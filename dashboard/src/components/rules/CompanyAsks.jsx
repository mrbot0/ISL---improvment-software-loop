import { t as tr } from '../../i18n.js';
import { Note } from './parts.jsx';

/** What the company asks of every project, next to what this one chose. Nothing is shown when it asks nothing. */
export default function CompanyAsks({ asks }) {
  const said = asks.filter(Boolean);
  if (!said.length) return null;
  return (
    <Note role="note">
      <p>{tr('The company asks every project for this. A project can ask for more, not for less:')}</p>
      <ul className="list-disc pl-4">{said.map((s) => <li key={s}>{s}</li>)}</ul>
    </Note>
  );
}
