import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const kept = vi.hoisted(() => ({ value: 30, set: vi.fn() }));
vi.mock('../prefs.js', async (real) => ({ ...(await real()), usePref: () => [kept.value, kept.set] }));
const { default: Period } = await import('./Period.jsx');
const { periodOf, stretch } = await import('./period.js');
const { addDays, dayStart, dayText } = await import('../dates.js');

const at = (text, hour = 12) => dayStart(text) + hour * 3_600_000;

describe('the period', () => {
  it('is whole days of who looks, and ends now when it reaches today', () => {
    const p = periodOf(7, at('2026-12-29'));
    expect([dayText(p.from), dayText(p.to - 1), p.end, p.days]).toEqual(['2026-12-23', '2026-12-29', at('2026-12-29'), 7]);
    expect([p.query, p.key]).toEqual([{ from: p.from, to: p.to }, '2026-12-23..2026-12-29']);
    expect([p.before.to, p.before.to - p.before.from]).toEqual([p.from, p.end - p.from]); // as much time, up to the same hour
  });

  it('is two dates, both included, when somebody chose them', () => {
    const p = periodOf({ from: '2026-11-01', to: '2026-11-30' }, at('2026-12-29'));
    expect([p.days, p.end === p.to, dayText(p.to)]).toEqual([30, true, '2026-12-01']);
    expect(dayText(p.before.from)).toBe('2026-10-02');
    expect(periodOf(12, at('2026-12-29')).chosen).toBe(30); // something nobody can choose
  });

  it('goes over the change of the hour without losing a day', () => {
    for (const day of ['2026-03-28', '2026-10-24']) expect(dayText(addDays(dayStart(day), 2))).toBe(day.replace(/\d\d$/, (d) => String(Number(d) + 2)));
  });

  it('says the year only when it is not this one', () => {
    const y = new Date().getFullYear();
    expect(stretch(dayStart(`${y}-02-03`), dayStart(`${y}-02-04`))).not.toContain(String(y));
    expect(stretch(dayStart(`${y - 1}-12-30`), dayStart(`${y}-01-03`))).toMatch(new RegExp(`${y - 1}.*${y}`));
  });
});

describe('choosing it', () => {
  beforeEach(() => { kept.value = 30; kept.set.mockClear(); });

  it('takes one of the usual ones, or two dates', () => {
    render(<Period compared />);
    expect(screen.getByRole('button', { name: 'Last 30 days' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/^compared with /)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Last 7 days' }));
    expect(kept.set).toHaveBeenLastCalledWith(7);
    fireEvent.click(screen.getByRole('button', { name: 'Other dates' }));
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-10-05' } });
    fireEvent.change(screen.getByLabelText('To, included'), { target: { value: '2026-10-01' } });
    expect(screen.getByRole('alert')).toHaveTextContent('The first day comes after the last one');
    expect(screen.getByRole('button', { name: 'Show' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('To, included'), { target: { value: '2026-10-20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(kept.set).toHaveBeenLastCalledWith({ from: '2026-10-05', to: '2026-10-20' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes with Esc and gives the focus back', () => {
    render(<Period />);
    fireEvent.click(screen.getByRole('button', { name: 'Other dates' }));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Other dates' })).toHaveFocus();
  });
});
