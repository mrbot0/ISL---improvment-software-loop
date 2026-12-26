import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { invalidateResource } from '../../hooks.js';

const api = vi.hoisted(() => ({ coverage: vi.fn(), measuredCoverage: vi.fn(), measureCoverage: vi.fn(), seedCoverage: vi.fn() }));
vi.mock('../../api.js', () => ({ api }));
const { default: Coverage } = await import('./Coverage.jsx');

const OLD = { available: true, measuredAt: '2026-03-01T10:00:00.000Z', totals: { pct: 40 } };
const settle = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  invalidateResource('coverage*');
  api.coverage.mockResolvedValue({ source: 'static', gaps: [], totalCritical: 0, coveredCritical: 0 });
  api.measuredCoverage.mockResolvedValue({ running: false, stale: false, last: OLD });
  api.measureCoverage.mockResolvedValue({ started: true, running: true });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

/** Starts a measurement from the page, with the server saying it is going. */
async function started(toast) {
  render(<Coverage toast={toast} />);
  await settle();
  api.measuredCoverage.mockResolvedValue({ running: true, stale: false, last: OLD });
  fireEvent.click(screen.getByRole('button', { name: /Measure again/ }));
  await settle();
}

describe('the measured coverage', () => {
  it('asks the server nothing more while no measurement is going', async () => {
    render(<Coverage />);
    await settle();
    const asked = api.measuredCoverage.mock.calls.length;
    await settle(60_000);
    expect(api.measuredCoverage).toHaveBeenCalledTimes(asked);
  });

  it('shows that it is going and for how long, then the result, and stops asking', async () => {
    const toast = vi.fn();
    await started(toast);
    expect(screen.getByRole('status')).toHaveTextContent('The tests of the project have been running for');
    await settle(10_000);
    expect(screen.getByRole('status')).toHaveTextContent('10 s');
    expect(toast).not.toHaveBeenCalled();

    api.measuredCoverage.mockResolvedValue({ running: false, stale: false, last: { ...OLD, measuredAt: '2026-03-02T10:00:00.000Z', totals: { pct: 55 } } });
    await settle(5000);
    await settle();
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith('Measured: the tests run 55% of the lines', { type: 'success' });
    expect(api.coverage.mock.calls.length).toBeGreaterThan(1); // the list of gaps is read again
    const asked = api.measuredCoverage.mock.calls.length;
    await settle(60_000);
    expect(api.measuredCoverage).toHaveBeenCalledTimes(asked);
  });

  // The server keeps the previous result when a run breaks: showing it as the new one would be a lie.
  it('does not pass off the old result as the new one', async () => {
    const toast = vi.fn();
    await started(toast);
    api.measuredCoverage.mockResolvedValue({ running: false, stale: false, last: OLD });
    await settle(5000);
    await settle();
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('ended without a result'), { type: 'error' });
  });

  it('says why it could not measure, and what to install', async () => {
    api.measuredCoverage.mockResolvedValue({ running: false, last: { available: false, attemptedAt: 'x', reason: 'no runner', blockers: [{ dir: 'a', runner: 'r', reason: 'no runner' }, { dir: 'b', runner: 'r', reason: 'b has no provider', install: 'install it' }] } });
    render(<Coverage />);
    await settle();
    expect(screen.getByText(/The last attempt could not measure anything: no runner/)).toBeInTheDocument();
    expect(screen.getByText('install it')).toBeInTheDocument();
  });
});
