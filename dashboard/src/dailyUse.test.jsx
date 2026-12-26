import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';

const api = vi.hoisted(() => ({ savePreferences: vi.fn(async () => ({})) }));
vi.mock('./api.js', async (original) => ({ ...(await original()), api }));
const saved = vi.hoisted(() => []);
vi.mock('./components/saving.js', async (original) => ({ ...(await original()), saveFile: (name, content) => saved.push([name, content]) }));

import { connectEvents } from './api.js';
import { invalidateResource, useLook, useTheme } from './hooks.js';
import { forgetPrefs, takePrefs } from './prefs.js';
import { isSilent } from './quiet.js';
import { chartImage, tableRows, toCsv } from './components/saving.js';
import { accentRgb } from './components/charts.jsx';
import { SavedTable } from './components/Saved.jsx';
import { Scores } from './components/runs/ScoreRing.jsx';
import NoticeChoice, { grouped } from './components/runs/NoticeChoice.jsx';
import { arranged } from './components/metrics/Arrange.jsx';
import SinceLastVisit, { useLastVisit } from './components/metrics/SinceLastVisit.jsx';
import { ToastProvider } from './components/Toast.jsx';
import Logs from './views/Logs.jsx';

const HOUR = 3_600_000;
beforeEach(() => {
  for (const k of Object.keys(api)) if (k !== 'savePreferences') delete api[k];
  saved.length = 0;
  forgetPrefs();
  invalidateResource('*');
  localStorage.clear();
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('the look', () => {
  it('follows the system until somebody chooses, and then keeps the choice', () => {
    let light = true;
    const told = new Set();
    vi.stubGlobal('matchMedia', (query) => ({ get matches() { return query.includes('light') && light; }, addEventListener: (_, f) => told.add(f), removeEventListener: (_, f) => told.delete(f) }));
    const { result } = renderHook(() => useTheme());
    expect([result.current.theme, result.current.shown]).toEqual(['system', 'light']);
    light = false;
    act(() => told.forEach((f) => f()));
    expect(document.documentElement.dataset.theme).toBe('dark');
    act(() => result.current.toggle());
    expect(result.current.theme).toBe('light');
  });

  it('gives high contrast to who asked their system for it, until they say otherwise here', () => {
    vi.stubGlobal('matchMedia', (query) => ({ matches: query.includes('contrast'), addEventListener() {}, removeEventListener() {} }));
    const { result } = renderHook(() => useLook());
    expect(document.documentElement.dataset.contrast).toBe('high');
    act(() => { result.current.setContrast('normal'); result.current.setPalette('colourblind'); });
    expect(document.documentElement.dataset).toMatchObject({ contrast: 'normal', palette: 'colourblind' });
  });
});

describe('a connection that breaks', () => {
  it('asks for what it missed, from the last event it has read', () => {
    vi.useFakeTimers();
    const opened = [];
    vi.stubGlobal('WebSocket', class { constructor(url) { this.url = url; opened.push(this); } close() {} });
    const seen = [];
    const stop = connectEvents((e) => seen.push(e.type), () => {});
    const says = (ws, e) => ws.onmessage({ data: JSON.stringify(e) });
    says(opened[0], { type: 'hello', boot: 'b1', seq: 40, state: {} });
    says(opened[0], { type: 'proposal.created', seq: 41 });
    says(opened[0], { type: 'impl.token' });
    opened[0].onclose();
    vi.advanceTimersByTime(5000);
    expect(opened[0].url).toMatch(/\/ws$/);
    expect(opened[1].url).toMatch(/\/ws\?boot=b1&after=41$/);
    expect(seen).toEqual(['hello', 'proposal.created', 'impl.token']);
    stop();
  });
});

describe('a file to take away', () => {
  it('is a CSV that a spreadsheet reads as words, never as a formula', () => {
    expect(toCsv([['Name', 'n'], ['=HYPERLINK("x")', 3], ['-12.5', -4], ['a, "b"', null]])).toBe('﻿Name,n\r\n"\'=HYPERLINK(""x"")",3\r\n-12.5,-4\r\n"a, ""b""",\r\n');
  });

  it('has what the table says, the chosen value of a menu included, and not its buttons', () => {
    render(
      <SavedTable name="Models of the agents"><table><thead><tr><th>Agent</th><th>Model</th></tr></thead><tbody><tr>
        <td>Tests <button type="button">Pin</button></td><td><select defaultValue="b"><option value="a">small</option><option value="b">big</option></select></td>
      </tr><tr><td><button type="button">Docs</button></td><td><svg /></td></tr></tbody></table></SavedTable>,
    );
    expect(tableRows(screen.getByRole('table'))).toEqual([['Agent', 'Model'], ['Tests', 'big'], ['Docs', '']]);
    fireEvent.click(screen.getByRole('button', { name: 'Save "Models of the agents" as CSV' }));
    expect(saved[0][0]).toMatch(/^models-of-the-agents-\d{4}-\d\d-\d\d\.csv$/);
  });

  it('draws a chart again, with its title and nothing that could be read as a tag', () => {
    const { svg } = chartImage({ kind: 'bars', title: '<b>Tokens', rows: [{ label: 'a & b', value: 5, accent: 'sky' }] }, accentRgb);
    const read = new DOMParser().parseFromString(svg, 'image/svg+xml');
    expect(read.querySelector('parsererror')).toBeNull();
    expect([...read.querySelectorAll('text')].map((t) => t.textContent)).toEqual(['<b>Tokens', 'a & b', '5']);
    expect(chartImage({ kind: 'lines', title: 'x', rows: [{ s: 1 }, { s: 3 }], series: [{ key: 's', accent: 'emerald' }] }, accentRgb).svg).not.toContain('NaN');
  });
});

describe('the score of a run', () => {
  const scores = { total: 82, review: 80, security: 90, regression: 80, test: null, workbench: 78 };
  const rule = { weights: { review: 0.2, security: 0.2, regression: 0.3, test: 0.15, workbench: 0.15 }, bar: 60, floors: { review: 55 } };

  it('says how it was made, with the parts that add up to it', () => {
    render(<Scores scores={scores} rule={rule} phases={[{ phase: 'review', summary: 'Two small remarks' }]} />);
    fireEvent.click(screen.getByRole('button', { name: /Total/ }));
    const points = within(screen.getByRole('table')).getAllByRole('row').slice(1).map((r) => Number(r.lastChild.textContent));
    expect(points).toHaveLength(4);
    expect(Math.round(points.reduce((a, b) => a + b))).toBe(82);
    expect(screen.getByText(/Not counted, because they gave no mark/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Review/ }));
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText('Two small remarks')).toBeTruthy();
    expect(screen.getByText(/Below 55 the changes would have been undone/)).toBeTruthy();
  });

  it('does not invent the weights of a run that did not keep them', () => {
    render(<Scores scores={scores} />);
    fireEvent.click(screen.getByRole('button', { name: /Total/ }));
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText(/before ISL kept the weights/)).toBeTruthy();
  });
});

describe('notifications', () => {
  it('puts the equal ones together, with the newest in front', () => {
    const n = (id, title) => ({ id, ts: id, kind: 'system', severity: 'info', title });
    expect(grouped([n(4, 'A'), n(3, 'B'), n(2, 'A'), n(1, 'A')]).map((g) => [g.id, g.count, g.first])).toEqual([[4, 3, 1], [3, 1, 3]]);
  });

  it('lets a person leave out a kind and choose the hours of silence', () => {
    render(<NoticeChoice />);
    const boxes = screen.getAllByRole('checkbox');
    fireEvent.click(boxes[0]);
    fireEvent.change(screen.getByLabelText('from'), { target: { value: '22:00' } });
    fireEvent.change(screen.getByLabelText('to'), { target: { value: '07:00' } });
    expect(boxes[0].checked).toBe(false);
    const last = api.savePreferences.mock.calls.at(-1)[0].quiet;
    expect(last).toMatchObject({ from: '22:00', to: '07:00' });
    expect(last.kinds).toHaveLength(1);
    expect(isSilent(last, new Date(2026, 0, 1, 23))).toBe(true);
    expect(isSilent(last, new Date(2026, 0, 1, 12))).toBe(false);
  });
});

describe('the home', () => {
  it('keeps the order given, and shows a panel that came later', () => {
    const panels = ['a', 'b', 'c', 'new'].map((id) => ({ id }));
    expect(arranged(panels, { order: ['c', 'a', 'b'], hidden: ['a'] }).map((p) => p.id + (p.off ? '-' : ''))).toEqual(['c', 'a-', 'b', 'new']);
  });

  it('says what changed since the last visit, and only after a real absence', async () => {
    takePrefs({ seen: { shop: Date.now() - 5 * HOUR, other: Date.now() - 10 * 60_000 } });
    const away = renderHook(() => useLastVisit('shop'));
    expect(Date.now() - away.result.current).toBeGreaterThan(4 * HOUR);
    expect(renderHook(() => useLastVisit('other')).result.current).toBeNull();

    api.digestSince = vi.fn(async () => ({ counts: { total: 3, committed: 2, blocked: 1, errored: 0, interrupted: 0 }, arrived: { proposals: 1, backlog: 0, warnings: 0 }, health: { score: 80, delta: 4 }, highlights: [{ id: 9, title: 'Faster search' }] }));
    const go = vi.fn();
    render(<SinceLastVisit since={away.result.current} onNavigate={go} />);
    fireEvent.click(await screen.findByRole('button', { name: '2 changes landed' }));
    expect(go).toHaveBeenCalledWith('iterations?status=committed');
    expect(screen.getByText('health 76 → 80')).toBeTruthy();
    expect(screen.queryByText(/backlog/)).toBeNull();
  });
});

describe('the log', () => {
  const line = (id, more) => ({ id, ts: id * 1000, level: 'info', source: 'verifier', message: `line ${id}`, ...more });

  it('shows the lines of one run, leads to it, and can be downloaded whole', async () => {
    location.hash = '#/logs?run=7';
    api.logs = vi.fn(async () => [line(1, { runId: 7 }), line(2, { runId: 7 })]);
    render(<ToastProvider><Logs logs={[line(3, { runId: 8 }), line(4, { runId: 7, agentId: 'tests' })]} /></ToastProvider>);
    await waitFor(() => expect(screen.getAllByRole('link', { name: 'Open run #7' })).toHaveLength(2));
    expect(screen.queryByText('line 3')).toBeNull();
    expect(screen.queryByText('line 4')).toBeNull(); // a line of an agent has the number of its own start, not of a run
    expect(api.logs.mock.calls[0][0]).toMatchObject({ run: 7 });
    fireEvent.click(screen.getByRole('button', { name: /Download/ }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0][1].split('\n').map((l) => l.split('\t').at(-1))).toEqual(['line 1', 'line 2']);
  });
});
