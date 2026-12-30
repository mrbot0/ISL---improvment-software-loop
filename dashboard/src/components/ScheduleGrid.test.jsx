import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { invalidateResource } from '../hooks.js';

const api = vi.hoisted(() => ({ schedule: vi.fn(), setSchedule: vi.fn(), runScheduleNow: vi.fn() }));
vi.mock('../api.js', () => ({ api }));
const { default: ScheduleGrid, isOpen } = await import('./ScheduleGrid.jsx');

const SCHEDULE = { zone: Intl.DateTimeFormat().resolvedOptions().timeZone, enabled: true, startHour: 22, endHour: 5, days: [1, 2], tasks: { deps: true, coverage: false }, inWindow: false, lastRuns: { deps: '2026-3-9' }, nextWindow: null };
beforeEach(() => { vi.clearAllMocks(); invalidateResource('schedule'); api.schedule.mockResolvedValue(SCHEDULE); api.setSchedule.mockResolvedValue({}); });

describe('ScheduleGrid', () => {
  it('gives the hours after midnight to the day before', () => {
    expect(isOpen(SCHEDULE, 1, 23)).toBe(true);
    expect(isOpen(SCHEDULE, 1, 2)).toBe(false); // Sunday night, not chosen
    expect(isOpen(SCHEDULE, 3, 2)).toBe(true); // still Tuesday night
    expect(isOpen({ ...SCHEDULE, enabled: false }, 1, 23)).toBe(false);
  });

  it('says in words how many hours are open', async () => {
    render(<ScheduleGrid />);
    expect(await screen.findByRole('img', { name: 'Open 14 hours a week' })).toBeInTheDocument();
  });

  it('saves one day at a time, and only the days', async () => {
    render(<ScheduleGrid />);
    fireEvent.click(await screen.findByRole('button', { name: 'Tuesday' }));
    await waitFor(() => expect(api.setSchedule).toHaveBeenCalledWith({ days: [1] }));
  });

  // The server reads an empty list as "every day": the opposite of what was asked.
  it('does not let the last day be taken away', async () => {
    api.schedule.mockResolvedValue({ ...SCHEDULE, days: [1] });
    render(<ScheduleGrid />);
    expect(await screen.findByRole('button', { name: 'Monday' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Tuesday' })).toBeEnabled();
  });

  it('says which job did not start', async () => {
    const toast = vi.fn();
    api.runScheduleNow.mockResolvedValue({ ran: [{ task: 'deps', detail: 'failed: no network' }] });
    render(<ScheduleGrid toast={toast} />);
    fireEvent.click(await screen.findByRole('button', { name: /Do them all now/ }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('1 of 1 did not start: failed: no network', { type: 'error' }));
  });
});
