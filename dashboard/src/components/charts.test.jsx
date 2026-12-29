import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AreaChart, BarChart, Donut, Sparkline } from './charts.jsx';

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
    const { container } = render(<AreaChart data={[{ score: 40 }]} series={series} ends={['Monday', 'Monday']} />);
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
