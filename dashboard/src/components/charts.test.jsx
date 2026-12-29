import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { AreaChart, BarChart, Change, Donut, Kpi, Sparkline } from './charts.jsx';

const figure = () => screen.getByRole('img').getAttribute('aria-label');
const drawnBadly = (c) => /NaN|Infinity|undefined/.test(c.innerHTML);

describe('charts', () => {
  const series = [{ key: 'score', accent: 'info', label: 'Score' }];

  it('says the real figures of a line', () => {
    const { container } = render(<AreaChart label="Health" data={[{ score: 40 }, { score: 72 }, { score: 61 }]} series={series} max={100} />);
    expect(figure()).toBe('Health. Score: from 40 to 61, lowest 40, highest 72');
    expect(drawnBadly(container)).toBe(false);
  });

  it('draws a single reading as a level, and does not call it a trend', () => {
    const { container } = render(<AreaChart data={[{ score: 40 }]} series={series} at={() => 'Monday'} />);
    expect(figure()).toBe('Score: 40');
    expect(container.querySelector('polyline')).toBeNull();
    expect(screen.getAllByText('Monday')).toHaveLength(1);
    expect(drawnBadly(container)).toBe(false);
  });

  it('survives a point without a figure', () => {
    const { container } = render(<AreaChart data={[{ score: null }, {}, { score: 3 }]} series={series} />);
    expect(drawnBadly(container)).toBe(false);
  });

  it.each([
    ['AreaChart', <AreaChart key="a" data={[]} series={series} />],
    ['AreaChart without data', <AreaChart key="b" series={series} />],
    ['BarChart', <BarChart key="c" rows={[]} />],
    ['Donut', <Donut key="d" segments={[]} />],
    ['Donut of zeros', <Donut key="e" segments={[{ label: 'Kept', value: 0 }]} />],
  ])('%s with nothing to draw says so', (_name, chart) => {
    render(chart);
    expect(screen.getByText('No data yet')).toBeInTheDocument();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('gives bars and rings a sentence with every part', () => {
    const { container, unmount } = render(<BarChart label="Tokens" rows={[{ label: 'Review', value: 1200 }, { label: 'Tests', value: 0 }]} />);
    expect(figure()).toBe('Tokens. Review: 1,200. Tests: 0');
    expect(drawnBadly(container)).toBe(false);
    unmount();
    render(<Donut label="Runs" segments={[{ label: 'Kept', value: 3 }, { label: 'Undone', value: 1 }, { label: 'Never', value: 0 }]} />);
    expect(figure()).toBe('Runs. Kept: 3. Undone: 1');
  });

  it('draws no trend out of one point', () => {
    const { container, rerender } = render(<Sparkline data={[4]} />);
    expect(container.firstChild).toBeNull();
    rerender(<Sparkline data={[4, 9]} label="Runs" />);
    expect(figure()).toBe('Runs: from 4 to 9, lowest 4, highest 9');
  });
});

/** The browser of the tests has no pointer events: a mouse event with their name and what they carry. */
const pointer = (el, type, x, pointerType = 'mouse') => fireEvent(el, Object.assign(new MouseEvent(type, { bubbles: true, clientX: x }), { pointerType }));

describe('reading a line', () => {
  const day = (n) => ['Mon', 'Tue', 'Wed', 'Thu'][n - 1];
  const data = [{ t: 1, v: 10 }, { t: 2, v: 40 }, { t: 3, v: null }, { t: 4, v: 30 }];
  const series = [{ key: 'v', accent: 'info', label: 'Score' }];
  const drawn = (more) => render(<AreaChart label="Health" data={data} series={series} max={100} at={(d) => day(d.t)} {...more} />);
  const reading = (c) => c.querySelector('[data-reading]')?.textContent ?? null;
  const line = () => screen.getByRole('slider', { name: 'Health, point by point' });

  it('writes the scale beside it, and the days below', () => {
    const { container } = drawn();
    for (const n of ['0', '25', '50', '75', '100']) expect(within(container).getAllByText(n).length).toBeGreaterThan(0);
    expect(screen.getByText('Mon')).toBeInTheDocument();
    expect(screen.getByText('Thu')).toBeInTheDocument();
  });

  it('gives the exact figure with the arrows, says it aloud, and goes away with Esc', () => {
    const { container } = drawn();
    expect(reading(container)).toBeNull();
    fireEvent.focus(line());
    expect(reading(container)).toBe('Thu30Score');
    expect(line()).toHaveAttribute('aria-valuetext', 'Thu. Score: 30');
    fireEvent.keyDown(line(), { key: 'ArrowLeft' });
    expect(line()).toHaveAttribute('aria-valuetext', 'Wed. Score: not measured');
    fireEvent.keyDown(line(), { key: 'Home' });
    expect(reading(container)).toBe('Mon10Score');
    fireEvent.keyDown(line(), { key: 'Escape' });
    expect(reading(container)).toBeNull();
  });

  it('gives it under the pointer, and a press opens that point', () => {
    const onPoint = vi.fn();
    const { container } = drawn({ onPoint, pointHint: 'Press to open' });
    line().parentElement.getBoundingClientRect = () => ({ left: 0, width: 300 });
    pointer(line(), 'pointermove', 110);
    expect(reading(container)).toBe('Tue40ScorePress to open');
    fireEvent.click(line());
    expect(onPoint).toHaveBeenCalledWith(data[1], 1);
    pointer(line(), 'pointerout', 400);
    expect(reading(container)).toBeNull();
    fireEvent.keyDown(line(), { key: 'End' });
    fireEvent.keyDown(line(), { key: 'Enter' });
    expect(onPoint).toHaveBeenLastCalledWith(data[3], 3);
  });

  it('with a finger the first touch reads and the second opens', () => {
    const onPoint = vi.fn();
    drawn({ onPoint });
    line().parentElement.getBoundingClientRect = () => ({ left: 0, width: 300 });
    const touch = () => { pointer(line(), 'pointerdown', 100, 'touch'); fireEvent.click(line()); };
    touch();
    expect(onPoint).not.toHaveBeenCalled();
    touch();
    expect(onPoint).toHaveBeenCalledTimes(1);
  });

  it('cuts the line where nothing was measured', () => {
    const { container } = drawn();
    expect(container.querySelectorAll('polyline')).toHaveLength(1);
    expect(container.querySelectorAll('[data-dot]')).toHaveLength(1);
  });

  it('shows the line to reach, what happened meanwhile and the period before', () => {
    const marks = [{ t: 2, kind: 'release', text: 'Release with 2 changes', day: '2 Dec' }, { t: 2.01, kind: 'rules', text: 'Changed: the prices', day: '2 Dec' }, { t: 9, kind: 'model', text: 'later', day: '9 Dec' }];
    const { container } = drawn({ span: { from: 1, to: 4 }, goal: { value: 80, label: 'Objective' }, marks, before: { rows: [{ t: 1, v: 5 }, { t: 4, v: 9 }], label: 'November' } });
    expect(screen.getByRole('img', { name: /Objective: 80$/ })).toBeInTheDocument();
    expect(container.querySelectorAll('[data-goal]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-mark]')).toHaveLength(1); // two things of the same moment are one sign, and the one outside is not drawn
    expect(container.querySelectorAll('polyline')).toHaveLength(2);
    expect(screen.getByText('November')).toBeInTheDocument();
    fireEvent.focus(line());
    fireEvent.keyDown(line(), { key: 'Home' });
    expect(reading(container)).toBe('Mon10Score5November');
    fireEvent.keyDown(line(), { key: 'ArrowRight' });
    expect(line().getAttribute('aria-valuetext')).toBe('Tue. Score: 40. Release with 2 changes. Changed: the prices');
    expect(screen.getByText('3 things changed meanwhile')).toBeInTheDocument();
  });

  it('gives the same numbers in a table', () => {
    drawn();
    expect(screen.queryByRole('table')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'The numbers of "Health"' }));
    expect(within(screen.getByRole('table')).getAllByRole('row').slice(1).map((r) => r.textContent.replace('Score', ''))).toEqual(['Thu30', 'Wed—', 'Tue40', 'Mon10']);
  });
});

describe('a figure against the one before', () => {
  const said = (props) => { const { container, unmount } = render(<Change {...props} />); const out = [container.textContent, container.querySelector('.text-good') ? 'good' : container.querySelector('.text-bad') ? 'bad' : null, container.querySelector('svg')?.getAttribute('aria-label') ?? null]; unmount(); return out; };

  it('says how much, which way, and whether that is good', () => {
    expect(said({ now: 60, before: 50, better: 'up' })).toEqual(['20%before: 50', 'good', 'more than before']);
    expect(said({ now: 60, before: 50, better: 'down' })).toEqual(['20%before: 50', 'bad', 'more than before']);
    expect(said({ now: 40, before: 50, better: 'up', points: true })).toEqual(['10before: 50', 'bad', 'less than before']);
    expect(said({ now: 60, before: 50 })).toEqual(['20%before: 50', null, 'more than before']);
    expect(said({ now: 5, before: 0, better: 'up' })).toEqual(['before: 0', 'good', 'more than before']);
    expect(said({ now: 5, before: 5, better: 'up' })).toEqual(['the same as before', null, null]);
  });

  it('is left out when there is nothing to compare with', () => {
    const { container } = render(<Kpi label="Runs" value="3" change={{ now: 3, before: null }} />);
    expect(container.textContent).toBe('Runs3');
  });
});
