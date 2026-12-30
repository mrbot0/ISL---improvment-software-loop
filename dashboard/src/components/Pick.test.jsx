import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import Pick from './Pick.jsx';

const NAMES = ['Architect', 'Backend Reviewer', 'Perché', 'Security Auditor', 'Test Writer', 'UX Reviewer', 'Web Tester', 'Data Keeper', 'Release Manager', 'Zero'];
const MANY = NAMES.map((label, i) => ({ value: i, label, hint: `agent-${i}`, group: i < 5 ? 'First' : 'Second', disabled: i === 9 }));

const changed = vi.fn();
function Held({ start = '', ...rest }) {
  const [v, set] = useState(start);
  return <form onSubmit={(e) => { e.preventDefault(); changed('sent'); }}><label>Agent <Pick options={MANY} value={v} onChange={(x) => { changed(x); set(x); }} {...rest} /></label></form>;
}
const show = (props) => { changed.mockClear(); render(<Held {...props} />); return screen.getByRole('combobox', { name: /Agent/ }); };
const read = () => within(screen.getByRole('listbox')).getAllByRole('option').map((o) => o.firstChild.firstChild.textContent);

describe('one out of many', () => {
  it('is the menu of the browser while the choices are few, and gives back the value as it is', () => {
    const field = show({ options: MANY.slice(0, 3), placeholder: 'Choose an agent' });
    expect(field.localName).toBe('select');
    expect(within(field).getAllByRole('option', { hidden: true }).map((o) => o.textContent)).toEqual(['Choose an agent', 'Architect · agent-0', 'Backend Reviewer · agent-1', 'Perché · agent-2']);
    fireEvent.change(field, { target: { value: '1' } });
    expect(changed).toHaveBeenCalledWith(1); // the number, not the text
  });

  it('is searched by writing, in any order, without accents, also by what is under the name', () => {
    const field = show();
    fireEvent.click(field);
    expect(read()).toHaveLength(10);
    const found = (text) => { fireEvent.change(field, { target: { value: text } }); return screen.queryAllByRole('option').length ? read() : []; };
    expect(found('review ux')).toEqual(['UX Reviewer']);
    expect(found('PERCHE')).toEqual(['Perché']);
    expect(found('agent-7')).toEqual(['Data Keeper']);
    expect(found('second rev')).toEqual(['UX Reviewer']); // of the second group
    expect(found('nobody')).toEqual([]);
    expect(screen.getByText('Nothing with “nobody”')).toBeTruthy();
  });

  it('is used from the keyboard: the arrows, Enter that chooses and does not send, Escape that changes nothing', () => {
    const field = show({ start: 1 });
    expect(field.value).toBe('Backend Reviewer');
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    const at = () => document.getElementById(field.getAttribute('aria-activedescendant')).firstChild.firstChild.textContent;
    expect(at()).toBe('Backend Reviewer'); // it starts from the one that is chosen
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    expect(at()).toBe('Perché');
    expect(fireEvent.keyDown(field, { key: 'Enter' })).toBe(false);
    expect([changed.mock.calls, field.value, screen.queryByRole('listbox')]).toEqual([[[2]], 'Perché', null]);

    const outer = vi.fn();
    document.body.addEventListener('keydown', outer);
    fireEvent.click(field);
    fireEvent.change(field, { target: { value: 'zz' } });
    outer.mockClear();
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(outer).not.toHaveBeenCalled(); // or the box it is in would close too
    expect([field.value, screen.queryByRole('listbox')]).toEqual(['Perché', null]);
    document.body.removeEventListener('keydown', outer);
  });

  it('does not take what cannot be chosen, and closes when one goes elsewhere', () => {
    const field = show();
    fireEvent.click(field);
    fireEvent.mouseDown(screen.getByRole('option', { name: /Zero/ }));
    expect(changed).not.toHaveBeenCalled();
    expect(screen.getByRole('listbox')).toBeTruthy();
    fireEvent.blur(field);
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('gives the outside what says how large it is, and the field the rest', () => {
    const field = show({ className: 'input mt-1 w-40 max-w-full sm:w-72 py-1 text-body' });
    expect(field.className).toContain('input py-1 text-body');
    expect(field.className).not.toMatch(/w-40|mt-1/);
    expect(field.parentElement.className).toContain('mt-1 w-40 max-w-full sm:w-72');
    expect(field.parentElement.className).not.toContain('w-full mt-1');
  });

  it('is read well, closed and open', async () => {
    const field = show();
    expect(await axe(document.body, { rules: { region: { enabled: false } } })).toHaveNoViolations();
    fireEvent.click(field);
    expect(field.getAttribute('aria-expanded')).toBe('true');
    expect(await axe(document.body, { rules: { region: { enabled: false } } })).toHaveNoViolations();
  });
});
