import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';

const { api } = vi.hoisted(() => ({ api: {} }));
vi.mock('../../api.js', () => ({ api }));

import UserMenu from '../shell/UserMenu.jsx';
import AdminData from './AdminData.jsx';
import AdminMenu from './AdminMenu.jsx';
import AdminUsers from './AdminUsers.jsx';
import { navCatalog } from '../../nav.js';
import { invalidateResource } from '../../hooks.js';
import { choose, others } from '../../test/menus.js';
import { setLocale } from '../../i18n.js';
import AdminRoles from './AdminRoles.jsx';
import { RIGHTS } from '../../rights.js';
import { CAPABILITY_GROUPS, NEEDS, ROLE_CAPS } from '../../../../src/platform/capabilities.js';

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

  it('says what happens to the other devices', () => {
    open();
    expect(screen.getByRole('dialog').textContent).toContain('Your other devices are signed out');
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

describe('the databases', () => {
  const ask = async (sql) => {
    fireEvent.change(await screen.findByLabelText('Ask in SQL (read only)'), { target: { value: sql } });
    fireEvent.click(screen.getByRole('button', { name: 'Run the query' }));
  };
  beforeEach(() => Object.assign(api, {
    databases: vi.fn().mockResolvedValue({ databases: [{ id: 'platform', label: 'Platform', path: '/p.db', exists: true, sizeBytes: 4096 }] }),
    dbTables: vi.fn().mockResolvedValue({ tables: [{ name: 'users', rows: 2 }] }),
    dbRows: vi.fn().mockResolvedValue({ table: 'users', columns: [{ name: 'id', type: 'TEXT', pk: true }, { name: 'pass_hash', type: 'TEXT', pk: false, hidden: true }], rows: [{ id: 'u1', pass_hash: '(hidden)' }, { id: 'u2', pass_hash: null }], total: 2, limit: 50, offset: 0 }),
  }));

  it('say that a password is set, and that it cannot be shown', async () => {
    render(<AdminData />);
    fireEvent.click(await screen.findByRole('button', { name: /users/ }));
    expect((await screen.findByRole('row', { name: /u1/ })).textContent).toBe('u1hidden');
    expect(screen.getByRole('row', { name: /u2/ }).textContent).toBe('u2∅');
  });

  it('name what a query could not have, and call the answer cut only when it was', async () => {
    const rows = Array.from({ length: 500 }, (_, i) => ({ n: i }));
    api.dbQuery = vi.fn().mockResolvedValue({ rows, columns: ['n'], count: 500, capped: false, hidden: ['users.pass_hash'] });
    render(<AdminData />);
    await ask('SELECT 1');
    expect(await screen.findByText('500 rows')).toBeTruthy();
    expect(screen.getByText(/never shown/).textContent).toContain('users.pass_hash');
    api.dbQuery.mockResolvedValue({ rows, columns: ['n'], count: 500, capped: true, hidden: [] });
    await ask('SELECT 2');
    expect(await screen.findByText('First 500 rows')).toBeTruthy();
    expect(screen.queryByText(/never shown/)).toBeNull();
  });
});

describe('people', () => {
  const admin = { id: 'ann', role: 'admin' };
  const about = (more = {}) => ({
    user: person('bob', { rights: [], secondFactor: false }), sessions: [], keys: [], activity: [], may: { change: true, takeOver: true, administer: true, rights: Object.keys(RIGHTS) },
    projects: [{ id: 'shop', name: 'Shop', closed: false, role: 'operator', roleName: 'operator', from: 'usual', until: null, capabilities: [], usual: 'operator', usualName: 'operator', mayChange: true }], ...more,
  });
  beforeEach(() => {
    location.hash = '#/admin';
    Object.assign(api, {
      adminSecurity: vi.fn().mockResolvedValue({ secondFactor: 'nobody' }),
      adminRoles: vi.fn().mockResolvedValue({ roles: [{ id: 'viewer', name: 'viewer', capabilities: [], builtIn: true, held: 0 }, { id: 'release', name: 'Release manager', capabilities: [], builtIn: false, held: 1 }], groups: CAPABILITY_GROUPS, needs: NEEDS, rights: [] }),
      person: vi.fn().mockResolvedValue(about()),
      givePersonRole: vi.fn().mockResolvedValue({}), takePersonRole: vi.fn().mockResolvedValue({ removed: 1 }),
    });
  });
  const openBob = async (me = admin) => { render(<AdminUsers me={me} />); fireEvent.click(await screen.findByRole('button', { name: 'bob@example.com' })); return screen.findByRole('heading', { name: /bob@example.com/ }); };

  it('are found by a word, by kind and by state, and the choice stays in the address', async () => {
    render(<AdminUsers me={admin} />);
    await screen.findByRole('button', { name: 'bob@example.com' });
    history.replaceState(null, '', '#/admin?accounts=any%3AANN');
    cleanup();
    render(<AdminUsers me={admin} />);
    await screen.findByRole('button', { name: /^ann@example\.com/ });
    expect(screen.queryByRole('button', { name: 'bob@example.com' })).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('1 of 2 shown');
    fireEvent.click(screen.getByRole('button', { name: /^Filter/ }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Filter by Kind of account' }), { target: { value: 'user' } });
    expect(screen.getByText('Nothing matches these filters')).toBeTruthy();
    expect(decodeURIComponent(location.hash)).toContain('role:user');
  });

  it('are suspended together, never oneself, and one that is refused does not stop the others', async () => {
    api.users.mockResolvedValue([person('ann', { role: 'admin' }), person('bob'), person('cid'), person('dan', { status: 'disabled' })]);
    api.updateUser = vi.fn(async (id) => { if (id === 'bob') throw new Error('Something went wrong'); });
    render(<AdminUsers me={admin} />);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select all the rows shown' }));
    fireEvent.click(screen.getByRole('button', { name: 'Suspend (2)' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Suspend' }));
    await waitFor(() => expect(api.updateUser.mock.calls).toEqual([['bob', { status: 'disabled' }], ['cid', { status: 'disabled' }]]));
    expect(await screen.findByText('4 selected')).toBeTruthy(); // they stay ticked: one is still to be done
  });

  it('never lets the last administrator step down, or be suspended', async () => {
    api.person.mockResolvedValue(about({ user: person('ann', { role: 'admin', rights: Object.keys(RIGHTS) }), projects: [] }));
    render(<AdminUsers me={{ id: 'bob', role: 'admin' }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'ann@example.com' }));
    expect((await screen.findByLabelText(/Kind of account/)).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Suspend' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  });

  it('asks before it deletes an account', async () => {
    await openBob();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(api.deleteUser).not.toHaveBeenCalled();
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.deleteUser).toHaveBeenCalledWith('bob'));
  });

  it('sends only what was changed, and starts from no right for who was an administrator', async () => {
    await openBob();
    fireEvent.click(screen.getByLabelText(/^Data/));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.updateUser).toHaveBeenCalledWith('bob', { rights: ['data.manage'] }));
  });

  it('takes the rights of an administrator away with the kind of account', async () => {
    api.person.mockResolvedValue(about({ user: person('bob', { role: 'admin', rights: Object.keys(RIGHTS) }) }));
    await openBob();
    fireEvent.change(screen.getByLabelText(/Kind of account/), { target: { value: 'user' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.updateUser).toHaveBeenCalledWith('bob', { role: 'user', rights: [] }));
  });

  it('give and take away the role in one project, also until a day', async () => {
    await openBob();
    fireEvent.click(screen.getByRole('button', { name: 'Change the role in Shop' }));
    fireEvent.change(await screen.findByLabelText('Role'), { target: { value: 'release' } });
    fireEvent.change(screen.getByLabelText('Until (optional)'), { target: { value: '2099-01-31' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Save' })[1]);
    await waitFor(() => expect(api.givePersonRole).toHaveBeenCalledWith('bob', 'shop', 'release', '2099-01-31'));
  });

  it('show nothing to press on who may do more', async () => {
    api.person.mockResolvedValue(about({ may: { change: false, takeOver: false, administer: false, rights: ['users.manage'] }, projects: [] }));
    await openBob({ id: 'x', role: 'user', rights: ['users.manage'] });
    expect(screen.getByText(/This person may do more than you/)).toBeTruthy();
    expect(screen.getAllByRole('button').map((b) => b.textContent.trim())).toEqual(['All the people']);
  });
});

describe('the roles a company makes', () => {
  beforeEach(() => Object.assign(api, {
    adminRoles: vi.fn().mockResolvedValue({ roles: [{ id: 'viewer', name: 'viewer', description: '', capabilities: ROLE_CAPS.viewer, builtIn: true, held: 2 }, { id: 'release', name: 'Release manager', description: '', capabilities: ['project.read', 'deploy.promote'], builtIn: false, held: 1 }], groups: CAPABILITY_GROUPS, needs: NEEDS, rights: [] }),
    createRole: vi.fn().mockResolvedValue({ id: 'x' }), updateRole: vi.fn().mockResolvedValue({ id: 'release' }),
  }));

  it('begin from a copy, and what is ticked brings what it needs', async () => {
    render(<AdminRoles me={{ role: 'admin' }} />);
    await choose('Release manager', /^Duplicate/);
    expect(screen.getByLabelText('Name').value).toBe('Release manager 2');
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Helper' } });
    const reads = screen.getByLabelText('read the code and the changes');
    expect(reads.checked).toBe(false);
    fireEvent.click(screen.getByLabelText('ask the assistant'));
    expect([reads.checked, reads.disabled]).toEqual([true, true]);
    fireEvent.click(screen.getByLabelText('release the changes'));
    fireEvent.click(screen.getByRole('button', { name: 'Create the role' }));
    await waitFor(() => expect(api.createRole).toHaveBeenCalledWith({ name: 'Helper', description: '', capabilities: ['project.read', 'chat.use', 'code.read'] }));
  });

  it('are only read by who is not an administrator, and the ones of ISL are never changed', async () => {
    const { unmount } = render(<AdminRoles me={{ role: 'admin' }} />);
    const names = async (of) => (await others(of)).getAllByRole('button').map((b) => b.querySelector('.font-medium').textContent);
    expect(await names('Release manager')).toEqual(['Look at ISL as this role', 'Change', 'Duplicate']); // and not Delete: somebody has it
    expect(await names('Can look')).toEqual(['Look at ISL as this role', 'Duplicate']);
    unmount();
    render(<AdminRoles me={{ role: 'user', rights: ['users.manage'] }} />);
    await screen.findByRole('table');
    expect(screen.queryByRole('button')).toBeNull();
  });
});
