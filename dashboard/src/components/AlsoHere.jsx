import { useLooking } from '../looking.js';
import { t as tr } from '../i18n.js';
import Icon from './Icon.jsx';

/** One line when somebody else has the same thing open: before deciding on it, it is worth a word. */
export default function AlsoHere({ about, className = '' }) {
  const people = useLooking(about);
  const names = people.map((p) => p.name);
  return (
    <p role="status" className={people.length ? `flex items-center gap-2 text-note text-info ${className}` : 'sr-only'}>
      {people.length > 0 && <Icon name="eye" />}
      {names.length === 1 ? tr('{name} is looking at this too', { name: names[0] })
        : names.length === 2 ? tr('{a} and {b} are looking at this too', { a: names[0], b: names[1] })
          : names.length > 2 ? tr('{a}, {b} and {n} more are looking at this too', { a: names[0], b: names[1], n: names.length - 2 }) : ''}
    </p>
  );
}
