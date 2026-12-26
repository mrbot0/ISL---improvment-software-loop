import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
