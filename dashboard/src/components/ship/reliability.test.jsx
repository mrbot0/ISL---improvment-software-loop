import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const { api } = vi.hoisted(() => ({ api: {} }));
vi.mock('../../api.js', () => ({ api }));

import FlakyTests from './FlakyTests.jsx';
import RegressionHunt from './RegressionHunt.jsx';
import { ToastProvider } from '../Toast.jsx';
import { invalidateResource } from '../../hooks.js';
import { setLocale } from '../../i18n.js';

const flaky = (more = {}) => ({ events: [], stats: { total: 0, week: 0, topOffenders: [] }, retries: 1, scan: null, running: false, ...more });
const commit = { sha: 'a'.repeat(40), shortSha: 'aaaaaaaa', title: '[ai-iter#7] Cache the index', iterationId: 7, ts: Date.now() };

beforeEach(() => {
  setLocale('en');
  Object.assign(api, {
    flaky: vi.fn().mockResolvedValue(flaky()),
    scanFlaky: vi.fn().mockResolvedValue({ started: true, running: true }),
    setFlakyRetries: vi.fn().mockResolvedValue({ retries: 3 }),
    regressionCommits: vi.fn().mockResolvedValue({ commits: [commit] }),
    bisectResult: vi.fn().mockResolvedValue({ result: null, running: false }),
    startBisect: vi.fn().mockResolvedValue({ started: true, running: true }),
    revertCommit: vi.fn().mockResolvedValue({ ok: true, sha: 'b'.repeat(40) }),
  });
  invalidateResource('*');
});
afterEach(() => vi.useRealTimers());

describe('unstable tests', () => {
  it('asks often only while a search runs', async () => {
    vi.useFakeTimers();
    render(<FlakyTests />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    const quiet = api.flaky.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(api.flaky.mock.calls.length).toBe(quiet);

    api.flaky.mockResolvedValue(flaky({ running: true, scan: { running: true, startedAt: Date.now() } }));
    fireEvent.click(screen.getByRole('button', { name: /Look for them/ }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByRole('button', { name: /Searching/ }).disabled).toBe(true);
    const started = api.flaky.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(11_000));
    expect(api.flaky.mock.calls.length).toBeGreaterThanOrEqual(started + 2);

    api.flaky.mockResolvedValue(flaky({ scan: { running: false, ran: 4, passes: 3, fails: 1, flaky: true, codes: [0, 0, 1, 0], finishedAt: Date.now() } }));
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(screen.getByRole('status').textContent).toContain('the tests passed 3 times and failed 1');
    const ended = api.flaky.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(api.flaky.mock.calls.length).toBe(ended);
  });

  it('does not call stable a project whose tests could not run', async () => {
    api.flaky.mockResolvedValue(flaky({ scan: { running: false, ran: 0, flaky: false, reason: 'no test suite detected', finishedAt: Date.now() } }));
    render(<FlakyTests />);
    const said = await screen.findByRole('status');
    expect(said.textContent).toContain('Nothing could be tested: no test suite detected');
  });

  it('sets how many times a failed test is tried again', async () => {
    render(<FlakyTests />);
    fireEvent.change(await screen.findByLabelText('When a test fails'), { target: { value: '3' } });
    await waitFor(() => expect(api.setFlakyRetries).toHaveBeenCalledWith(3));
  });

  it('names the tests that were set aside, and lets them count again', async () => {
    const seen = { project: '.', suite: 'vitest', lastSeen: Date.now() };
    api.flaky.mockResolvedValue(flaky({ quarantine: true, tests: [
      { ...seen, id: 4, name: 'desk > opens', times: 2, quarantinedAt: Date.now(), excused: 3 },
      { ...seen, id: 5, name: 'desk > shuts', times: 1, quarantinedAt: null, excused: 0 },
    ] }));
    api.releaseFlakyTest = vi.fn().mockResolvedValue({ ok: true });
    api.setFlakyQuarantine = vi.fn().mockResolvedValue({ quarantine: false });
    render(<FlakyTests />);
    expect(await screen.findByText(/seen unstable 2 times · would have stopped 3 changes/)).toBeTruthy();
    expect(screen.getByText('it still counts')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Make it count again' }));
    await waitFor(() => expect(api.releaseFlakyTest).toHaveBeenCalledWith(4));
    await waitFor(() => expect(screen.getByLabelText('Set aside a test seen unstable twice').disabled).toBe(false));
    fireEvent.click(screen.getByLabelText('Set aside a test seen unstable twice'));
    await waitFor(() => expect(api.setFlakyQuarantine).toHaveBeenCalledWith(false));
  });
});

describe('finding what broke the tests', () => {
  it('asks before it undoes a commit', async () => {
    render(<RegressionHunt />);
    fireEvent.click(await screen.findByRole('button', { name: 'Undo aaaaaaaa' }));
    expect(api.revertCommit).not.toHaveBeenCalled();
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText(/"Cache the index" is undone by a new commit/)).toBeTruthy();
    fireEvent.click(dialog.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(api.revertCommit).toHaveBeenCalledWith(commit.sha));
  });

  it('explains a commit that cannot be undone, instead of showing an error number', async () => {
    api.revertCommit.mockRejectedValue(Object.assign(new Error('HTTP 409'), { status: 409 }));
    render(<ToastProvider><RegressionHunt /></ToastProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Undo aaaaaaaa' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText(/later work changed the same lines, or it was already undone/)).toBeTruthy();
    expect(document.body.textContent).not.toContain('409');
  });

  it('names the guilty commit and does not hide that nothing was found', async () => {
    api.bisectResult.mockResolvedValue({ running: false, result: { running: false, culprit: { ...commit }, checked: [{ ok: true }, { ok: false }], steps: 2 } });
    const { unmount } = render(<RegressionHunt />);
    expect((await screen.findByRole('status')).textContent).toContain('The tests fail since aaaaaaaa: Cache the index');
    unmount();

    invalidateResource('*');
    api.bisectResult.mockResolvedValue({ running: false, result: { running: false, culprit: null, checked: [], steps: 1, reason: 'no test suite' } });
    render(<RegressionHunt />);
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Nothing found: no test suite'));
  });
});
