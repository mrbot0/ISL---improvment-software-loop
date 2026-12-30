import { fireEvent, screen, within } from '@testing-library/react';

/** Chooses in a searchable list as a person does: opens it, writes, and presses the one that reads so. */
export function pick(label, words, { write = words } = {}) {
  const field = typeof label === 'string' ? screen.getByRole('combobox', { name: label }) : label;
  fireEvent.click(field);
  fireEvent.change(field, { target: { value: write } });
  fireEvent.mouseDown(within(screen.getByRole('listbox')).getByRole('option', { name: (n) => n.startsWith(words) }));
}
