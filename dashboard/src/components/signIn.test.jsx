import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';

const { api } = vi.hoisted(() => ({ api: {} }));
vi.mock('../api.js', () => ({ api }));

import Login from './Login.jsx';
import Keys from './Keys.jsx';
import { MustEnrol, SecondFactorDialog } from './SecondFactor.jsx';
import { ToastProvider } from './Toast.jsx';
import { invalidateResource } from '../hooks.js';
import { setLocale } from '../i18n.js';

const NO_COLOUR = { rules: { 'color-contrast': { enabled: false } } };
const fill = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name) => fireEvent.click(screen.getByRole('button', { name }));
const refused = (message, more) => Object.assign(new Error(message), { status: 401, ...more });
const ADDRESS = 'otpauth://totp/ISL:ann%40example.test?secret=GEZDGNBVGY3TQOJQ&issuer=ISL';

beforeEach(() => {
  setLocale('en');
  invalidateResource('*');
  Object.assign(api, {
    signInOptions: vi.fn().mockResolvedValue({ sso: null, passwords: { min: 8, mixed: false } }),
    secondFactor: vi.fn().mockResolvedValue({ on: false, since: null, codesLeft: 0, required: false }),
    startSecondFactor: vi.fn().mockResolvedValue({ secret: 'GEZDGNBVGY3TQOJQ', address: ADDRESS }),
    turnOnSecondFactor: vi.fn().mockResolvedValue({ codes: ['aaaa-1111', 'bbbb-2222'] }),
    turnOffSecondFactor: vi.fn().mockResolvedValue({ on: false }),
    renewRecoveryCodes: vi.fn().mockResolvedValue({ codes: ['cccc-3333'] }),
  });
});

describe('the way in', () => {
  const start = (onLogin) => { const r = render(<Login onLogin={onLogin} />); fill('Email', ' ann@example.test '); fill('Password', 'a long password'); return r; };

  it('asks for the code only of who has a second factor', async () => {
    const onLogin = vi.fn().mockRejectedValueOnce(refused('The code is missing', { needsCode: true })).mockRejectedValueOnce(refused('wrong code', { needsCode: true })).mockResolvedValueOnce({});
    const { container } = start(onLogin);
    press('Sign in');
    fill(await screen.findByText('Code').then(() => 'Code'), '123456');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByLabelText('Code').getAttribute('autocomplete')).toBe('one-time-code');
    expect(await axe(container, NO_COLOUR)).toHaveNoViolations();
    press('Sign in');
    expect((await screen.findByRole('alert')).textContent).toBe('wrong code');
    press('Sign in');
    await waitFor(() => expect(onLogin).toHaveBeenCalledTimes(3));
    expect(onLogin.mock.calls[0]).toEqual(['ann@example.test', 'a long password', {}]);
    expect(onLogin.mock.calls[2]).toEqual(['ann@example.test', 'a long password', { code: '123456' }]);
  });

  it('lets who was invited choose a password with the code they were given', async () => {
    const onLogin = vi.fn().mockResolvedValue({});
    const { container } = render(<Login onLogin={onLogin} />);
    press('I have an invitation code');
    fill('Email', 'bob@example.test'); fill('Invitation code', 'AAAAA-BBBBB'); fill('Choose a password', 'long enough'); fill('The password again', 'something else');
    expect(await axe(container, NO_COLOUR)).toHaveNoViolations();
    press('Set the password and sign in');
    expect(screen.getByRole('alert').textContent).toBe('The two passwords are different.');
    expect(onLogin).not.toHaveBeenCalled();
    fill('The password again', 'long enough');
    press('Set the password and sign in');
    await waitFor(() => expect(onLogin).toHaveBeenCalledWith('bob@example.test', 'long enough', { inviteCode: 'AAAAA-BBBBB' }));
  });

  it('asks who was invited for the code too, when the account has a second factor already', async () => {
    const onLogin = vi.fn().mockRejectedValueOnce(refused('The code is missing', { needsCode: true })).mockResolvedValueOnce({});
    render(<Login onLogin={onLogin} />);
    press('I have an invitation code');
    fill('Email', 'bob@example.test'); fill('Invitation code', 'AAAAA-BBBBB'); fill('Choose a password', 'long enough'); fill('The password again', 'long enough');
    press('Set the password and sign in');
    fill(await screen.findByText('Code').then(() => 'Code'), '123456');
    press('Sign in');
    await waitFor(() => expect(onLogin).toHaveBeenLastCalledWith('bob@example.test', 'long enough', { code: '123456', inviteCode: 'AAAAA-BBBBB' }));
  });

  it('forgets the password when one goes back', async () => {
    start(vi.fn().mockRejectedValue(refused('x', { needsCode: true })));
    press('Sign in');
    await screen.findByText('Code');
    press('Back');
    expect(screen.getByLabelText('Password').value).toBe('');
    expect(screen.getByLabelText('Email').value.trim()).toBe('ann@example.test');
  });
});

describe('keys for scripts', () => {
  const one = { id: 4, name: 'build', endsWith: 'aB3d', scope: 'read', project: null, createdAt: 1, expiresAt: Date.now() + 86_400_000, expired: false, usedAt: null };

  it('are made against the password, shown once, and removed', async () => {
    Object.assign(api, { keys: vi.fn().mockResolvedValue({ keys: [one] }), makeKey: vi.fn().mockResolvedValue({ ...one, key: 'isl_new' }), removeKey: vi.fn().mockResolvedValue({ removed: 1 }) });
    const onClose = vi.fn();
    render(<ToastProvider><Keys onClose={onClose} /></ToastProvider>);
    await screen.findByText('…aB3d');
    press('New key');
    fill('What it is for', 'deploy');
    fireEvent.click(screen.getByRole('radio', { name: /Read and start work/ }));
    fill('Good for', 'one');
    fill('Your password', 'a long password');
    expect(await axe(screen.getByRole('dialog'), NO_COLOUR)).toHaveNoViolations();
    api.makeKey.mockRejectedValueOnce(refused('Current password is incorrect'));
    press('Make the key');
    expect((await screen.findByRole('alert')).textContent).toBe('Current password is incorrect');
    press('Make the key');
    expect(await screen.findByText('isl_new')).toBeTruthy();
    expect(api.makeKey).toHaveBeenLastCalledWith({ name: 'deploy', scope: 'work', days: 90, onlyThisProject: true, password: 'a long password' });
    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).not.toHaveBeenCalled(); // it would be lost
    press('I have saved it');
    expect(screen.queryByText('isl_new')).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Remove the key build' }));
    await waitFor(() => expect(api.removeKey).toHaveBeenCalledWith(4));
  });
});

describe('the second factor', () => {
  const open = (props) => render(<ToastProvider><SecondFactorDialog onClose={vi.fn()} {...props} /></ToastProvider>);

  it('is turned on with a password, a key and a first code, and shows the recovery codes once', async () => {
    const onClose = vi.fn();
    open({ onClose });
    fill(await screen.findByText('Your password').then(() => 'Your password'), 'a long password');
    press('Begin');
    const drawing = await screen.findByRole('img', { name: 'Code to scan with the authenticator app' });
    expect(drawing.querySelector('path').getAttribute('d').length).toBeGreaterThan(1000);
    expect(screen.getByLabelText('Key to type by hand').textContent).toBe('GEZD GNBV GY3T QOJQ');
    expect(await axe(screen.getByRole('dialog'), NO_COLOUR)).toHaveNoViolations();
    api.turnOnSecondFactor.mockRejectedValueOnce(refused('That code is not right'));
    fill('Code shown by the app', '000000');
    press('Turn it on');
    expect((await screen.findByRole('alert')).textContent).toBe('That code is not right');
    press('Turn it on');
    expect(within(await screen.findByRole('list', { name: 'Recovery codes' })).getAllByRole('listitem').map((l) => l.textContent)).toEqual(['aaaa-1111', 'bbbb-2222']);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).not.toHaveBeenCalled(); // they would be lost
    press('I have saved them');
    expect(onClose).toHaveBeenCalled();
    expect(api.startSecondFactor).toHaveBeenCalledWith('a long password');
  });

  it('is turned off with the password and a code, unless it is required', async () => {
    api.secondFactor.mockResolvedValue({ on: true, since: 1, codesLeft: 2, required: false });
    const onClose = vi.fn();
    const { unmount } = open({ onClose });
    await screen.findByText('Recovery codes left: 2');
    press('Turn it off');
    fill('Your password', 'a long password'); fill('Code shown by the app', '123456');
    press('Turn it off');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.turnOffSecondFactor).toHaveBeenCalledWith('a long password', '123456');
    unmount();
    invalidateResource('*');
    api.secondFactor.mockResolvedValue({ on: true, since: 1, codesLeft: 9, required: true });
    open();
    await screen.findByText(/An administrator requires it/);
    expect(screen.queryByRole('button', { name: 'Turn it off' })).toBeNull();
    press('New recovery codes');
    fill('Your password', 'a long password'); fill('Code shown by the app', '123456');
    press('Make new codes');
    expect(await screen.findByText('cccc-3333')).toBeTruthy();
    expect(api.renewRecoveryCodes).toHaveBeenCalledWith('a long password', '123456');
  });

  it('comes before everything else for who has to have it, with a way out', async () => {
    const onDone = vi.fn(), onLogout = vi.fn();
    render(<MustEnrol user={{ email: 'ann@example.test' }} onDone={onDone} onLogout={onLogout} />);
    press('Sign out');
    expect(onLogout).toHaveBeenCalled();
    press('Begin'); // the password was typed a moment ago
    fill(await screen.findByText('Code shown by the app').then(() => 'Code shown by the app'), '123456');
    press('Turn it on');
    await screen.findByText('aaaa-1111');
    press('I have saved them');
    expect(onDone).toHaveBeenCalled();
  });
});
