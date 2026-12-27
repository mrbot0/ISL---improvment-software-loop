import { describe, expect, it, vi, afterEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import * as server from '../../src/platform/capabilities.js';
import { RIGHTS as SERVER_RIGHTS } from '../../src/platform/rights.js';
import { api } from './api.js';
import PasswordAgain from './components/PasswordAgain.jsx';
import { browserName } from './components/Sessions.jsx';
import { applyDashboardConfig, navCatalog } from './nav.js';
import { CAPABILITIES, GROUPS, RIGHTS, ROLES, hasRight, roleName } from './rights.js';
import { setLocale } from './i18n.js';

afterEach(() => vi.unstubAllGlobals());
const answer = (status, body) => ({ ok: status < 400, status, json: async () => body });

describe('what somebody may do', () => {
  it('has words for everything the server can allow, and for nothing else', () => {
    expect(Object.keys(CAPABILITIES)).toEqual([...server.CAPABILITIES]);
    expect(Object.keys(GROUPS)).toEqual(Object.keys(server.CAPABILITY_GROUPS));
    expect(Object.keys(ROLES).sort()).toEqual(Object.keys(server.ROLE_CAPS).sort());
    expect(Object.keys(RIGHTS)).toEqual([...SERVER_RIGHTS]);
  });

  it('calls a role of the company as the company does', () => {
    setLocale('en');
    expect([roleName('viewer', 'viewer'), roleName('release', 'Release manager'), roleName(null)]).toEqual(['Can look', 'Release manager', 'No role']);
    expect([hasRight({ role: 'admin' }, 'data.manage'), hasRight({ role: 'user', rights: ['audit.view'] }, 'data.manage')]).toEqual([true, false]);
  });

  it('leaves out of the menu the pages that would only be refused', () => {
    const auditor = (c) => server.ROLE_CAPS.auditor.includes(c);
    const tabs = applyDashboardConfig(false, {}, auditor).flatMap((g) => g.items).flatMap((p) => p.tabs.map((t) => t.id));
    expect(tabs).not.toContain('explorer');
    expect(tabs).not.toContain('logs');
    expect(tabs).toContain('governance');
    expect(navCatalog(false).flatMap((g) => g.items).map((p) => p.id)).not.toContain('admin');
  });

  it('names a browser with two words', () => {
    expect(browserName('Mozilla/5.0 (Windows NT 10.0; Win64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36 Edg/140.0')).toBe('Edge, Windows');
    expect(browserName('curl/8')).toBe('curl/8');
  });
});

describe('the password again', () => {
  const serve = () => {
    let proved = false;
    const fetch = vi.fn(async (url, { body } = {}) => {
      if (url === '/api/auth/confirm') { proved = JSON.parse(body).password === 'right'; return proved ? answer(200, { ok: true }) : answer(400, { error: 'Current password is incorrect' }); }
      return proved ? answer(200, { id: 'made' }) : answer(403, { error: 'Type your password again to do this.', needsPassword: true });
    });
    vi.stubGlobal('fetch', fetch);
    return fetch;
  };

  it('is asked once for two requests, and then both are done', async () => {
    setLocale('en');
    const fetch = serve();
    render(<PasswordAgain user={{ email: 'ann@example.com' }} />);
    const asked = Promise.all([api.createRole({ name: 'a' }), api.createRole({ name: 'b' })]);
    const field = await screen.findByLabelText('Your password');
    fireEvent.change(field, { target: { value: 'wrong' } });
    fireEvent.click(screen.getByRole('button', { name: 'Go on' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    fireEvent.change(field, { target: { value: 'right' } });
    fireEvent.click(screen.getByRole('button', { name: 'Go on' }));
    expect(await asked).toEqual([{ id: 'made' }, { id: 'made' }]);
    expect(fetch.mock.calls.filter(([url]) => url === '/api/auth/confirm')).toHaveLength(2);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('is not typed: nothing is done, and it is said', async () => {
    setLocale('en');
    const fetch = serve();
    render(<PasswordAgain user={{ email: 'ann@example.com' }} />);
    const asked = api.createRole({ name: 'a' }).catch((e) => e.message);
    await screen.findByRole('dialog');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Cancel' })); });
    expect(await asked).toBe('Type your password again to do this.');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
