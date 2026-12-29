import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { setLocale } from '../i18n.js';

const H = vi.hoisted(() => ({ api: {} }));
vi.mock('../api.js', () => ({ api: H.api }));

import ReviewInbox from './ReviewInbox.jsx';

const item = (id, more) => ({ id, iterationId: null, agent: 'tests', title: `Change ${id}`, risk: 'medium', trustLevel: 'trusted', reasons: [], status: 'pending', createdAt: Date.now(), authoredBy: null, approvals: { required: 1, given: [], missing: 1 }, ...more });
const show = (items, toast = vi.fn()) => ({ toast, ...render(<ReviewInbox items={items} user={{ email: 'me@example.com' }} toast={toast} />) });
const note = () => screen.getByLabelText(/^If you reject it, why/);

beforeEach(() => { setLocale('en'); H.api.decideReview = vi.fn(async () => ({ status: 'rejected' })); });

it('keeps the reason you are typing when the list refreshes or another change is opened, and sends it with the rejection', async () => {
  const { rerender } = show([item(1), item(2)]);
  fireEvent.change(note(), { target: { value: 'Use the money module.' } });
  rerender(<ReviewInbox items={[item(9, { risk: 'high' }), item(1), item(2)]} user={{ email: 'me@example.com' }} />);
  expect(note()).toHaveValue('Use the money module.');
  fireEvent.click(screen.getByRole('button', { name: /Change 2/ }));
  expect(note()).toHaveValue('');
  fireEvent.click(screen.getByRole('button', { name: /Change 1/ }));
  expect(note()).toHaveValue('Use the money module.');
  fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
  await waitFor(() => expect(H.api.decideReview).toHaveBeenCalledWith(1, 'reject', 'Use the money module.'));
});

it('keeps the reason when the server refuses, and does not send it with an approval', async () => {
  H.api.decideReview = vi.fn(async () => { throw new Error('boom'); });
  show([item(1)]);
  fireEvent.change(note(), { target: { value: 'Why' } });
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Not decided: boom');
  expect(H.api.decideReview).toHaveBeenCalledWith(1, 'approve');
  expect(note()).toHaveValue('Why');
});

it('leaves a change in the list until enough people approved it', async () => {
  H.api.decideReview = vi.fn(async () => ({ status: 'pending', approvals: { required: 3, given: [], missing: 2 } }));
  const { toast } = show([item(1, { approvals: { required: 3, given: [], missing: 3 } })]);
  expect(screen.getByText(/Your rules ask for 3 approvals\. 3 are missing\./)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
  await waitFor(() => expect(toast).toHaveBeenCalledWith('Your approval is recorded. 2 more people have to approve it.', { type: 'success' }));
  expect(screen.getByRole('heading', { name: 'Change 1' })).toBeInTheDocument();
});

it('does not offer a second approval to the same person, who can still reject', async () => {
  const given = [{ by: 'Me@example.com', at: 1 }];
  const { container } = show([item(1, { approvals: { required: 2, given, missing: 1 } })]);
  expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Reject' })).toBeEnabled();
  expect(screen.getByText(/Approved so far by: Me@example.com/)).toBeInTheDocument();
  expect(await axe(container, { rules: { 'color-contrast': { enabled: false } } })).toHaveNoViolations();
});

it('tells an approval already given from a change of your own', async () => {
  H.api.decideReview = vi.fn(async () => { throw Object.assign(new Error('you already approved this change: the approvals still missing must come from other people'), { status: 409 }); });
  show([item(1)]);
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('You already approved it.');
});

describe('many changes together', () => {
  const me = { id: 'me', email: 'me@example.com' };
  const duty = { hours: 48, people: [{ id: 'me', name: 'Me' }, { id: 'ada', name: 'Ada' }, { id: 'bob', name: 'Bob' }] };
  const open = (items, toast = vi.fn()) => { render(<ReviewInbox items={items} duty={duty} user={me} toast={toast} />); return toast; };
  const all = () => fireEvent.click(screen.getByRole('checkbox', { name: 'Select all the changes' }));

  it('are approved only when each one was opened, and never one of your own', async () => {
    const toast = open([item(1), item(2), item(3, { authoredBy: 'me@example.com' })]);
    fireEvent.click(screen.getByRole('button', { name: /Change 2/ }));
    all();
    expect(screen.getByText(/you approve only the ones you have opened/)).toBeInTheDocument();
    H.api.decideReview = vi.fn(async () => ({ status: 'approved' }));
    fireEvent.click(screen.getByRole('button', { name: 'Approve (2)' }));
    await waitFor(() => expect(H.api.decideReview.mock.calls).toEqual([[1, 'approve'], [2, 'approve']]));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Your approval of 2 changes is recorded', { type: 'success' }));
    expect(await screen.findByRole('heading', { name: 'Change 3' })).toBeInTheDocument();
  });

  it('are rejected with one reason, and one that is refused stays there and is named', async () => {
    H.api.decideReview = vi.fn(async (id) => { if (id === 2) throw Object.assign(new Error('gone'), { status: 404 }); return { status: 'rejected' }; });
    const toast = open([item(1), item(2)]);
    all();
    fireEvent.click(within(screen.getByRole('region', { name: 'What to do with the selected ones' })).getByRole('button', { name: 'Reject' }));
    const box = screen.getByRole('dialog', { name: 'Reject 2 changes?' });
    fireEvent.change(within(box).getByRole('textbox'), { target: { value: 'Too large.' } });
    expect(await axe(box, { rules: { 'color-contrast': { enabled: false } } })).toHaveNoViolations();
    fireEvent.click(within(box).getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Change 2: Somebody already decided this change.', { type: 'error', title: '1 of 2 did not go through' }));
    expect(H.api.decideReview.mock.calls).toEqual([[1, 'reject', 'Too large.'], [2, 'reject', 'Too large.']]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: /Change 1/ })).toBeNull();
  });

  it('are given to somebody who can decide all of them', async () => {
    H.api.giveReview = vi.fn(async () => ({}));
    open([item(1, { couldDecide: ['ada', 'bob'] }), item(2, { couldDecide: ['bob', 'me'] })]);
    all();
    fireEvent.click(screen.getByRole('button', { name: 'Give them to somebody' }));
    const box = screen.getByRole('dialog', { name: 'Give 2 changes to somebody' });
    expect(within(box).getAllByRole('option').map((o) => o.textContent).slice(0, 2)).toEqual(['Choose', 'Bob']);
    fireEvent.change(within(box).getByLabelText('Who decides'), { target: { value: 'bob' } });
    fireEvent.click(within(box).getByRole('button', { name: 'Give it' }));
    await waitFor(() => expect(H.api.giveReview.mock.calls).toEqual([[1, { to: 'bob', hours: 48 }], [2, { to: 'bob', hours: 48 }]]));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});
