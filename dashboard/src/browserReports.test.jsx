import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { API_SHAPES } from './test/shapes.js';

const { api } = vi.hoisted(() => ({ api: {} }));
vi.mock('./api.js', () => ({ api }));

import { opened, report, reportError, start, stop, timed } from './browserReports.js';
import { ErrorBoundary } from './components/ErrorBoundary.jsx';
import BrowserReports from './components/ship/BrowserReports.jsx';
import { invalidateResource } from './hooks.js';
import { setLocale } from './i18n.js';

let send;
beforeEach(() => {
  setLocale('en');
  invalidateResource('*');
  for (const [k, v] of Object.entries(API_SHAPES)) api[k] = vi.fn().mockResolvedValue(v);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
  history.replaceState(null, '', '#/fleet?agent=secret');
  send = vi.fn().mockResolvedValue({ on: true });
  start(send);
});
afterEach(() => { stop(); vi.useRealTimers(); document.body.innerHTML = ''; });
const said = () => { vi.advanceTimersByTime(10_000); return send.mock.calls.flatMap(([list]) => list.map((r) => [r.kind, r.page, r.what])); };

it('tells what broke, together, and the same thing once a minute', async () => {
  reportError(new Error('Broken here'));
  reportError(new Error('Broken here'));
  window.dispatchEvent(new ErrorEvent('error', { error: new TypeError('x is not a function'), message: 'x is not a function' }));
  window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: new Error('Nobody caught it') }));
  expect(said()).toEqual([['error', 'fleet', 'Broken here'], ['error', 'fleet', 'x is not a function'], ['error', 'fleet', 'Nobody caught it']]);
  expect(send).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(60_000);
  reportError(new Error('Broken here'));
  expect(said()).toHaveLength(4);
});

it('does not call a defect what the server refused, a request left behind or a page of before an update', () => {
  reportError(Object.assign(new Error('You may not'), { status: 403 }));
  reportError(Object.assign(new Error('ISL does not answer'), { unreachable: true }));
  reportError(new DOMException('Left', 'AbortError'));
  reportError(new Error('Failed to fetch dynamically imported module: /assets/Fleet.js'));
  expect(said()).toEqual([]);
});

it('tells which answers kept somebody waiting, and not what was asked to be done', async () => {
  const after = (ms) => () => new Promise((r) => { setTimeout(() => r('answer'), ms); });
  const all = Promise.all([timed('/api/state', {}, after(500)), timed('/api/deploy/plan', {}, after(5000)), timed('/api/models/pull', { method: 'POST' }, after(5000))]);
  await vi.advanceTimersByTimeAsync(5000);
  expect(await all).toEqual(['answer', 'answer', 'answer']);
  expect(said()).toEqual([['answer', 'fleet', '/api/deploy/plan']]);
});

it('counts how long a page took from when it was asked for until there is something to read', () => {
  document.body.innerHTML = '<main><div class="skeleton"></div></main>';
  opened('deploy');
  vi.advanceTimersByTime(6000);
  document.body.innerHTML = '<main>Here</main>';
  vi.advanceTimersByTime(250);
  expect(said()).toEqual([['opening', 'deploy', '']]);
  expect(send.mock.calls[0][0][0].ms).toBeGreaterThanOrEqual(6000);
  opened('backlog');
  expect(said()).toHaveLength(1);
});

it('says nothing more when the company does not want it, or when nobody is in', async () => {
  send.mockResolvedValue({ on: false });
  report('freeze', { ms: 900 });
  expect(said()).toEqual([['freeze', 'fleet', '']]);
  await vi.advanceTimersByTimeAsync(0);
  reportError(new Error('Later'));
  expect(said()).toHaveLength(1);
});

it('tells of a view that broke', () => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
  const Broken = () => { throw new Error('No such field'); };
  render(<ErrorBoundary><Broken /></ErrorBoundary>);
  expect(said()).toEqual([['error', 'fleet', 'No such field']]);
  quiet.mockRestore();
});

it('shows them to who looks after ISL, who can put them away or stop collecting', async () => {
  vi.useRealTimers();
  const { rerender } = render(<BrowserReports mayChange />);
  expect(await screen.findByText('1 page error')).toBeInTheDocument();
  expect(screen.getByText('/api/deploy/plan')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Something broke'));
  const details = await screen.findByRole('dialog', { name: 'Something broke' });
  expect(details).toHaveTextContent('at Fleet (/assets/Fleet.js:1:20)');
  fireEvent.click(within(details).getByRole('button', { name: 'Put away' }));
  await waitFor(() => expect(api.forgetReports).toHaveBeenCalledWith(['a1']));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Stop collecting' })); });
  expect(api.wantReports).toHaveBeenCalledWith(false);
  rerender(<BrowserReports />);
  expect(screen.queryByRole('button', { name: 'Stop collecting' })).toBeNull();
});
