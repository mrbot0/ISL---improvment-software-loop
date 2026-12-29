import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { API_SHAPES } from '../test/shapes.js';

const { api } = vi.hoisted(() => ({ api: {} }));
vi.mock('../api.js', () => ({ api }));

import { invalidateResource } from '../hooks.js';
import { setLocale } from '../i18n.js';
import { backWhereOneWas } from '../signInWord.js';
import ConnectEditor, { askedByAnEditor, useAskedByAnEditor } from './ConnectEditor.jsx';
import { browserName } from './Sessions.jsx';
import { ToastProvider } from './Toast.jsx';
import YourEditor from './YourEditor.jsx';

/** What the extension opens in the browser (`editors/vscode/lib/connect.js`). */
const NO_COLOUR = { rules: { 'color-contrast': { enabled: false } } };
const CHALLENGE = 'ab-1_cdEF'.padEnd(43, 'x');
const STATE = 'a-state-of-the-editor_1';
const nameOf = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const link = (name = 'Ännas desk', { port = 51234, challenge = CHALLENGE } = {}) => `#connect-editor.${port}.${challenge}.${STATE}.${nameOf(name)}`;
const user = { id: 'u1', email: 'ann@example.com' };
const press = (name) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  setLocale('en');
  invalidateResource('*');
  for (const k of Object.keys(api)) delete api[k];
  for (const [k, v] of Object.entries(API_SHAPES)) api[k] = vi.fn().mockResolvedValue(v);
  history.replaceState(null, '', '/');
  sessionStorage.clear();
});

describe('an editor that asks to be connected', () => {
  it('is known by its address, and anything else is not', () => {
    expect(askedByAnEditor(link())).toEqual({ port: 51234, challenge: CHALLENGE, state: STATE, name: 'Ännas desk', letters: 'AB1CDE' });
    expect(askedByAnEditor(link('')).name).toBe('');
    for (const wrong of ['', '#/review', link('x', { port: 'evil.example' }), link('x', { challenge: 'short' }), `${link()}/more`, link().replace(STATE, 'a&b')]) expect(askedByAnEditor(wrong), wrong).toBeNull();
  });

  it('says who asks and what it may do, and goes back to it only after a yes', async () => {
    const go = vi.fn();
    const { container } = render(<ConnectEditor asked={askedByAnEditor(link())} user={user} onNo={vi.fn()} go={go} />);
    expect(screen.getByText(/Visual Studio Code on Ännas desk asks to work in your name/)).toBeTruthy();
    expect(screen.getByText('AB1CDE')).toBeTruthy();
    expect(await axe(container, NO_COLOUR)).toHaveNoViolations();
    expect(api.connectEditor).not.toHaveBeenCalled();
    press('Yes, connect it');
    await waitFor(() => expect(go).toHaveBeenCalledWith(`http://127.0.0.1:51234/?code=the+code&state=${STATE}`));
    expect(api.connectEditor).toHaveBeenCalledWith({ challenge: CHALLENGE, name: 'Ännas desk' });
  });

  it('says what went wrong, and stays there', async () => {
    api.connectEditor = vi.fn().mockRejectedValue(new Error('the server says no'));
    const go = vi.fn();
    render(<ConnectEditor asked={askedByAnEditor(link())} user={user} onNo={vi.fn()} go={go} />);
    press('Yes, connect it');
    expect((await screen.findByRole('alert')).textContent).toContain('the server says no');
    expect(go).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Yes, connect it' }).disabled).toBe(false);
  });

  it('is noticed in a page that was open already, and forgotten after a no', async () => {
    const Page = () => { const [asked, notNow] = useAskedByAnEditor(); return asked ? <button type="button" onClick={notNow}>{asked.name}</button> : <p>the pages</p>; };
    render(<Page />);
    expect(screen.getByText('the pages')).toBeTruthy();
    await act(async () => { location.hash = link('desk'); window.dispatchEvent(new Event('hashchange')); });
    press('desk');
    expect(screen.getByText('the pages')).toBeTruthy();
    expect(location.hash).toBe('');
  });

  it('is still there after the sign-in of the company', () => {
    sessionStorage.setItem('isl.back', link());
    backWhereOneWas();
    expect(location.hash).toBe(link());
  });
});

describe('your editor', () => {
  it('gives the extension, and shows the editors that are connected and nothing else', async () => {
    api.endMySession = vi.fn().mockResolvedValue({});
    const { container } = render(<ToastProvider><YourEditor onClose={vi.fn()} /></ToastProvider>);
    expect(screen.getByRole('link', { name: 'Download' }).getAttribute('href')).toBe('/api/editor/vscode.vsix');
    expect(await screen.findByText('Visual Studio Code · desk')).toBeTruthy();
    expect(screen.queryByText('Browser')).toBeNull();
    expect(await axe(container, NO_COLOUR)).toHaveNoViolations();
    press('Sign out of Visual Studio Code · desk');
    await waitFor(() => expect(api.endMySession).toHaveBeenCalledWith('s2'));
  });

  it('is called by its name among the places one is signed in', () => {
    expect(browserName('Visual Studio Code · desk')).toBe('Visual Studio Code · desk');
    expect(browserName('Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36')).toBe('Chrome, Windows');
  });
});
