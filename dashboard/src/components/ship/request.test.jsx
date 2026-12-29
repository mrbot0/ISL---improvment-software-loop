import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';

const { api } = vi.hoisted(() => ({ api: {} }));
vi.mock('../../api.js', () => ({ api }));

import RequestKeeper from './RequestKeeper.jsx';
import { invalidateResource } from '../../hooks.js';
import { setLocale } from '../../i18n.js';

const now = {
  connected: { kind: 'github', name: 'GitHub', place: 'acme/shop', push: true, chosen: true }, keep: 'look', companyWantsAPerson: false, agent: true, base: 'main',
  request: { number: 7, url: 'https://gh.example/7', title: '[ISL] cart', is: 'open', draft: false, checks: [{ name: 'tests', is: 'green', url: 'https://gh.example/c' }], arrived: false },
  ahead: 2, behind: 0, late: false, clash: [], others: [], waitsFor: [], against: [], hold: null, stale: false, tried: null, last: null, lookedAt: Date.now(), error: null,
};
const page = (d) => { api.request.mockResolvedValue({ ...now, ...d }); const onChanged = vi.fn(); return { onChanged, ...render(<RequestKeeper base="main" onChanged={onChanged} />) }; };

beforeEach(() => {
  setLocale('en');
  Object.assign(api, {
    request: vi.fn(), lookAtRequest: vi.fn().mockResolvedValue(now), openRequest: vi.fn().mockResolvedValue({ ok: true, number: 8 }), bringIn: vi.fn().mockResolvedValue({ ok: true, brought: 2 }),
    mergeRequest: vi.fn().mockResolvedValue({ ok: true, merged: 7 }), keepRequest: vi.fn().mockResolvedValue({ keep: 'merge' }),
  });
  invalidateResource('*');
});

describe('the pull request of the agents', () => {
  it('shows nothing where no service opens them', async () => {
    const { container } = page({ connected: null });
    await waitFor(() => expect(api.request).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });

  it('merges only after a question, and not while something is in the way', async () => {
    const { onChanged } = page();
    fireEvent.click(await screen.findByRole('button', { name: 'Merge' }));
    const ask = within(screen.getByRole('dialog'));
    expect(ask.getByText('2 commits go to main, on GitHub and here.')).toBeTruthy();
    expect(api.mergeRequest).not.toHaveBeenCalled();
    fireEvent.click(ask.getByRole('button', { name: 'Merge' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(api.mergeRequest).toHaveBeenCalledTimes(1);
  });

  it('says what is in the way, who changes the same lines and what the last attempt left', async () => {
    const { container } = page({
      behind: 3, clash: ['a.js'], against: ['some checks failed: tests'], hold: 'a rule of the company',
      others: [{ number: 3, url: 'https://gh.example/3', title: 'Three', by: 'col', draft: false, before: true, inside: false, shared: 1, files: ['a.js'], clash: ['a.js'], libraries: [{ name: 'left', ours: '2', theirs: '3' }] }],
      tried: { what: 'bring', why: 'the same lines changed on both sides, and a person has to choose', left: [{ file: 'a.js', why: 'the agent is not sure: two prices' }], at: 1 },
    });
    expect(await screen.findByText('some checks failed: tests')).toBeTruthy();
    expect(screen.getByText('a rule of the company')).toBeTruthy();
    expect(screen.getByText(/Whoever is merged second/)).toBeTruthy();
    expect(screen.getByText('left: 3 there, 2 here')).toBeTruthy();
    expect(screen.getByText(/two prices/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Merge' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Bring in what is new' }));
    await waitFor(() => expect(api.bringIn).toHaveBeenCalled());
    expect((await axe(container)).violations).toEqual([]);
  });

  it('is in Italian, reasons of the server included, and asks before it lets ISL merge', async () => {
    setLocale('it');
    page({ against: ['some checks failed: tests'] });
    expect(await screen.findByText('alcuni controlli sono falliti: tests')).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/La tiene pronta e la fonde/));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Annulla' }));
    expect(api.keepRequest).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText(/^La tiene pronta(?! e)/));
    await waitFor(() => expect(api.keepRequest).toHaveBeenCalledWith('bring'));
  });
});
