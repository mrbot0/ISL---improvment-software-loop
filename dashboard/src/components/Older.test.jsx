import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { api } from '../api.js';
import { invalidateResource } from '../hooks.js';
import { setLocale } from '../i18n.js';
import { joined, pagesOf } from './Older.jsx';
import Logs from '../views/Logs.jsx';
import Proposals from '../views/Proposals.jsx';

beforeEach(() => act(async () => { setLocale('en'); invalidateResource('*'); }));

describe('what is older than the page shows', () => {
  it('is read a page at a time, from where the last one ended, until there is no more', async () => {
    const all = Array.from({ length: 25 }, (_, i) => ({ id: 25 - i }));
    const load = vi.fn(async (limit, before = 99) => all.filter((r) => r.id < before).slice(0, limit));
    expect(await pagesOf(load, 2, 10)).toEqual({ rows: all.slice(0, 20), end: false });
    expect(await pagesOf(load, 9, 10)).toEqual({ rows: all, end: true });
    expect(load.mock.calls.slice(-3)).toEqual([[10, undefined], [10, 16], [10, 6]]);
    expect(joined([{ id: 3, now: true }], [{ id: 3 }, { id: 7 }])).toEqual([{ id: 7 }, { id: 3, now: true }]);
  });

  it('a proposal that waits behind forty newer ones is on the page, and the counts are of all of them', async () => {
    const p = (id, status = 'verified') => ({ id, status, title: `Proposal ${id}`, agentId: 'tests', severity: 'low', createdAt: 1 });
    api.proposals = vi.fn(async ({ before }) => (before ? [p(1)] : Array.from({ length: 100 }, (_, i) => p(400 - i))));
    render(<Proposals proposals={[p(400, 'applied'), p(399)]} counts={{ verified: 100, failed: 1, applied: 7 }} onOpen={() => {}} />);
    expect(await screen.findByText('Proposal 398')).toBeTruthy();
    expect(screen.queryByText('Proposal 400')).toBeNull(); // what is on the page already says it has landed
    expect(screen.getByRole('button', { name: /To review.*101/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show the older ones' }));
    expect(await screen.findByText('Proposal 1')).toBeTruthy();
    expect(screen.getByText('Proposal 398')).toBeTruthy();
    expect(api.proposals).toHaveBeenLastCalledWith({ status: 'verified,failed,verifying', limit: 100, before: 301 });
    expect(screen.queryByRole('button', { name: 'Show the older ones' })).toBeNull();
  });

  it('the log goes back as far as it is kept, looking for the same words', async () => {
    const l = (id, message, level = 'info') => ({ id, ts: id, level, source: 'loop', message });
    api.logs = vi.fn(async () => [l(1, 'disk full', 'error'), l(2, 'disk full again', 'error')]);
    render(<Logs logs={[l(8, 'started'), l(9, 'disk full now', 'error')]} />);
    fireEvent.change(screen.getByLabelText('Search in the log'), { target: { value: 'disk' } });
    fireEvent.click(screen.getByRole('button', { name: 'Show the older lines' }));
    expect(await screen.findByText('disk full')).toBeTruthy();
    expect(api.logs).toHaveBeenCalledWith({ limit: 300, text: 'disk' });
    expect(screen.getAllByText(/disk full/).map((e) => e.textContent)).toEqual(['disk full', 'disk full again', 'disk full now']);
    await waitFor(() => expect(screen.queryByRole('button', { name: /older lines/ })).toBeNull());
    fireEvent.change(screen.getByLabelText('Search in the log'), { target: { value: 'nowhere' } });
    expect(screen.getByRole('button', { name: 'Look in the older lines' })).toBeTruthy();
  });
});
