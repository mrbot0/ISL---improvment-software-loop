import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { api } from './api.js';
import { RunEstimate, estimateLine, startRun } from './runEstimate.jsx';
import { API_SHAPES } from './test/shapes.js';

const known = API_SHAPES.runEstimate;

describe('what a run will take', () => {
  it('is said in minutes, tokens and money, and not at all when nobody knows', async () => {
    expect(estimateLine(known)).toMatch(/35 minut.*900/);
    expect(estimateLine({ ...known, cost: 0.4 })).toMatch(/0[.,]40/);
    expect(estimateLine({ known: false })).toBeNull();
    vi.spyOn(api, 'runEstimate').mockResolvedValue(known);
    render(<RunEstimate />);
    expect(await screen.findByText(/35 minut/)).toBeTruthy();
  });

  it('asks first only over the chosen figure, and a missing estimate never stops a run', async () => {
    const run = vi.fn(async () => ({ started: true }));
    const confirm = vi.fn(async () => false);
    vi.spyOn(api, 'runEstimate').mockResolvedValue(known);
    await startRun({ run, confirm });
    expect(confirm).not.toHaveBeenCalled();
    api.runEstimate.mockRejectedValue(new Error('down'));
    await startRun({ run, confirm });
    expect(run).toHaveBeenCalledTimes(2);
    api.runEstimate.mockResolvedValue({ ...known, ask: true });
    expect(await startRun({ run, confirm })).toBe(false);
    expect(run).toHaveBeenCalledTimes(2);
    confirm.mockResolvedValue(true);
    expect(await startRun({ run, confirm })).toEqual({ started: true });
  });
});
