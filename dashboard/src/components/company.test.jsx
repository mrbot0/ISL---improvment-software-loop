import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { API_SHAPES } from '../test/shapes.js';

const { api } = vi.hoisted(() => ({ api: {} }));
vi.mock('../api.js', () => ({ api }));

import italian from '../i18n.it.js';
import { setLocale } from '../i18n.js';
import { invalidateResource } from '../hooks.js';
import { passwordAgain } from '../passwordAgain.js';
import ComingBack from './ComingBack.jsx';
import MustChange from './MustChange.jsx';
import PasswordAgain from './PasswordAgain.jsx';
import { ToastProvider } from './Toast.jsx';
import AdminCompany from './ship/AdminCompany.jsx';
import AdminGroups from './ship/AdminGroups.jsx';
import Person from './ship/Person.jsx';

/** ISL in a company, as it is seen: the way in, the way back, the groups, the settings, and one person. */
const NO_COLOUR = { rules: { 'color-contrast': { enabled: false } } };
const inside = (el) => render(<ToastProvider>{el}</ToastProvider>);
const fill = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name) => fireEvent.click(screen.getByRole('button', { name }));
const boss = { id: 'boss', email: 'boss@example.com', role: 'admin' };

beforeEach(() => {
  setLocale('en');
  invalidateResource('*');
  for (const k of Object.keys(api)) delete api[k];
  for (const [k, v] of Object.entries(API_SHAPES)) api[k] = vi.fn().mockResolvedValue(v);
  history.replaceState(null, '', '/');
  sessionStorage.clear();
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

/** The page reads the word in the address when it is loaded: here it is loaded again each time. */
async function login(word, options = {}, props = {}) {
  vi.resetModules();
  history.replaceState(null, '', word ? `/?signin=${word}` : '/');
  api.signInOptions = vi.fn().mockResolvedValue({ sso: null, passwords: { min: 8, mixed: false }, ...options });
  const { default: Login } = await import('./Login.jsx');
  const r = render(<Login onLogin={vi.fn()} onEntered={vi.fn()} {...props} />);
  await act(async () => {});
  return r;
}

describe('the way in through the company', () => {
  it('is offered first, and a password stays for who has one', async () => {
    const { container } = await login(null, { sso: { name: 'Acme', only: false } });
    expect(screen.getByRole('button', { name: 'Sign in with Acme' })).toBeTruthy();
    expect(screen.getByLabelText('Password')).toBeTruthy();
    expect(await axe(container, NO_COLOUR)).toHaveNoViolations();
  });

  it('is the only one that is shown when passwords are for administrators', async () => {
    await login(null, { sso: { name: 'Acme', only: true } });
    expect(screen.queryByLabelText('Password')).toBeNull();
    press('I am an administrator, and the company does not answer');
    expect(screen.getByLabelText('Password')).toBeTruthy();
  });

  it('says why it did not go well, once, and only with words it knows', async () => {
    const { WORDS } = await import('../signInWord.js');
    for (const sentence of Object.values(WORDS).filter(Boolean)) expect(italian[sentence], sentence).toBeTruthy();
    const { unmount } = await login('suspended');
    expect(screen.getByRole('alert').textContent).toBe('Your account here is suspended.');
    expect(location.search).toBe('');
    unmount();
    await login('call-this-number');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('asks for the code of ISL when the account has a second factor', async () => {
    const onEntered = vi.fn();
    api.finishSignIn = vi.fn().mockRejectedValueOnce(Object.assign(new Error('That code is not right.'), { status: 400 })).mockResolvedValueOnce({ ok: true });
    sessionStorage.setItem('isl.back', '#/review');
    await login('code', { sso: { name: 'Acme', only: true } }, { onEntered });
    fill('Code', '111111');
    press('Sign in');
    expect((await screen.findByRole('alert')).textContent).toBe('That code is not right.');
    fill('Code', '222222');
    press('Sign in');
    await waitFor(() => expect(onEntered).toHaveBeenCalled());
    expect(api.finishSignIn).toHaveBeenLastCalledWith('222222');
    expect(location.hash).toBe('#/review');
  });

  it('starts again when the code was typed too late', async () => {
    api.finishSignIn = vi.fn().mockRejectedValue(Object.assign(new Error('Too much time has passed: sign in again'), { status: 401 }));
    await login('code', { sso: { name: 'Acme', only: false } });
    fill('Code', '111111');
    press('Sign in');
    expect(await screen.findByRole('button', { name: 'Sign in with Acme' })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toMatch(/Too much time/);
  });
});

describe('showing again that it is them', () => {
  const user = { email: 'ann@example.com', company: 'Acme', secondFactor: true };

  it('is done in the other window, and this page goes on by itself', async () => {
    vi.useFakeTimers();
    const open = vi.spyOn(window, 'open').mockReturnValue({});
    api.proof = vi.fn().mockResolvedValueOnce({ fresh: false }).mockResolvedValue({ fresh: true });
    render(<PasswordAgain user={user} />);
    let answer;
    await act(async () => { passwordAgain().then((r) => { answer = r; }); });
    expect(screen.queryByLabelText('Your password')).toBeNull();
    press('Sign in again with Acme');
    expect(open.mock.calls[0][0]).toBe('/api/auth/sso/start?again=1');
    await act(async () => { await vi.advanceTimersByTimeAsync(1600); });
    expect(answer).toBeUndefined();
    await act(async () => { await vi.advanceTimersByTimeAsync(1600); });
    expect(answer).toBe(true);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('can be the code of the second factor, and a blocked window is said', async () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    api.confirmItIsMe = vi.fn().mockResolvedValue({ ok: true });
    render(<PasswordAgain user={user} />);
    let asked;
    act(() => { asked = passwordAgain(); });
    press('Sign in again with Acme');
    expect(screen.getByRole('alert').textContent).toMatch(/did not let the window open/);
    fill('Or the code of your second factor', ' 123456 ');
    press('Go on');
    expect(await asked).toBe(true);
    expect(api.confirmItIsMe).toHaveBeenCalledWith({ code: '123456' });
  });

  it('sends a password as it was typed', async () => {
    api.confirmItIsMe = vi.fn().mockResolvedValue({ ok: true });
    render(<PasswordAgain user={{ email: 'ann@example.com' }} />);
    let asked;
    act(() => { asked = passwordAgain(); });
    fill('Your password', ' with spaces ');
    press('Go on');
    expect(await asked).toBe(true);
    expect(api.confirmItIsMe).toHaveBeenCalledWith({ password: ' with spaces ' });
  });

  it('closes the small window, or says how it went', () => {
    const close = vi.spyOn(window, 'close').mockImplementation(() => {});
    const { unmount } = render(<ComingBack word="proved" onGoOn={vi.fn()} />);
    expect(close).toHaveBeenCalled();
    expect(screen.getByRole('heading').textContent).toMatch(/It is you/);
    unmount();
    render(<ComingBack word="not-you" onGoOn={vi.fn()} />);
    expect(screen.getByRole('alert').textContent).toMatch(/somebody else/);
  });
});

it('a password that is too old is changed before anything else', async () => {
  const onDone = vi.fn();
  api.changePassword = vi.fn().mockRejectedValueOnce(new Error('This password was used before: choose one that is new')).mockResolvedValueOnce({ ok: true });
  const { container } = render(<MustChange user={{ email: 'ann@example.com' }} onDone={onDone} onLogout={vi.fn()} />);
  expect(await axe(container, NO_COLOUR)).toHaveNoViolations();
  fill('Current password', 'old one'); fill('New password', 'new one'); fill('New password, again', 'another');
  press('Change password');
  expect(screen.getByRole('alert').textContent).toMatch(/different/);
  fill('New password, again', 'new one');
  press('Change password');
  expect((await screen.findByText(/used before/))).toBeTruthy();
  press('Change password');
  await waitFor(() => expect(onDone).toHaveBeenCalled());
});

describe('the groups', () => {
  it('take people in, get a role, and are deleted after a question', async () => {
    api.users = vi.fn().mockResolvedValue([...API_SHAPES.users, { id: 'u2', email: 'bob@example.com', name: 'Bob', role: 'viewer', rights: [], status: 'active' }]);
    for (const m of ['joinGroup', 'giveGroupRole', 'takeGroupRole', 'deleteGroup', 'createGroup']) api[m] = vi.fn().mockResolvedValue(API_SHAPES.groups);
    const { container } = inside(<AdminGroups me={boss} />);
    fireEvent.click(await screen.findByRole('button', { name: /Payments/ }));
    await waitFor(() => expect(within(screen.getByLabelText('Person')).getAllByRole('option')).toHaveLength(2)); // the choice, and Bob: Ann is in it
    expect(await axe(container, NO_COLOUR)).toHaveNoViolations();
    fill('Person', 'u2');
    press('Add');
    await waitFor(() => expect(api.joinGroup).toHaveBeenCalledWith('g1', 'u2'));
    await waitFor(() => expect(screen.getByLabelText('Project').disabled).toBe(false));
    fill('Project', '*'); fill('Role', 'viewer');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Give' }).disabled).toBe(false));
    press('Give');
    await waitFor(() => expect(api.giveGroupRole).toHaveBeenCalledWith('g1', '*', 'viewer'));
    press('Delete the group');
    const box = await screen.findByRole('dialog');
    fireEvent.click(within(box).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.deleteGroup).toHaveBeenCalledWith('g1'));
  });

  it('of the company are only looked at, and nothing wider than one may give is offered', async () => {
    const [g] = API_SHAPES.groups.groups;
    api.groups = vi.fn().mockResolvedValue({ groups: [{ ...g, source: 'scim', others: 2 }], projects: [{ id: 'p', name: 'Shop', closed: false, mayGive: false }], everywhere: false });
    inside(<AdminGroups me={{ id: 'x', role: 'user', rights: ['users.manage'] }} />);
    fireEvent.click(await screen.findByRole('button', { name: /Payments/ }));
    expect(screen.getByText(/People come and go as the company says/)).toBeTruthy();
    expect(screen.getByText('And 2 more, in projects you do not see.')).toBeTruthy();
    expect(screen.queryByLabelText('Person')).toBeNull();
    expect(screen.queryByLabelText('Project')).toBeNull();
    expect(screen.queryByRole('button', { name: /Take away the role/ })).toBeNull();
  });
});

describe('the ways in', () => {
  it('are set, and the secret is sent only when it was typed', async () => {
    api.sso = vi.fn().mockResolvedValue({ ...API_SHAPES.sso, on: true, name: 'Acme', issuer: 'https://login.example.com', clientId: 'isl', address: 'https://isl.example.com', domains: ['example.com'], hasSecret: true, callback: 'https://isl.example.com/api/auth/sso/callback' });
    api.saveSso = vi.fn().mockResolvedValue({});
    const { container } = inside(<AdminCompany />);
    const name = await screen.findByLabelText(/What to write on the button/);
    await screen.findByLabelText(/Allowed addresses/);
    expect(await axe(container, NO_COLOUR)).toHaveNoViolations();
    fireEvent.change(name, { target: { value: 'Acme group' } });
    fireEvent.change(screen.getByLabelText(/Domains of the company/), { target: { value: 'example.com, example.org' } });
    fireEvent.click(within(name.closest('form')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.saveSso).toHaveBeenCalled());
    const [sent] = api.saveSso.mock.calls[0];
    expect(sent).toMatchObject({ on: true, name: 'Acme group', domains: ['example.com', 'example.org'] });
    expect('secret' in sent || 'hasSecret' in sent || 'callback' in sent).toBe(false);
  });

  it('let an administrator tie their own account, which an address alone would not do', async () => {
    api.sso = vi.fn().mockResolvedValue({ ...API_SHAPES.sso, on: true, issuer: 'https://login.example.com', clientId: 'isl' });
    api.tieMeToTheCompany = vi.fn().mockRejectedValue(new Error('Open ISL at https://isl.example.com to do this'));
    inside(<AdminCompany />);
    fireEvent.click(await screen.findByRole('button', { name: 'Connect my account' }));
    expect(await screen.findByText('Open ISL at https://isl.example.com to do this')).toBeTruthy();
  });

  it('show the key of the directory once, and the networks one for each line', async () => {
    api.renewScimKey = vi.fn().mockResolvedValue({ ...API_SHAPES.scim, on: true, key: 'shown-once' });
    api.setAdminSecurity = vi.fn().mockResolvedValue(API_SHAPES.adminSecurity);
    inside(<AdminCompany />);
    fireEvent.click(await screen.findByRole('button', { name: 'Connect: make the key' }));
    expect(await screen.findByText('shown-once')).toBeTruthy();
    const box = await screen.findByLabelText(/Allowed addresses/);
    fireEvent.change(box, { target: { value: '10.0.0.0/8\n 192.0.2.7 \n' } });
    fireEvent.click(within(box.closest('form')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.setAdminSecurity).toHaveBeenCalledWith({ network: ['10.0.0.0/8', '192.0.2.7'] }));
  });
});

it('a person is erased only by who writes their address', async () => {
  api.erasePerson = vi.fn().mockResolvedValue({ as: 'removed-1' });
  const onBack = vi.fn();
  inside(<Person id="u1" me={boss} onBack={onBack} onChanged={vi.fn()} onInvited={vi.fn()} />);
  expect(await screen.findByText('login.example.com')).toBeTruthy();
  expect(screen.getByRole('link', { name: /Download a copy/ }).getAttribute('href')).toBe('/api/admin/users/u1/data');
  press('Delete the person and their name');
  const go = screen.getByRole('button', { name: 'Delete for ever' });
  expect(go.disabled).toBe(true);
  fill('Write ann@example.com to confirm', 'Ann@example.com');
  fireEvent.click(go);
  await waitFor(() => expect(api.erasePerson).toHaveBeenCalledWith('u1', 'Ann@example.com'));
  await waitFor(() => expect(onBack).toHaveBeenCalled());
});
