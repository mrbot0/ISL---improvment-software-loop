import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { axe } from 'vitest-axe';
import { api } from './api.js';
import { ToastProvider, useToast } from './components/Toast.jsx';
import { Remedy } from './components/Failure.jsx';
import Pick from './components/Pick.jsx';
import './fieldErrors.js';

const answers = (status, body, code = 'ABCD-2345') => ({ ok: status < 400, status, headers: { get: (h) => (h === 'x-isl-request' ? code : null) }, json: async () => body });
beforeEach(() => { global.fetch = vi.fn().mockResolvedValue(answers(200, {})); });
afterEach(cleanup);
const field = (name) => screen.getByRole(name === 'Days' ? 'spinbutton' : 'textbox', { name });
const under = (name) => { const el = field(name); return document.getElementById((el.getAttribute('aria-describedby') ?? '').split(' ').at(-1))?.textContent ?? null; };

function KeyForm({ send = (body) => api.makeKey(body) }) {
  const toast = useToast();
  const [v, setV] = useState({ name: '', mail: '', days: '30', kind: '' });
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  return (
    <form onSubmit={async (e) => { e.preventDefault(); try { await send({ name: v.name.trim(), days: Number(v.days) }); } catch (err) { toast(err.message, { type: 'error' }); } }}>
      <label>Name <input required value={v.name} onChange={set('name')} /></label>
      <label>Email <input type="email" value={v.mail} onChange={set('mail')} /></label>
      <div style={{ display: 'flex' }}><label htmlFor="days">Days</label><input id="days" type="number" min="1" max="365" value={v.days} onChange={set('days')} /><span>of life</span></div>
      <Pick aria-label="Kind" required value={v.kind} onChange={(kind) => setV({ ...v, kind })} placeholder="Choose" options={Array.from({ length: 12 }, (_, i) => ({ value: `k${i}`, label: `Kind ${i}` }))} />
      <button type="submit">Make</button>
    </form>
  );
}
const show = (props) => render(<ToastProvider><KeyForm {...props} /></ToastProvider>);
const write = (label, value) => fireEvent.change(field(label), { target: { value } });
const press = () => fireEvent.click(screen.getByRole('button', { name: 'Make' }));

describe('what is wrong in a form', () => {
  it('is written under each field, in our words, and one goes to the first', async () => {
    const { container } = show();
    write('Days', '900');
    press();
    expect(under('Name')).toBe('This cannot be empty.');
    expect(under('Days')).toBe('Not more than 365.');
    expect(field('Name').getAttribute('aria-invalid')).toBe('true');
    await waitFor(() => expect(document.activeElement).toBe(field('Name')));
    expect(screen.getByText('Not more than 365.').closest('div').style.display).toBe(''); // not squeezed in the row of the field
    expect((await axe(container)).violations).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('goes away as soon as it is put right', () => {
    show();
    press();
    write('Name', 'Night build');
    expect(under('Name')).toBe(null);
    expect(field('Name').hasAttribute('aria-invalid')).toBe(false);
  });

  it('goes away when something is chosen from a list of ours, that no event tells', async () => {
    show();
    press();
    expect(screen.getByText('Choose one.')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Kind'));
    fireEvent.mouseDown(await screen.findByRole('option', { name: 'Kind 3' }));
    fireEvent.click(document.body);
    await waitFor(() => expect(screen.queryByText('Choose one.')).toBeNull());
  });

  it('is said on the way out of a field, but not of one that was left empty', () => {
    show();
    fireEvent.blur(field('Name'));
    expect(under('Name')).toBe(null);
    write('Email', 'someone');
    fireEvent.blur(field('Email'));
    expect(under('Email')).toBe('Write an email address, like name@example.com.');
    expect(screen.getByText('Email: Write an email address, like name@example.com.').getAttribute('role')).toBe('status');
  });

  it('does not stay behind when its field goes away', async () => {
    const Two = () => { const [on, setOn] = useState(true); return <form><div>{on && <input aria-label="Name" required />}</div><button type="submit">Make</button><button type="button" onClick={() => setOn(false)}>Less</button></form>; };
    render(<Two />);
    press();
    expect(under('Name')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Less' }));
    await waitFor(() => expect(document.querySelector('.field-wrong')).toBe(null));
  });
});

describe('what the server finds wrong', () => {
  const fill = async () => { write('Name', 'Night build'); fireEvent.click(screen.getByLabelText('Kind')); fireEvent.mouseDown(await screen.findByRole('option', { name: 'Kind 3' })); };

  it('is under the field it is about, and not said twice', async () => {
    fetch.mockResolvedValue(answers(409, { error: 'There is already a key with this name.', field: 'name' }));
    show();
    await fill();
    press();
    await waitFor(() => expect(under('Name')).toBe('There is already a key with this name.'));
    expect(screen.getAllByText('There is already a key with this name.')).toHaveLength(1);
    write('Name', 'Night build 2');
    expect(under('Name')).toBe(null);
  });

  it('is in a corner when nobody can tell which field it is', async () => {
    fetch.mockResolvedValue(answers(409, { error: 'You have twenty keys already.', field: 'scope' }));
    show();
    await fill();
    press();
    expect(await screen.findByText('You have twenty keys already.')).toBeTruthy();
    expect(under('Name')).toBe(null);
  });

  it('has a code to give when the fault is of ISL', async () => {
    fetch.mockResolvedValue(answers(500, { error: 'Something went wrong inside ISL. The log says what.' }));
    show();
    await fill();
    press();
    expect(await screen.findByRole('button', { name: 'Copy the code ABCD-2345' })).toBeTruthy();
    expect(screen.getByText(/It is not something you did/)).toBeTruthy();
  });

  it('stays until it is closed when it has a code, and only then', async () => {
    show();
    await fill();
    vi.useFakeTimers();
    try {
      const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });
      for (const [status, error, stays] of [[500, 'Something went wrong inside ISL. The log says what.', true], [409, 'You have twenty keys already.', false]]) {
        fetch.mockResolvedValue(answers(status, { error }));
        press();
        await settle();
        expect(screen.getByText(error)).toBeTruthy();
        await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
        expect(!!screen.queryByText(error)).toBe(stays);
      }
    } finally { vi.useRealTimers(); }
  });

  it('is not the words of the browser when nobody answers', async () => {
    fetch.mockRejectedValue(new TypeError('Failed to fetch'));
    show();
    await fill();
    press();
    expect(await screen.findByText('ISL does not answer')).toBeTruthy();
    expect(screen.getByText(/Check that ISL is running/)).toBeTruthy();
  });
});

it('a failure with nothing to add adds nothing', () => {
  const { container } = render(<Remedy error={Object.assign(new Error('The name is too long'), { status: 400 })} />);
  expect(container.textContent).toBe('');
});
