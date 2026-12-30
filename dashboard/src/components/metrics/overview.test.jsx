import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { invalidateResource } from '../../hooks.js';

const api = vi.hoisted(() => ({ iterations: vi.fn(), inbox: vi.fn(), digest: vi.fn() }));
vi.mock('../../api.js', () => ({ api }));
const { default: Now, currentRun } = await import('./Now.jsx');
const { default: NeedsYou } = await import('./NeedsYou.jsx');
const { default: Helping } = await import('./Helping.jsx');

const control = (over = {}) => ({ looping: true, running: false, current: null, todayCount: 0, maxPerDay: 100000, intervalSeconds: 60, ...over });
const undone = (id) => ({ id, status: 'rolled_back', planTitle: `Plan ${id}`, startedAt: Date.now(), scores: { total: 40 } });

beforeEach(() => {
  ['iterations', 'inbox', 'digest:168'].forEach(invalidateResource);
  api.iterations.mockResolvedValue([]);
  api.inbox.mockResolvedValue({ items: [], counts: {}, unavailable: [] });
});

describe('is it working right now', () => {
  it('puts the run together from what the server says and the recent events', () => {
    const events = [
      { type: 'iteration.phase', iterationId: 4, phase: 'finalize', ts: 1 },
      { type: 'iteration.started', iterationId: 5, trigger: 'loop', ts: 10 },
      { type: 'iteration.phase', iterationId: 5, phase: 'plan', ts: 20 },
      { type: 'iteration.phase', iterationId: 5, phase: 'plan', summary: '3 tasks', ts: 30 },
    ];
    expect(currentRun(control({ running: true, current: 5 }), events)).toMatchObject({ id: 5, phase: 'plan', phaseAt: 20, startedAt: 10, trigger: 'loop', summary: '3 tasks' });
    expect(currentRun(control(), events)).toBeNull();
    // Joined halfway: the run is there, and nothing about it is made up.
    expect(currentRun(control({ running: true, current: 9 }), events)).toMatchObject({ id: 9, phase: null, startedAt: null });
  });

  it.each([
    [{ looping: false }, 'ISL is stopped'],
    [{}, 'ISL is on, waiting for the next run'],
    [{ todayCount: 8, maxPerDay: 8 }, 'Finished for today'],
  ])('says why nothing is running: %o', async (over, title) => {
    render(<Now control={control(over)} />);
    expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument();
  });

  it('does not show a limit nobody set', () => {
    render(<Now control={control({ todayCount: 2 })} />);
    expect(screen.getByText('2 runs started today.')).toBeInTheDocument();
    expect(screen.queryByText(/100,?000/)).toBeNull();
  });

  it('warns when the last runs came to nothing, and opens the page that says why', async () => {
    api.iterations.mockResolvedValue([5, 4, 3, 2, 1].map(undone));
    const go = vi.fn();
    render(<Now control={control()} onNavigate={go} />);
    fireEvent.click(await screen.findByRole('button', { name: 'See why' }));
    expect(go).toHaveBeenCalledWith('runs');
  });

  it('does not call four undone runs a pattern', async () => {
    api.iterations.mockResolvedValue([4, 3, 2, 1].map(undone));
    render(<Now control={control()} />);
    expect(await screen.findByText('Plan 4')).toBeInTheDocument();
    expect(screen.queryByText(/None of the last/)).toBeNull();
  });
});

describe('does it need me', () => {
  const item = (n, over = {}) => ({ id: `run:${n}`, kind: 'run', level: 'urgent', title: `Problem ${n}`, to: 'runs', ...over });

  it('shows three things at most, and where the others are', async () => {
    api.inbox.mockResolvedValue({ items: [1, 2, 3, 4, 5].map((n) => item(n)), unavailable: [] });
    const go = vi.fn();
    render(<NeedsYou onNavigate={go} />);
    expect(await screen.findByText('Problem 3')).toBeInTheDocument();
    expect(screen.queryByText('Problem 4')).toBeNull();
    fireEvent.click(screen.getByText('Problem 1'));
    fireEvent.click(screen.getByRole('button', { name: /See all 5/ }));
    expect(go.mock.calls).toEqual([['iterations/1'], ['inbox']]); // the very run, not the list of them
  });

  it('does not promise that nothing is waiting when part of the list is missing', async () => {
    api.inbox.mockResolvedValue({ items: [], unavailable: ['reviews'] });
    render(<NeedsYou />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not read: reviews');
    expect(screen.queryByText('Nothing is waiting for you')).toBeNull();
  });
});

describe('is it helping', () => {
  it('says what will appear, instead of a row of zeros', async () => {
    api.digest.mockResolvedValue({ counts: { total: 0, committed: 0 }, totals: { files: 0 } });
    const { container } = render(<Helping />);
    expect(await screen.findByText(/No run in the last 7 days/)).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\b0\b/);
  });

  it('says in words what stayed in the code', async () => {
    api.digest.mockResolvedValue({ counts: { total: 9, committed: 1 }, totals: { files: 4 }, health: { score: 71 } });
    render(<Helping />);
    expect(await screen.findByText('1 change landed in the last 7 days.')).toBeInTheDocument();
    expect(screen.getByText(/9 runs were started. 4 files were changed./)).toBeInTheDocument();
    expect(screen.getByText('The health of the code is 71 out of 100.')).toBeInTheDocument();
  });
});
