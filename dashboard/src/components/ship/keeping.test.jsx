import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { API_SHAPES } from '../../test/shapes.js';

const { api } = vi.hoisted(() => ({ api: {} }));
vi.mock('../../api.js', () => ({ api }));

import AdminBackups from './AdminBackups.jsx';
import AdminUsers from './AdminUsers.jsx';
import Security from '../../views/Security.jsx';
import Webhooks from '../rules/Webhooks.jsx';
import { ToastProvider } from '../Toast.jsx';
import { invalidateResource } from '../../hooks.js';
import { setLocale } from '../../i18n.js';

const NO_COLOUR = { rules: { 'color-contrast': { enabled: false } } };
const press = (name) => fireEvent.click(screen.getByRole('button', { name }));
const yes = (name) => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }));
const show = (el) => render(<ToastProvider>{el}</ToastProvider>);

beforeEach(() => {
  setLocale('en');
  invalidateResource('*');
  for (const name of Object.keys(API_SHAPES)) api[name] = vi.fn().mockResolvedValue(structuredClone(API_SHAPES[name]));
});

describe('backups', () => {
  const withKeep = (more) => { api.backups = vi.fn().mockResolvedValue({ ...structuredClone(API_SHAPES.backups), ...more }); };

  it('are listed, made and deleted, and going back to one asks first and says what is lost', async () => {
    withKeep({ startsAgain: true });
    api.createBackup = vi.fn().mockResolvedValue({ name: 'x' });
    api.restoreBackup = vi.fn().mockResolvedValue({ restoring: ['platform'], before: 'y', startsAgain: true });
    const { container } = show(<AdminBackups me={{ role: 'admin' }} />);
    await screen.findByText(/automatic · 4 kB · 1 database/);
    expect(await axe(container, NO_COLOUR)).toHaveNoViolations();
    press('Make one now');
    await waitFor(() => expect(api.createBackup).toHaveBeenCalled());
    await screen.findByText('Backup made');
    press(/^Go back to /);
    expect(screen.getByRole('dialog').textContent).toContain('Everything ISL has recorded since then disappears');
    expect(api.restoreBackup).not.toHaveBeenCalled();
    yes('Go back to it');
    await screen.findByText(/ISL is starting again with the backup/);
    expect(api.restoreBackup).toHaveBeenCalledWith('20260101-000000-000-auto');
  });

  it('one that is not whole cannot be used', async () => {
    withKeep({ list: [{ name: 'b', at: 1, by: 'system', kind: 'auto', files: [], bytes: 0, broken: true }] });
    show(<AdminBackups me={{ role: 'admin' }} />);
    await screen.findByText('not complete, it cannot be used');
    expect(screen.getByRole('button', { name: /^Go back to / }).disabled).toBe(true);
  });

  it('how long things are kept is saved, and cleaning says what it gave back', async () => {
    withKeep({ retention: { runDays: 365, recordDays: 200, callDays: 0 } });
    api.setRetention = vi.fn().mockResolvedValue({});
    api.cleanNow = vi.fn().mockResolvedValue({ at: 1, rows: 1200, freed: 5 * 1024 * 1024 });
    show(<AdminBackups me={{ role: 'admin' }} />);
    const diaries = await screen.findByLabelText(/^Diaries/);
    expect(diaries.selectedOptions[0].textContent).toBe('200 days');
    expect(screen.getByLabelText(/^List of the calls/).selectedOptions[0].textContent).toBe('Forever');
    press('Clean now');
    await screen.findByText(/1200 old rows cleaned, 5 MB/);
    fireEvent.change(diaries, { target: { value: '30' } });
    expect(screen.getByRole('button', { name: 'Clean now' }).disabled).toBe(true); // the page and the server do not agree yet
    press('Save');
    await waitFor(() => expect(api.setRetention).toHaveBeenCalledWith({ runDays: 365, recordDays: 30, callDays: 0 }));
  });
});

describe('people', () => {
  const later = Date.now() + 86_400_000;
  const person = (id, more) => ({ id, email: `${id}@example.test`, name: '', role: 'user', status: 'active', hasPassword: true, secondFactor: false, invitedUntil: null, createdAt: 1, updatedAt: 1, lastLogin: null, ...more });
  beforeEach(() => {
    api.users = vi.fn().mockResolvedValue([person('ann', { role: 'admin' }), person('bob', { status: 'pending', hasPassword: false, invitedUntil: 1 }), person('cat', { secondFactor: true })]);
    api.inviteAgain = vi.fn().mockResolvedValue(person('bob', { inviteCode: 'AAAAA-BBBBB', invitedUntil: later }));
    api.createUser = vi.fn().mockResolvedValue(person('dan', { inviteCode: 'CCCCC-DDDDD', invitedUntil: later }));
    api.adminRoles = vi.fn().mockResolvedValue({ roles: [], groups: {}, needs: {}, rights: [] });
    api.person = vi.fn(async (id) => about(id, id === 'bob' ? { status: 'pending', hasPassword: false, invitedUntil: 1 } : { secondFactor: true }));
    api.resetSecondFactor = vi.fn().mockResolvedValue({});
    api.setAdminSecurity = vi.fn().mockResolvedValue({});
  });
  const about = (id, more) => ({ user: person(id, { rights: [], ...more }), projects: [], sessions: [], keys: [], activity: [], may: { change: true, takeOver: true, administer: true, rights: [] } });
  const open = async (id) => { fireEvent.click(await screen.findByRole('button', { name: `${id}@example.test` })); await screen.findByRole('heading', { name: new RegExp(id) }); };

  it('an invitation shows its code once, and a new one can be made', async () => {
    show(<AdminUsers me={{ id: 'ann', role: 'admin' }} />);
    await open('bob');
    expect(screen.getByText('the code is no longer good')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'New password' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'New code' }));
    const box = await screen.findByRole('dialog', { name: 'Invitation for bob@example.test' });
    expect(box.textContent).toContain('AAAAA-BBBBB');
    expect(await axe(box, NO_COLOUR)).toHaveNoViolations();
    fireEvent.click(within(box).getByRole('button', { name: 'Close' }));
    expect(document.body.textContent).not.toContain('AAAAA-BBBBB');
  });

  it('a lost phone is taken off after a question', async () => {
    show(<AdminUsers me={{ id: 'ann', role: 'admin' }} />);
    await open('cat');
    fireEvent.click(screen.getByRole('button', { name: 'Lost phone' }));
    expect(api.resetSecondFactor).not.toHaveBeenCalled();
    yes('Turn it off');
    await waitFor(() => expect(api.resetSecondFactor).toHaveBeenCalledWith('cat'));
  });

  it('who must have a second factor is one choice', async () => {
    show(<AdminUsers me={{ id: 'ann', role: 'admin' }} />);
    fireEvent.change(await screen.findByRole('combobox', { name: 'Second factor' }), { target: { value: 'admins' } });
    await waitFor(() => expect(api.setAdminSecurity).toHaveBeenCalledWith({ secondFactor: 'admins' }));
  });
});

describe('what comes from outside', () => {
  it('the computers of this network are listed by who looks after ISL only', async () => {
    api.setInsideHosts = vi.fn().mockResolvedValue({});
    const { unmount } = render(<Webhooks toast={vi.fn()} />);
    await screen.findByText('https://example.com/hook');
    expect(screen.queryByLabelText(/Computers of this network/)).toBeNull();
    unmount();
    const { container } = render(<Webhooks toast={vi.fn()} mayConfigure />);
    const field = await screen.findByLabelText(/Computers of this network/);
    expect(field.value).toBe('chat.local');
    fireEvent.change(field, { target: { value: 'chat.local, 10.0.0.4:80' } });
    fireEvent.submit(field.closest('form'));
    await waitFor(() => expect(api.setInsideHosts).toHaveBeenCalledWith(['chat.local', '10.0.0.4:80']));
    expect(await axe(container, NO_COLOUR)).toHaveNoViolations();
  });

  it('an address that can no longer be read says so', async () => {
    api.webhooks = vi.fn().mockResolvedValue({ hooks: [{ id: 4, url: null, events: ['promotion'], hasSecret: true }], events: ['promotion'], insideHosts: [] });
    render(<Webhooks toast={vi.fn()} />);
    expect(await screen.findByText(/the key that encrypts it has changed/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Other actions/ }));
    expect(screen.getByRole('button', { name: 'Remove' })).toBeTruthy();
  });

  it('a text that gives orders is shown as text, with the place where it is', async () => {
    api.injections = vi.fn().mockResolvedValue({ list: [{ id: 'z', at: Date.now(), where: 'docs/a.md', kind: 'secrecy', excerpt: '<b>do not tell</b>' }] });
    api.dismissInjection = vi.fn().mockResolvedValue({ ok: true });
    show(<Security toast={vi.fn()} />);
    expect((await screen.findByText('<b>do not tell</b>')).tagName).toBe('BLOCKQUOTE');
    expect(screen.getByText('Asks to hide something, or to send a secret away')).toBeTruthy();
    press('I have seen it');
    await waitFor(() => expect(api.dismissInjection).toHaveBeenCalledWith('z'));
  });
});
