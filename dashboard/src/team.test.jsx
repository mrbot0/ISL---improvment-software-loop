import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { api, connectEvents, showing } from './api.js';
import { invalidateResource } from './hooks.js';
import { setLocale } from './i18n.js';
import { addressOf, shownTeam } from './team.js';
import ProjectSwitcher from './components/ProjectSwitcher.jsx';
import Projects from './views/Projects.jsx';

/** More projects at work together: the address says which one this page shows, and every request says it too. */
const answers = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
beforeEach(() => { setLocale('en'); history.replaceState(null, '', '/?project=lamp#/overview'); showing(null); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); invalidateResource('*'); showing(null); history.replaceState(null, '', '/'); });

it('every request and the live connection name the project in the address', async () => {
  const fetch = vi.fn(async () => answers({}));
  const opened = [];
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('WebSocket', class { constructor(url) { opened.push(url); } close() {} });
  await api.state();
  await api.readNotifications();
  connectEvents(() => {}, () => {})();
  expect(fetch.mock.calls.map(([, o]) => o.headers['x-isl-project'])).toEqual(['lamp', 'lamp']);
  expect(opened[0]).toMatch(/\/ws\?project=lamp$/);

  history.replaceState(null, '', '/#/overview');
  await api.state();
  connectEvents(() => {}, () => {})();
  expect(fetch.mock.lastCall[1].headers).toEqual({});
  expect(opened[1]).toMatch(/\/ws$/);
});

it('the address keeps the project, and loses it when it goes back to the main one', () => {
  expect(shownTeam()).toBe('lamp');
  expect([addressOf('new shop', '#/runs'), addressOf(null, '#/runs')]).toEqual(['/?project=new%20shop#/runs', '/#/runs']);
});

const project = (id) => ({ id, name: id, codePath: `/srv/${id}`, archived: false, contextReady: true, createdAt: Date.now() });
const row = (name) => within(screen.getByRole('heading', { name, level: 3 }).closest('li'));
it('a project is opened, or gets a team of its own, or sends it home', async () => {
  const state = { list: [project('shop'), project('lamp'), project('desk')], active: project('shop'), open: 'shop', teams: [{ id: 'lamp', state: 'up', working: false }], access: null };
  const asked = [];
  vi.stubGlobal('fetch', vi.fn(async (url, o) => { if (o?.method) asked.push(`${o.method} ${url}`); return answers(url === '/api/projects' ? state : { projects: [] }); }));
  render(<Projects user={{ role: 'admin' }} onSwitch={vi.fn()} toast={vi.fn()} />);
  await screen.findByRole('heading', { name: 'desk', level: 3 });
  expect(row('shop').queryByRole('button', { name: /team/i })).toBeNull();
  expect(row('lamp').getByText('has a team')).toBeTruthy();
  expect(row('lamp').queryByRole('button', { name: /^Archive/ })).toBeNull();
  fireEvent.click(row('desk').getByRole('button', { name: 'Give it a team: desk' }));
  await waitFor(() => expect(asked).toEqual(['POST /api/projects/desk/team']));
  await waitFor(() => expect(row('lamp').getByRole('button', { name: 'Send the team home: lamp' }).disabled).toBe(false));
  fireEvent.click(row('lamp').getByRole('button', { name: 'Send the team home: lamp' }));
  await waitFor(() => expect(asked).toEqual(['POST /api/projects/desk/team', 'DELETE /api/projects/lamp/team']));
});

it('the menu says who is at work only when they are more than one', () => {
  const { rerender } = render(<ProjectSwitcher projects={[project('shop'), project('lamp')]} active={project('shop')} atWork={['shop']} onSwitch={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: /^Switch project/ }));
  expect(screen.queryAllByText('has a team')).toHaveLength(0);
  rerender(<ProjectSwitcher projects={[project('shop'), project('lamp')]} active={project('shop')} atWork={['shop', 'lamp']} onSwitch={() => {}} />);
  expect(screen.queryAllByText('has a team')).toHaveLength(2);
});
