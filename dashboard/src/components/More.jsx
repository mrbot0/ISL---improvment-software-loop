import Icon from './Icon.jsx';
import Menu, { MenuItem, MenuLine } from './Menu.jsx';
import { t as tr } from '../i18n.js';

/**
 * What else can be done with one thing. A row of five small icons has to be read one by one: the action that is used
 * stays a button, and the others are here with their names. What cannot be undone is last, apart, in red.
 *
 * `actions`: `{ label, icon, onClick, hint, disabled, danger }`, already in the language of who reads. `of` is the name of the thing.
 */
export default function More({ of, actions }) {
  const all = actions.filter(Boolean);
  if (!all.length) return null;
  const safe = all.filter((a) => !a.danger); const last = all.filter((a) => a.danger);
  const item = (close) => (a) => <MenuItem key={a.label} icon={a.icon} label={a.label} hint={a.hint} tone={a.danger ? 'danger' : undefined} disabled={a.disabled} onClick={() => { close(); a.onClick(); }} />;
  return (
    <Menu align="right" className="btn-ghost px-2" panelClass="w-72" label={of ? tr('Other actions: {what}', { what: of }) : tr('Other actions')} trigger={<Icon name="more" />}>
      {(close) => <>{safe.map(item(close))}{safe.length > 0 && last.length > 0 && <MenuLine />}{last.map(item(close))}</>}
    </Menu>
  );
}
