import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { mockApi, VIEW_PROPS } from './test/fixtures.js';

const socket = { emit: null };
const shape = {
  control: VIEW_PROPS.control, metrics: VIEW_PROPS.metrics, agents: VIEW_PROPS.agents, proposals: VIEW_PROPS.proposals, managers: VIEW_PROPS.managers,
  logs: [], runs: [], notifications: VIEW_PROPS.notifications, iteration: VIEW_PROPS.iteration, plans: VIEW_PROPS.plans, codeStats: VIEW_PROPS.codeStats,
  deploy: VIEW_PROPS.deploy, repo: VIEW_PROPS.repo,
  // An old run, stored: it must not be announced again at every page load.
  events: [{ id: 5, type: 'iteration.finished', ts: 1, iterationId: 3, status: 'committed', total: 80 }],
};
vi.mock('./api.js', () => {
  const base = mockApi();
  const own = {
    me: async () => ({ user: { id: 'u', email: 'op@example.com', role: 'admin' } }),
    state: async () => shape,
    projects: async () => ({ list: [{ id: 'a', name: 'Shop' }], active: { id: 'a', name: 'Shop' }, access: { role: 'owner', roleName: 'owner', capabilities: ['project.read', 'code.read', 'loop.run', 'chat.use'] } }),
    dashboardConfig: async () => ({ hidden: ['cloud'], labels: {}, defaultView: 'overview' }),
    preferences: async () => ({}),
  };
  return {
    api: new Proxy({}, { get: (_t, k) => own[k] || base[k] }),
    connectEvents: (onEvent, onStatus) => { socket.emit = onEvent; onStatus('online'); return () => {}; },
    streamChat: async function* none() { /* no conversation */ },
  };
});

import App, { toastFor } from './App.jsx';
import { ToastProvider } from './components/Toast.jsx';
import { setLocale } from './i18n.js';

const start = async (hash = '') => {
  location.hash = hash;
  render(<ToastProvider><App /></ToastProvider>);
  await screen.findByRole('navigation', { name: 'Main menu' }, { timeout: 5000 });
};

beforeEach(() => { setLocale('en'); localStorage.clear(); });

describe('App', () => {
  it('opens a page by its old address, on the right tab', async () => {
    await start('#/repair');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('Run the app');
    expect(screen.getByRole('tab', { selected: true }).textContent).toContain('Diagnose & repair');
  });

  it('goes to a page from the menu, and to another tab from the bar', async () => {
    await start();
    fireEvent.click(screen.getAllByRole('button', { name: /^Runs/ })[0]); // the menu; the bar for phones comes after it
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('Runs');
    fireEvent.click(screen.getByRole('tab', { name: /Compare/ }));
    await waitFor(() => expect(location.hash).toContain('compare'));
  });

  it('says so when the administrator hid the page someone asks for', async () => {
    await start('#/cloud');
    expect(screen.getByText('This page is hidden by your administrator.')).toBeTruthy();
  });

  it('does not blame the administrator for an address that never existed, and shows the way out', async () => {
    await start('#/no-such-page');
    expect(screen.getByText('There is no page at this address.')).toBeTruthy();
    expect(screen.queryByText(/hidden by your administrator/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Go to Overview' }));
    await waitFor(() => expect(location.hash).toBe('#/overview'));
  });

  it('announces what happens now, and not what is only being loaded', async () => {
    await start();
    expect(screen.queryByText('Run finished')).toBeNull();
    act(() => socket.emit({ type: 'iteration.finished', ts: Date.now(), iterationId: 44, status: 'rolled_back', total: 51 }));
    expect(await screen.findByText('Run finished')).toBeTruthy();
    expect(screen.getAllByText(/#44 rolled back · 51/).length).toBeGreaterThan(0);
  });

  it('opens the search with the keyboard', async () => {
    await start();
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(screen.getByRole('combobox', { name: 'Search or run…' })).toBeTruthy();
  });
});

describe('toastFor', () => {
  it('interrupts only for what a person would want to know', () => {
    expect(toastFor({ type: 'impl.tool' })).toBeNull();
    expect(toastFor({ type: 'manager.message', severity: 'info' })).toBeNull();
    expect(toastFor({ type: 'manager.message', severity: 'critical', from: 'Risk', to: 'operator', title: 'x' }).type).toBe('error');
  });
});
