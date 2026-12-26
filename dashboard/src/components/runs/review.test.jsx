import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { mockApi } from '../../test/fixtures.js';
import { invalidateResource } from '../../hooks.js';
import { setLocale } from '../../i18n.js';

// The usual answers, except for what a test assigns.
vi.mock('../../api.js', () => {
  const usual = mockApi();
  return { api: new Proxy({}, { get: (own, name) => own[name] ?? usual[name] }) };
});

import { api } from '../../api.js';
import Review from '../../views/Review.jsx';

const now = Date.now();
const fail = (message, status) => Object.assign(new Error(message), { status });
const item = (id, more) => ({ id, iterationId: id, agent: 'tests', title: `Change ${id}`, risk: 'medium', filesChanged: 1, additions: 5, deletions: 1, trustLevel: 'probation', reasons: ['agent on probation (20% land rate over 5)'], status: 'pending', createdAt: now, authoredBy: null, ...more });
const answer = (items) => ({ items, stats: { pending: items.length, approved: 0, rejected: 0, auto: 0 }, trust: [{ agent: 'tests', level: 'probation', landRate: 20, landed: 1, attempts: 5, rejected: 1 }], autonomy: { mode: 'normal' } });

let queue;
const refresh = () => act(async () => { invalidateResource('review:*'); });
const open = (props) => render(<Review toast={vi.fn()} user={{ email: 'me@example.com' }} {...props} />);
const heading = (name) => screen.findByRole('heading', { level: 3, name });

beforeEach(async () => {
  queue = [item(1), item(2)];
  api.reviewQueue = vi.fn(async (status) => answer(status ? queue.filter((i) => i.status === status) : queue));
  api.iteration = vi.fn(async (id) => ({ id, diff: '' }));
  api.changeBudget = vi.fn(async () => ({ softFiles: 8, softAdditions: 400, hardFiles: 40, hardAdditions: 2500, refactorMultiplier: 3 }));
  act(() => { setLocale('en'); });
  await act(async () => { invalidateResource('*'); });
});

describe('the review queue', () => {
  it('says why each change waits, in plain words', async () => {
    open();
    await heading('Change 1');
    expect(screen.getAllByText('The agent is still on trial: 20% of its 5 attempts landed.').length).toBeGreaterThan(1);
    expect(screen.queryByText(/probation|land rate/)).toBeNull();
  });

  it('keeps the change you are reading when a riskier one arrives', async () => {
    api.decideReview = vi.fn(async () => ({}));
    open();
    await heading('Change 1');
    queue = [item(9, { risk: 'high' }), ...queue];
    await refresh();
    expect(await screen.findByText('Change 9')).toBeTruthy();
    expect(await heading('Change 1')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(api.decideReview).toHaveBeenCalledWith(1, 'approve'));
  });

  it('does not decide on a stray key', async () => {
    api.decideReview = vi.fn(async () => ({}));
    open();
    await heading('Change 1');
    fireEvent.keyDown(window, { key: 'a' });
    fireEvent.keyDown(window, { key: 'r' });
    expect(api.decideReview).not.toHaveBeenCalled();
  });

  it.each([
    [409, /somebody else has to decide it/], [403, /Your role cannot decide/], [404, /already decided/], [500, /Not decided: boom/],
  ])('shows a %i next to the change, and keeps it there after a refresh', async (status, words) => {
    api.decideReview = vi.fn(async () => { throw fail('boom', status); });
    open();
    await heading('Change 1');
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(words);
    await refresh();
    expect(screen.getByRole('alert').textContent).toMatch(words);
    expect(within(screen.getByRole('list', { name: 'Changes to review' })).getByRole('button', { current: true }).textContent).toMatch(words);
  });

  it('says before the click that your own change is not yours to decide', async () => {
    queue = [item(1, { authoredBy: 'Me@Example.com' })];
    open();
    await heading('Change 1');
    expect(screen.getByRole('button', { name: 'Approve' }).disabled).toBe(true);
    expect(screen.getByText(/You started this change/)).toBeTruthy();
  });

  it('goes to the next one after a decision, and says so when somebody else was faster', async () => {
    api.decideReview = vi.fn(async (id) => { queue = queue.filter((i) => i.id !== id); return {}; });
    queue = [item(1), item(2), item(3)];
    open();
    await heading('Change 1');
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    await heading('Change 2');
    queue = queue.filter((i) => i.id !== 2);
    await refresh();
    expect(await screen.findByText(/Somebody else decided the change/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Go to the next one' }));
    expect(await heading('Change 3')).toBeTruthy();
  });

  it('does not show a diff that failed to load as an empty one', async () => {
    api.iteration = vi.fn(async () => { throw fail('no access to the code', 403); });
    queue = [item(77)];
    open();
    expect((await screen.findByRole('alert')).textContent).toContain('no access to the code');
    expect(screen.queryByText('No diff to show')).toBeNull();
  });

  it('does not lose the limits you are typing when the list refreshes or the section changes', async () => {
    api.setChangeBudget = vi.fn(async () => ({}));
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Trust and limits' }));
    const field = () => within(screen.getByRole('group', { name: 'Above this, it waits for you' })).getByRole('spinbutton', { name: 'Files' });
    await waitFor(() => expect(field().value).toBe('8'));
    fireEvent.change(field(), { target: { value: '12' } });
    await refresh();
    await act(async () => { invalidateResource('change-budget'); });
    fireEvent.click(screen.getByRole('button', { name: 'Decided' }));
    fireEvent.click(screen.getByRole('button', { name: 'Trust and limits' }));
    expect(field().value).toBe('12');
    fireEvent.change(field(), { target: { value: '0' } });
    expect(screen.getByRole('button', { name: 'Save' }).disabled).toBe(true);
    fireEvent.change(field(), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.setChangeBudget).toHaveBeenCalledWith({ softFiles: 12 }));
  });

  it('says that the queue could not be read, not that it is empty', async () => {
    api.reviewQueue = vi.fn(async () => { throw fail('server down', 500); });
    open();
    // A page seen before shows its last answer with a warning; one never seen shows the error.
    expect((await screen.findByRole('alert')).textContent).toContain('server down');
    expect(screen.queryByText('No change is waiting for you')).toBeNull();
  });

  it('has no blockers for a keyboard or a screen reader, in Italian too', async () => {
    act(() => setLocale('it'));
    const { container } = open();
    await heading('Change 1');
    expect(screen.getByRole('button', { name: 'Approva' })).toBeTruthy();
    expect(await axe(container, { rules: { 'color-contrast': { enabled: false } } })).toHaveNoViolations();
  });
});
