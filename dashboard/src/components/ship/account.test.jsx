import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';

const { api } = vi.hoisted(() => ({ api: {} }));
vi.mock('../../api.js', () => ({ api }));

import UserMenu from '../shell/UserMenu.jsx';
import AdminMenu from './AdminMenu.jsx';
import AdminUsers from './AdminUsers.jsx';
import { navCatalog } from '../../nav.js';
import { invalidateResource } from '../../hooks.js';
import { setLocale } from '../../i18n.js';

const noop = () => {};
const person = (id, more = {}) => ({ id, email: `${id}@example.com`, name: '', role: 'user', status: 'active', hasPassword: true, createdAt: 1, updatedAt: 1, lastLogin: null, ...more });

beforeEach(() => {
  setLocale('en');
  Object.assign(api, {
    changePassword: vi.fn().mockResolvedValue({ ok: true }),
    adminDashboardConfig: vi.fn().mockResolvedValue({ hidden: [], labels: {}, defaultView: 'overview' }),
    saveDashboardConfig: vi.fn().mockResolvedValue({ ok: true }),
    users: vi.fn().mockResolvedValue([person('ann', { role: 'admin' }), person('bob')]),
    deleteUser: vi.fn().mockResolvedValue({ ok: true }),
    updateUser: vi.fn().mockResolvedValue({ ok: true }),
  });
  invalidateResource('*');
});

describe('changing your own password', () => {
  const open = () => {
    render(<UserMenu user={{ email: 'ann@example.com' }} role="owner" theme="dark" setTheme={noop} density="comfortable" setDensity={noop} locale="en" setLocale={noop} wsStatus="online" onShortcuts={noop} onLogout={noop} />);
    fireEvent.click(screen.getByRole('button', { name: 'Your account' }));
    fireEvent.click(screen.getByText('Change password'));
    return within(screen.getByRole('dialog', { name: 'Change password' }));
  };
  const fill = (d, current, next, repeat = next) => {
    fireEvent.change(d.getByLabelText('Current password'), { target: { value: current } });
    fireEvent.change(d.getByLabelText('New password'), { target: { value: next } });
    fireEvent.change(d.getByLabelText('New password, again'), { target: { value: repeat } });
    fireEvent.click(d.getByRole('button', { name: 'Change password' }));
  };

  it('tells a password manager what each field is', async () => {
    const d = open();
    expect(d.getByLabelText('Current password').getAttribute('autocomplete')).toBe('current-password');
    expect(d.getByLabelText('New password').getAttribute('autocomplete')).toBe('new-password');
    expect(screen.getByRole('dialog').querySelector('[autocomplete=username]').value).toBe('ann@example.com');
    expect(await axe(screen.getByRole('dialog'), { rules: { 'color-contrast': { enabled: false } } })).toHaveNoViolations();
  });

  it('shows a mistake next to its field and sends nothing', () => {
    const d = open();
    fill(d, 'old-one-1', 'short');
    expect(d.getByRole('alert').textContent).toBe('Use at least 8 characters.');
    expect(d.getByLabelText('New password').getAttribute('aria-invalid')).toBe('true');
    fill(d, 'old-one-1', 'long-enough', 'something-else');
    expect(d.getByRole('alert').textContent).toBe('The two passwords are different.');
    expect(api.changePassword).not.toHaveBeenCalled();
  });

  it('puts the refusal of the server next to the current password', async () => {
    api.changePassword.mockRejectedValue(new Error('Current password is incorrect'));
    const d = open();
    fill(d, 'wrong-one', 'long-enough');
    expect((await d.findByRole('alert')).textContent).toBe('This is not your current password.');
    expect(d.getByLabelText('Current password').getAttribute('aria-invalid')).toBe('true');
  });

  it('closes when it is done', async () => {
    fill(open(), 'old-one-1', 'long-enough');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.changePassword).toHaveBeenCalledWith('old-one-1', 'long-enough');
  });
});

describe('the menu everybody sees', () => {
  it('hides a page with all its tabs, and keeps no empty name', async () => {
    const page = navCatalog(true).flatMap((g) => g.items).find((p) => p.tabs.length > 1 && p.id === 'deploy') || navCatalog(true).flatMap((g) => g.items).find((p) => p.tabs.length > 1);
    render(<AdminMenu />);
    const name = await screen.findByLabelText(`Another name for ${page.label}`);
    fireEvent.change(name, { target: { value: '  ' } });
    fireEvent.click(within(name.closest('li')).getAllByRole('checkbox')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.saveDashboardConfig).toHaveBeenCalled());
    const sent = api.saveDashboardConfig.mock.calls[0][0];
    expect(sent.hidden.sort()).toEqual(page.tabs.map((t) => t.id).sort());
    expect(sent.labels).toEqual({});
  });
});

describe('people', () => {
  it('never lets the last administrator step down', async () => {
    render(<AdminUsers me={{ id: 'bob' }} />);
    expect((await screen.findByLabelText('Role of ann@example.com')).disabled).toBe(true);
    expect(screen.getByLabelText('Role of bob@example.com').disabled).toBe(false);
  });

  it('asks before it deletes an account', async () => {
    render(<AdminUsers me={{ id: 'ann' }} />);
    const row = (await screen.findByLabelText('Role of bob@example.com')).closest('tr');
    fireEvent.click(within(row).getByRole('button', { name: 'Delete' }));
    expect(api.deleteUser).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.deleteUser).toHaveBeenCalledWith('bob'));
  });
});
