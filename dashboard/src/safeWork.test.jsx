import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { useState } from 'react';
import { api } from './api.js';
import { changesIn, formOf, read } from './formReading.js';
import { invalidateResource, useAuth } from './hooks.js';
import { provide, setLocale } from './i18n.js';
import { lookAs, lookingAs, stopLooking } from './lookingAs.js';
import { signInAgain } from './signInAgain.js';
import { leaving, letGo, unsaved } from './unsaved.js';
import Asks from './components/Asks.jsx';
import Banners, { PlaceLabel } from './components/Banners.jsx';
import Dialog from './components/Dialog.jsx';
import Edits from './components/Edits.jsx';
import SignInAgain, { SessionEnding } from './components/SignInAgain.jsx';
import TabbedView from './components/TabbedView.jsx';
import AdminNotices from './components/ship/AdminNotices.jsx';
import { ToastProvider } from './components/Toast.jsx';

/** What keeps somebody from losing what they are writing, whichever way they leave. The requests are the real ones: only the network is not. */
const said = (status, body) => ({ ok: status < 400, status, json: async () => body });
let asked; // [method, url, headers]
let network;
beforeEach(() => {
  asked = [];
  network = () => said(200, {});
  vi.stubGlobal('fetch', vi.fn(async (url, o = {}) => { asked.push([o.method ?? 'GET', url, o.headers ?? {}]); return network(url, o); }));
  invalidateResource('*');
});
afterEach(() => { cleanup(); letGo(); vi.unstubAllGlobals(); vi.useRealTimers(); history.replaceState(null, '', '/'); });
const usable = async () => expect(await axe(document.body, { rules: { region: { enabled: false }, 'heading-order': { enabled: false } } })).toHaveNoViolations();
const button = (name) => screen.getByRole('button', { name });
/** A person goes into a field, and writes. */
const type = (el, value) => { fireEvent.focusIn(el); fireEvent.input(el, { target: { value } }); };

function Rules({ about, parts, onSave = () => {} }) {
  const saved = { least: '70', mode: 'warn', test: false, hosts: 'a.example\nb.example' };
  const [v, setV] = useState(saved);
  const set = (k) => (e) => setV({ ...v, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  return (
    <form aria-label="Rules" onSubmit={(e) => { e.preventDefault(); onSave(v); }}>
      <label>Minimum score <span>From 0 to 100.</span><input type="number" value={v.least} onChange={set('least')} /></label>
      <fieldset><legend>When it fails</legend>{[['warn', 'Say it'], ['stop', 'Undo the change']].map(([id, label]) => <label key={id}><input type="radio" name="mode" checked={v.mode === id} onChange={() => setV({ ...v, mode: id })} /> {label}</label>)}</fieldset>
      <label><input type="checkbox" checked={v.test} onChange={set('test')} /> <span>Ask for a test</span></label>
      <label>Approved servers<textarea value={v.hosts} onChange={set('hosts')} /></label>
      <label>Password<input type="password" value={v.word ?? ''} onChange={set('word')} /></label>
      <input type="search" aria-label="Find" data-not-lost />
      <button type="submit">Save</button>
      <Edits dirty={JSON.stringify(v) !== JSON.stringify(saved)} about={about} parts={parts} onUndo={() => setV(saved)} />
    </form>
  );
}

describe('what is about to change', () => {
  it('is read from the form, in its own words: before and after', async () => {
    render(<Rules />);
    expect(screen.queryByRole('list', { name: 'What changes when you save' })).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Minimum score/), { target: { value: '80' } });
    fireEvent.click(screen.getByLabelText('Undo the change'));
    fireEvent.click(screen.getByLabelText('Ask for a test'));
    fireEvent.change(screen.getByLabelText('Approved servers'), { target: { value: 'b.example\nc.example' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'never on screen' } });
    const list = screen.getByRole('list', { name: 'What changes when you save' });
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent.replace(/\s+/g, ' '))).toEqual([
      'Minimum score: 70 80', 'When it fails: Say it Undo the change', 'Ask for a test: turned on', 'Approved servers: + c.example− a.example', 'Password: a new one',
    ]);
    expect(within(list).getAllByRole('img', { name: 'becomes' })).toHaveLength(2);
    await usable();
    fireEvent.click(button('Undo the edits'));
    expect(screen.queryByRole('list', { name: 'What changes when you save' })).toBeNull();
    expect(unsaved()).toEqual([]);
  });

  it('knows a control by its name, and leaves out what belongs to a form inside', () => {
    render(<section className="card"><label>One<input defaultValue="1" /></label><button type="button" role="switch" aria-checked="true" aria-label="On" /><form><input aria-label="Two" defaultValue="2" /></form><input aria-label="Three" placeholder="3" /></section>);
    const card = document.querySelector('.card');
    expect(formOf(screen.getByLabelText('Two')).tagName).toBe('FORM');
    expect(read(card).map((c) => [c.name, c.value])).toEqual([['One', '1'], ['On', '1'], ['Three', '']]);
    expect(changesIn(read(card), [{ key: 'One#1', name: 'One', value: '1 ' }, { key: 'On#1', name: 'On', on: false, value: '' }])).toEqual([{ key: 'One#1', name: 'One', from: '1', to: '1 ' }, { key: 'On#1', name: 'On', turned: 'off' }]);
    expect(changesIn([{ key: 'a', name: 'a', long: true, value: 'x\ny' }], [{ key: 'a', name: 'a', long: true, value: 'y\n x \n' }])).toEqual([]);
  });
});

describe('leaving with something not saved', () => {
  const Page = ({ onSave }) => (
    <>
      <Asks />
      <TabbedView label="Parts" tabs={[{ id: 'one', label: 'One', render: () => <Rules onSave={onSave} /> }, { id: 'two', label: 'Two', render: () => <p>the second part</p> }]} />
    </>
  );

  it('asks first, from any way out, and only when there is something to lose', async () => {
    render(<Page />);
    fireEvent.click(screen.getByRole('tab', { name: 'Two' }));
    expect(screen.getByText('the second part')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'One' }));
    type(screen.getByLabelText('Find'), 'looked for');
    expect(unsaved()).toEqual([]);

    type(screen.getByLabelText(/^Minimum score/), '80');
    fireEvent.click(screen.getByRole('tab', { name: 'Two' }));
    const box = await screen.findByRole('dialog', { name: 'Leave without saving?' });
    await usable();
    fireEvent.click(within(box).getByRole('button', { name: 'Stay here' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByLabelText(/^Minimum score/)).toHaveValue(80);

    const closing = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(closing);
    expect(closing.defaultPrevented).toBe(true);

    fireEvent.click(screen.getByRole('tab', { name: 'Two' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Leave and lose it' }));
    expect(await screen.findByText('the second part')).toBeTruthy();
    expect(unsaved()).toEqual([]);
  });

  it('stops the browser too: the address goes back, and follows only when they say so', async () => {
    render(<><Asks /><form><label>Reason<input defaultValue="" /></label></form></>);
    history.replaceState(null, '', '/#/runs');
    const heard = vi.fn();
    window.addEventListener('hashchange', heard);
    type(screen.getByLabelText('Reason'), 'because');
    const gone = () => { const oldURL = location.href; history.replaceState(null, '', '/#/usage'); window.dispatchEvent(new HashChangeEvent('hashchange', { oldURL, newURL: location.href })); };
    act(gone);
    expect(await screen.findByText('What you wrote here is not saved yet: Reason.')).toBeTruthy();
    expect([location.hash, heard.mock.calls.length]).toEqual(['#/runs', 0]);
    fireEvent.click(button('Stay here'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    act(gone);
    fireEvent.click(await screen.findByRole('button', { name: 'Leave and lose it' }));
    await waitFor(() => expect(location.hash).toBe('#/usage'));
    await waitFor(() => expect(heard).toHaveBeenCalledTimes(1));
    window.removeEventListener('hashchange', heard);
  });

  it('what was sent is not lost, what was refused is', async () => {
    const save = vi.fn(() => api.setGoal({ text: 'x' }).catch(() => {}));
    render(<form onSubmit={(e) => { e.preventDefault(); save(); }}><label>Goal<input defaultValue="" /></label><button type="submit">Save</button></form>);
    type(screen.getByLabelText('Goal'), 'faster');
    network = () => said(400, { error: 'no' });
    await act(async () => { fireEvent.click(button('Save')); });
    expect(unsaved()).toEqual(['Goal']);
    network = () => said(200, {});
    await act(async () => { fireEvent.click(button('Save')); });
    await waitFor(() => expect(unsaved()).toEqual([]));
    type(screen.getByLabelText('Goal'), 'faster still');
    expect(unsaved()).toEqual(['Goal']);
    type(screen.getByLabelText('Goal'), '');
    expect(unsaved()).toEqual([]);
  });

  it('a box closes at once, unless something was written in it', async () => {
    const close = vi.fn();
    render(<><Asks /><Dialog title="A key" onClose={close}><form><label>Name<input /></label></form></Dialog></>);
    fireEvent.keyDown(screen.getByLabelText('Name'), { key: 'Escape' });
    expect(close).toHaveBeenCalledTimes(1);
    type(screen.getByLabelText('Name'), 'for the build');
    fireEvent.click(screen.getByRole('dialog', { name: 'A key' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Leave and lose it' }));
    await waitFor(() => expect(close).toHaveBeenCalledTimes(2));
  });

  it('with nobody there to ask, one leaves', () => {
    render(<form><label>Name<input /></label></form>);
    type(screen.getByLabelText('Name'), 'x');
    const then = vi.fn();
    leaving(then);
    return waitFor(() => expect(then).toHaveBeenCalled());
  });
});

describe('two at the same thing', () => {
  const theirs = (what) => ({ id: 4, by: 'Ann', at: Date.now(), changes: [{ what, from: '70', to: '90' }] });

  it('is said before the second one undoes the first, and only when they touch the same thing', async () => {
    render(<><Asks /><Rules about="rules:checks" parts={['gates']} onSave={() => api.setQualityGates({ minScore: 80 })} /></>);
    type(screen.getByLabelText(/^Minimum score/), '80');
    let times = 0;
    network = (url, o) => (o.method !== 'POST' ? said(200, { list: [] }) : ++times === 1 ? said(409, { error: 'Somebody has changed this while you were writing.', meanwhile: [theirs('gates.minScore')] }) : said(200, {}));
    fireEvent.click(button('Save'));
    const box = await screen.findByRole('dialog', { name: 'Somebody else has just changed this' });
    expect(box.textContent).toMatch(/Ann/);
    fireEvent.click(within(box).getByRole('button', { name: 'Save mine all the same' }));
    await waitFor(() => expect(times).toBe(2));
    const sent = asked.filter(([m]) => m === 'POST').map(([, , h]) => h['x-isl-writing']);
    expect(sent[0]).toMatch(/^rules:checks \d+$/);
    expect(sent[1]).toBeUndefined();

    // Another part of the same page: theirs is not touched, and nobody is stopped.
    times = 0;
    network = (url, o) => (o.method !== 'POST' ? said(200, { list: [] }) : ++times === 1 ? said(409, { error: 'x', meanwhile: [theirs('coverage.least')] }) : said(200, {}));
    type(screen.getByLabelText(/^Minimum score/), '85');
    fireEvent.click(button('Save'));
    await waitFor(() => expect(times).toBe(2));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('is said also while one is still writing', async () => {
    network = (url) => said(200, { list: /since=/.test(url) ? [theirs('gates.minScore'), theirs('attacks')] : [] });
    render(<Rules about="rules:checks" parts={['gates']} />);
    type(screen.getByLabelText(/^Minimum score/), '80');
    expect(await screen.findByText('Somebody else has changed this while you were writing.')).toBeTruthy();
    expect(screen.getAllByText(/Changed by Ann/)).toHaveLength(1);
  });
});

describe('a session that ends', () => {
  const user = { id: 'u1', name: 'Ann', email: 'ann@example.test' };
  const ended = () => said(401, { error: 'Not authenticated' });

  it('leaves the page where it is: the same person signs in over it, and what was asked is asked again', async () => {
    let inside = false;
    network = (url) => (url === '/api/auth/login' ? ((inside = true), said(200, { user, endsIn: 3_600_000 })) : inside ? said(200, { done: true }) : ended());
    const enter = vi.fn();
    render(<><textarea aria-label="Notes" /><SignInAgain user={user} onEnter={enter} onLeave={vi.fn()} /></>);
    type(screen.getByLabelText('Notes'), 'half a page');
    let answer;
    act(() => { api.setQualityGates({ minScore: 80 }).then((r) => { answer = r; }); api.state().catch(() => {}); });
    const box = await screen.findByRole('dialog', { name: 'Your session has ended' });
    await usable();
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeTruthy(); // there is nothing behind it that can be read without signing in
    fireEvent.change(within(box).getByLabelText('Your password'), { target: { value: 'word' } });
    fireEvent.click(within(box).getByRole('button', { name: 'Go on' }));
    await waitFor(() => expect(answer).toEqual({ done: true }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(enter).toHaveBeenCalledWith({ user, endsIn: 3_600_000 });
    expect(screen.getByLabelText('Notes')).toHaveValue('half a page');
    expect(asked.filter(([m]) => m === 'POST').filter(([, url]) => /gates/.test(url))).toHaveLength(2);
  });

  it('asks for the second factor when the server wants it, says why it did not work, and can be left', async () => {
    const leave = vi.fn();
    const answers = [said(401, { error: 'Wrong code', needsCode: true }), said(401, { error: 'Wrong email or password' })];
    network = () => answers.shift();
    render(<SignInAgain user={user} onEnter={vi.fn()} onLeave={leave} />);
    let back;
    act(() => { signInAgain().then((r) => { back = r; }); });
    fireEvent.change(await screen.findByLabelText('Your password'), { target: { value: 'word' } });
    fireEvent.click(button('Go on'));
    expect(await screen.findByLabelText(/^Code of your second factor/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/^Code of your second factor/), { target: { value: '123456' } });
    fireEvent.click(button('Go on'));
    expect(await screen.findByRole('alert')).toBeTruthy();
    fireEvent.click(button('Leave, and lose what is not saved'));
    await waitFor(() => expect(back).toBe(false));
    expect(leave).toHaveBeenCalled();
  });

  it('starts the page over for somebody else, from the box and when who is in is asked again', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', Object.assign(Object.create(null), { hash: '', pathname: '/', search: '', origin: 'http://localhost', reload }));
    const other = { id: 'u2', name: 'Bob', email: 'bob@example.test' };
    let who = user;
    network = () => said(200, { user: who, endsIn: 60_000 });
    let auth;
    const Page = () => { auth = useAuth(); return <><p>{auth.user?.name}</p><SignInAgain user={auth.user ?? user} onEnter={auth.enter} onLeave={vi.fn()} /></>; };
    render(<Page />);
    await screen.findByText('Ann');
    await act(() => auth.lookAgain());
    expect(reload).not.toHaveBeenCalled();
    who = other; // from another tab
    await act(() => auth.lookAgain());
    expect([reload.mock.calls.length, screen.queryByText('Bob'), screen.queryByText('Ann')]).toEqual([1, null, null]);
    await act(() => auth.login('bob@example.test', 'word')); // after Ann has gone: what was read for her is still in the page
    expect([reload.mock.calls.length, screen.queryByText('Bob')]).toEqual([2, null]);
    let back = 'waiting';
    act(() => { signInAgain().then((r) => { back = r; }); });
    fireEvent.change(await screen.findByLabelText('Your password'), { target: { value: 'word' } });
    await act(async () => { fireEvent.click(button('Go on')); });
    expect([reload.mock.calls.length, back, screen.queryByText('Bob')]).toEqual([3, 'waiting', null]); // what Ann had asked is not asked again as Bob
  });

  it('through the company, a small window signs in and this page goes on by itself', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const small = { close: vi.fn() };
    vi.stubGlobal('open', vi.fn(() => null));
    const enter = vi.fn();
    network = () => said(200, { user: { ...user, company: 'Acme' }, endsIn: 60_000 });
    render(<SignInAgain user={{ ...user, company: 'Acme' }} onEnter={enter} onLeave={vi.fn()} />);
    act(() => { signInAgain({ soon: true }); });
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in again with Acme' }));
    expect(screen.getByRole('alert').textContent).toMatch(/did not let the window open/);
    window.open.mockReturnValue(small);
    fireEvent.click(button('Sign in again with Acme'));
    await act(async () => { await vi.advanceTimersByTimeAsync(1600); });
    expect(enter).not.toHaveBeenCalled(); // it is still the session that is about to end
    network = () => said(200, { user: { ...user, company: 'Acme' }, endsIn: 3_600_000 });
    await act(async () => { await vi.advanceTimersByTimeAsync(1600); });
    expect(enter).toHaveBeenCalled();
    expect(small.close).toHaveBeenCalled();
  });

  it('is said in the last ten minutes, with the way to go on', async () => {
    vi.useFakeTimers();
    render(<SessionEnding endsAt={Date.now() + 12 * 60_000} />);
    expect(screen.queryByRole('status')).toBeNull();
    const pass = (minutes) => { for (let i = 0; i < minutes * 4; i++) act(() => { vi.advanceTimersByTime(15_000); }); };
    pass(3);
    expect(screen.getByRole('status').textContent).toMatch(/ends in 9 minutes/);
    pass(8.5);
    expect(screen.getByRole('status').textContent).toMatch(/ends in one minute/);
    pass(1);
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('at the top of every page', () => {
  it('the messages of the company, until each one closes them', async () => {
    const list = [{ id: 'a'.repeat(12), text: 'Off on Saturday', tone: 'warn', link: 'https://example.test/when', until: null }, { id: 'b'.repeat(12), text: 'A new policy', tone: 'info', link: null, until: null }];
    network = (url) => said(200, url === '/api/company-notices' ? { list, changesIn: null } : {});
    render(<Banners user={{ id: 'u1' }} endsAt={null} />);
    expect(await screen.findByText(/Off on Saturday/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Read more' }).href).toBe('https://example.test/when');
    await usable();
    fireEvent.click(button('Close the message: Off on Saturday'));
    expect(screen.queryByText(/Off on Saturday/)).toBeNull();
    expect(screen.getByText('A new policy')).toBeTruthy();
  });

  it('they are written by who looks after ISL, seen as they will be, for the hours they are true', async () => {
    const at = new Date(2027, 0, 9, 8).getTime();
    const list = [{ id: 'n1', text: 'Off on Friday', tone: 'bad', link: null, from: at - 9e7, until: at - 8e7, by: 'ann@example.com', state: 'ended' }];
    const sent = [];
    network = (url, o) => { if (o.body) sent.push([o.method, url, JSON.parse(o.body)]); return said(200, { list, longest: 400 }); };
    render(<ToastProvider><AdminNotices /></ToastProvider>);
    await screen.findByText('Off on Friday');
    fireEvent.click(button('Write a message'));
    const submit = () => screen.getByRole('button', { name: /everybody$|^Leave it ready/ });
    expect(submit().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/^Message/), { target: { value: ' Off on Saturday ' } });
    expect(within(screen.getByRole('figure')).getByText('Off on Saturday')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/^Shown from/), { target: { value: '2027-01-09T08:00' } });
    fireEvent.change(screen.getByLabelText(/^Shown until/), { target: { value: '2027-01-09T07:00' } });
    expect([screen.getByRole('alert').textContent, submit().disabled]).toEqual([expect.stringContaining('The end has to come after'), true]);
    fireEvent.change(screen.getByLabelText(/^Shown until/), { target: { value: '2027-01-09T10:00' } });
    await usable();
    fireEvent.click(submit());
    await waitFor(() => expect(sent).toEqual([['POST', '/api/company-notices', { text: 'Off on Saturday', tone: 'info', link: '', from: at, until: at + 2 * 3600e3 }]]));
    await waitFor(() => expect(screen.queryByRole('figure')).toBeNull());
  });

  it('which ISL this is, and as whom one is looking', async () => {
    provide('it', { 'This ISL is:': 'Questo ISL è:' });
    render(<><PlaceLabel place={null} /><PlaceLabel place={{ name: 'Test', tone: 'warn' }} /></>);
    expect(screen.getByText('Test').textContent).toBe('This ISL is: Test');
    cleanup();
    network = () => said(200, { list: [], changesIn: null });
    render(<Banners user={{ id: 'u1', asRole: { id: 'viewer', name: 'viewer', builtIn: true } }} endsAt={null} />);
    expect(screen.getByRole('status').textContent).toMatch(/as the role “.+” sees it/);
    setLocale('en');
  });

  it('a role is put on for this tab only, and every request says it', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', Object.assign(Object.create(null), { hash: '#/admin?show=roles', pathname: '/', search: '', origin: 'http://localhost', reload }));
    lookAs('viewer');
    expect([lookingAs(), sessionStorage.getItem('isl.as'), reload.mock.calls.length]).toEqual(['viewer', 'viewer', 1]);
    await api.state();
    expect(asked.at(-1)[2]['x-isl-as']).toBe('viewer');
    // The role is gone, or is no longer theirs to give.
    network = () => said(403, { error: 'You cannot look at ISL as this role.', notAs: true });
    await expect(api.state()).rejects.toThrow();
    expect([lookingAs(), sessionStorage.getItem('isl.as'), reload.mock.calls.length]).toEqual([null, null, 2]);
    stopLooking();
    expect(reload).toHaveBeenCalledTimes(2);
  });
});
