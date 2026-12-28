import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { API_SHAPES } from '../../test/shapes.js';
import { clearResources } from '../../hooks.js';

const api = vi.hoisted(() => ({}));
vi.mock('../../api.js', () => ({ api }));
const { default: Debt } = await import('../../views/Debt.jsx');
const { default: Returns } = await import('../../views/Returns.jsx');

const toast = vi.fn();
beforeEach(() => {
  clearResources?.();
  toast.mockClear();
  Object.assign(api, {
    economics: vi.fn(async () => API_SHAPES.economics), setCompanyFigures: vi.fn(async () => ({})),
    debt: vi.fn(async () => API_SHAPES.debt), debtToBacklog: vi.fn(async () => ({ added: 2 })),
  });
});

describe('economic return', () => {
  it('says what came back, what it cost, and that it is an estimate', async () => {
    render(<Returns toast={toast} />);
    const row = (await screen.findByRole('rowheader', { name: 'Shop' })).closest('tr');
    expect(within(row).getByText('12 h')).toBeTruthy();
    expect(within(row).getByText('10 h')).toBeTruthy(); // the debt
    expect(screen.getByText('For each €1 spent on the models, work worth €25 came back.')).toBeTruthy();
    expect(screen.getByText(/so this is an estimate/)).toBeTruthy();
    expect(screen.getByText(/nobody has put the ones of your company yet/)).toBeTruthy();
  });

  it('takes the figures of the company, and sends them all', async () => {
    render(<Returns toast={toast} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Put the figures of my company' }));
    fireEvent.change(screen.getByLabelText(/Cost of an hour of work/), { target: { value: '80' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.setCompanyFigures).toHaveBeenCalledWith({ hourly: 80, minutesPerChange: 45, linesPerHour: 40, mostHours: 8, reviewMinutes: 10, machineHourly: 0, minutesPerLine: 30 }));
  });

  it('does not offer to change them to who may not', async () => {
    api.economics.mockResolvedValue({ ...API_SHAPES.economics, mayChange: false });
    render(<Returns toast={toast} />);
    await screen.findByText('How it is worked out');
    expect(screen.queryByRole('button', { name: 'Put the figures of my company' })).toBeNull();
  });
});

describe('technical debt', () => {
  it('gives each part its time, says what was never measured, and turns the worst into work', async () => {
    render(<Debt toast={toast} />);
    expect(await screen.findByText('src/a.js')).toBeTruthy();
    expect(screen.getByText('760 lines in one file · charge: about 95 branches')).toBeTruthy();
    expect(screen.getByText('The tests were never measured, so the lines they do not reach are not counted.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Put the three heaviest files in the backlog' }));
    await waitFor(() => expect(api.debtToBacklog).toHaveBeenCalledWith('src'));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('2 tasks added to the backlog', { type: 'success' }));
  });
});
