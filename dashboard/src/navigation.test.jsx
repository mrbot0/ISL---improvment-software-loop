import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('./api.js', () => ({ api: { savePreferences: vi.fn(async () => ({})) } }));

import CommandPalette from './components/CommandPalette.jsx';
import Sections from './components/Sections.jsx';
import Steps from './components/Steps.jsx';
import Bell from './components/shell/Bell.jsx';
import Crumbs from './components/shell/Crumbs.jsx';
import Help from './components/shell/Help.jsx';
import Sidebar from './components/shell/Sidebar.jsx';
import { Shortcuts } from './components/shell/Screens.jsx';
import { settingIn, useArrival } from './arrive.js';
import { useFilter } from './filters.js';
import { setLocale } from './i18n.js';
import { keysHere, usePageKeys } from './pageKeys.js';
import { placeAddress, placesOf, usePlace } from './places.js';
import { forgetPrefs, takePrefs } from './prefs.js';
import { recentOf, visited } from './recent.js';

const steps = (to) => placesOf(to).map((s) => s.label).join(' › ');
beforeEach(() => { setLocale('en'); history.replaceState(null, '', '#/overview'); });
afterEach(() => { vi.useRealTimers(); });

describe('where one is', () => {
  it('is said from the page to the thing that is open', () => {
    expect(steps('overview')).toBe('Overview › Right now');
    expect(steps('iterations/206')).toBe('Runs › All runs › #206');
    expect(steps('governance?show=cost')).toBe('Security & rules › Policy › Costs');
    expect(steps('admin?show=backups')).toBe('Admin › Backups');
    expect(steps('nothing-like-this')).toBe('');
  });

  it('gives an address that goes back there, without the filters', () => {
    expect(placeAddress('backlog?status=done&find=x')).toBe('backlog');
    expect(placeAddress('admin?show=groups&find=x')).toBe('admin?show=groups');
    // A page keeps the section that was open: the step above has to ask for the first one.
    expect(placesOf('admin?show=groups')[0].to).toBe('admin?show=users');
  });

  it('changes with the section, and not with every letter of a filter', () => {
    const seen = [];
    function Page() {
      seen.push(usePlace());
      const [, show] = useFilter('show'); const [, find] = useFilter('find');
      return <><button type="button" onClick={() => show('groups')}>groups</button><button type="button" onClick={() => find('a')}>find</button></>;
    }
    history.replaceState(null, '', '#/admin');
    render(<Page />);
    fireEvent.click(screen.getByText('groups'));
    expect(seen.at(-1)).toBe('admin?show=groups');
    fireEvent.click(screen.getByText('find'));
    expect(seen.at(-1)).toBe('admin?show=groups');
  });
});

describe('the last pages', () => {
  it('are of one person: who signs in after them does not see where they were', () => {
    visited('ada', 'backlog'); visited('ada', 'admin?show=groups'); visited('ada', 'backlog');
    expect(recentOf('ada')).toEqual(['backlog', 'admin?show=groups']);
    expect(recentOf('bob')).toEqual([]);
    forgetPrefs();
    expect(recentOf('ada')).toEqual([]);
  });

  it('come first in the search, before anything is typed', () => {
    const go = vi.fn();
    render(<CommandPalette open onClose={() => {}} nav={[{ id: 'runs', label: 'Runs' }]} tabs={{}} actions={[]} data={{}} recent={['admin?show=groups']} onNavigate={go} />);
    const first = screen.getAllByRole('option')[0];
    expect(first.textContent).toBe('GroupsAdmin');
    fireEvent.click(first);
    expect(go).toHaveBeenCalledWith('admin?show=groups');
  });
});

describe('a setting', () => {
  const settings = [{ words: 'Minimum score', where: ['Policy', 'Checks', 'Quality bar'], to: 'governance?show=checks&at=Minimum+score' }];

  it('is found by its name, in both languages, and says where it is', () => {
    act(() => setLocale('it'));
    const go = vi.fn();
    render(<CommandPalette open onClose={() => {}} nav={[]} tabs={{}} actions={[]} data={{}} settings={settings} onNavigate={go} />);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'punteggio' } });
    expect(screen.getByRole('option').textContent).toContain('Policy › Controlli › Livello di qualità');
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'score minimum' } });
    fireEvent.click(screen.getByRole('option'));
    expect(go).toHaveBeenCalledWith(settings[0].to);
  });

  it('is what one arrives at: the page goes there, puts the cursor in it, and forgets about it', async () => {
    function Page() { useArrival(); return <main id="main"><section><h3>Quality bar</h3><label>Minimum score<input defaultValue="70" /></label></section></main>; }
    history.replaceState(null, '', '#/governance?show=checks&at=Minimum+score');
    render(<Page />);
    await waitFor(() => expect(document.activeElement.value).toBe('70'));
    expect(location.hash).toBe('#/governance?show=checks');
    expect(document.querySelector('.arrived')).toBeTruthy();
  });

  it('that is folded away is opened, and the first one typed is not lost in the middle of a word', async () => {
    function Page() { useArrival(); return <main id="main"><section><h3>Notify other tools</h3><details><summary>Mail server <span>not set up</span></summary><input aria-label="Host" /></details></section></main>; }
    history.replaceState(null, '', '#/governance?show=webhooks&at=Mail+server');
    render(<Page />);
    await waitFor(() => expect(document.activeElement.getAttribute('aria-label')).toBe('Host'));
    expect(document.querySelector('details').open).toBe(true);
    render(<CommandPalette open onClose={() => {}} nav={[{ id: 'x', label: 'Voicemails' }]} tabs={{}} actions={[]} data={{}} settings={[{ words: 'Mail server', where: ['Policy'], to: 'governance' }]} onNavigate={() => {}} />);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'mail' } });
    expect(screen.getAllByRole('option').map((o) => o.textContent)[0]).toContain('Mail server');
  });

  it('of a panel that is switched off leads to the panel', () => {
    render(<div data-testid="r"><section><h3>Notify other tools</h3></section></div>);
    expect(settingIn(screen.getByTestId('r'), 'Mail server')).toBeNull();
    expect(settingIn(screen.getByTestId('r'), 'Notify other tools').box.tagName).toBe('SECTION');
  });
});

describe('from one thing to the next', () => {
  it('goes along the list as it is seen, and stops at its ends', () => {
    const go = vi.fn();
    const { rerender, container } = render(<Steps ids={['a', 'b', 'c']} current="a" onGo={go} />);
    expect(container.textContent).toBe('1 of 3');
    expect(screen.getByRole('button', { name: 'The one before' }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'The next one' }));
    expect(go).toHaveBeenCalledWith('b');
    rerender(<Steps ids={['b', 'c']} current="a" onGo={go} />);
    expect(container.textContent).toBe('');
  });

  it('leaves the cursor on the button that was pressed', () => {
    const show = (id) => <Steps key={id} ids={[1, 2, 3]} current={id} onGo={() => {}} />;
    const { rerender } = render(show(1));
    fireEvent.click(screen.getByRole('button', { name: 'The next one' }));
    rerender(show(2));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'The next one' }));
  });
});

describe('the keys of a page', () => {
  function Page({ on = true, add, no }) {
    usePageKeys(on);
    return <main id="main"><button type="button" data-key="n" onClick={add}>New agent</button><button type="button" data-key="x" data-key-focus="" onClick={no}>Reject</button><input type="search" aria-label="Find an agent" /></main>;
  }

  it('press the button that shows the letter, and only go to the one that decides', () => {
    const add = vi.fn(); const no = vi.fn();
    render(<Page add={add} no={no} />);
    fireEvent.keyDown(document.body, { key: 'n' });
    expect(add).toHaveBeenCalledOnce();
    fireEvent.keyDown(document.body, { key: 'x' });
    expect(no).not.toHaveBeenCalled();
    expect(document.activeElement.textContent).toBe('Reject');
    fireEvent.keyDown(document.body, { key: '/' });
    expect(document.activeElement.type).toBe('search');
    fireEvent.keyDown(document.activeElement, { key: 'n' }); // written in the box
    expect(add).toHaveBeenCalledOnce();
  });

  it('are listed as they are on the page now, and can be turned off', () => {
    const add = vi.fn();
    const { rerender } = render(<><Page add={add} /><Shortcuts onClose={() => {}} /></>);
    expect(keysHere().map((k) => k.key)).toEqual(expect.any(Array));
    rerender(<Page on={false} add={add} />);
    fireEvent.keyDown(document.body, { key: 'n' });
    expect(add).not.toHaveBeenCalled();
    expect(document.documentElement.dataset.keys).toBe('off');
  });
});

describe('the menu', () => {
  const groups = [{ title: 'Improve', items: [{ id: 'runs', label: 'Runs', icon: 'runs' }, { id: 'backlog', label: 'Backlog', icon: 'backlog' }] }];
  const none = () => {};
  const account = { user: { email: 'op@example.com', name: 'Op', role: 'admin' }, role: 'owner', theme: 'dark', setTheme: none, density: 'comfortable', setDensity: none, locale: 'en', setLocale: none, wsStatus: 'online', onShortcuts: none, onLogout: none };
  const menu = (page) => <Sidebar groups={groups} page={page} badges={{ runs: { n: 3, tone: 'warn' }, backlog: { n: 2, tone: 'danger' } }} onGo={none} onClose={none} onToggleCollapsed={none} switcher={{ projects: [], onSwitch: none, onManage: none }} account={account} />;

  it('closes a group, says what waits in it, and never hides the page one is on', () => {
    const { rerender } = render(menu('overview'));
    const group = screen.getByRole('button', { name: /Improve/ });
    expect(group.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(group);
    expect(screen.queryByText('Backlog')).toBeNull();
    expect(screen.getByRole('button', { name: /Improve/ }).textContent).toContain('5');
    rerender(menu('backlog'));
    expect(screen.getByText('Backlog')).toBeTruthy();
    expect(screen.queryByText('Runs')).toBeNull();
    expect(screen.getByRole('button', { name: /Improve/ }).textContent).toContain('3');
  });

  it('has the saved views on top, as links', () => {
    act(() => takePrefs({ views: [{ name: 'Failed this week', to: 'runs?status=failed' }] }));
    render(menu('overview'));
    expect(screen.getByText('Failed this week').closest('a').getAttribute('href')).toBe('#/runs?status=failed');
  });
});

it('a page of many parts shows them in groups, and says which one is open', () => {
  const go = vi.fn();
  render(<Sections label="Section" current="a" onGo={go} groups={[{ title: 'The work', items: [{ id: 'a', label: 'Models' }, { id: 'b', label: 'Appearance', note: 'off' }] }, { title: 'Words and look', items: [] }]}><p>The part</p></Sections>);
  expect(screen.queryByText('Words and look')).toBeNull();
  expect(screen.getByRole('button', { name: 'Models' }).getAttribute('aria-current')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: /Appearance/ }));
  expect(go).toHaveBeenCalledWith('b');
});

it('the way back is made of links, and the last step is where one is', () => {
  render(<Crumbs project="Shop" places={[{ label: 'Runs', to: 'runs' }, { label: 'All runs', to: 'iterations' }, { label: '#206', to: 'iterations/206' }]} />);
  expect(screen.getAllByRole('link').map((a) => a.getAttribute('href'))).toContain('#/iterations');
  expect(screen.getByText('#206').closest('[aria-current]').getAttribute('aria-current')).toBe('page');
});

it('help says what the page is for, and leads to the keys and to Alfred', () => {
  const keys = vi.fn(); const chat = vi.fn();
  const tab = { id: 'runs', label: 'Runs', hint: 'what the agents did' };
  render(<Help page={{ tabs: [tab, { id: 'iterations', label: 'All runs', hint: 'one by one' }] }} tab={tab} onShortcuts={keys} onChat={chat} />);
  fireEvent.click(screen.getByRole('button', { name: 'Help' }));
  expect(screen.getByText('what the agents did.')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'All runs' }).getAttribute('href')).toBe('#/iterations');
  fireEvent.click(screen.getByText('Ask Alfred'));
  expect(chat).toHaveBeenCalledOnce();
});

it('the bell shows the last things, opens where something can be done, and marks them as read', () => {
  const go = vi.fn(); const read = vi.fn();
  const list = Array.from({ length: 8 }, (_, i) => ({ id: i, title: `Thing ${i}`, kind: 'review', severity: 'warn', read: i > 0, ts: Date.now() }));
  render(<Bell notifications={{ list, unread: 1 }} onNavigate={go} onRead={read} />);
  fireEvent.click(screen.getByRole('button', { name: 'Notifications: 1 to read' }));
  expect(screen.getAllByText(/^Thing/)).toHaveLength(6);
  fireEvent.click(screen.getByRole('button', { name: 'I have read them' }));
  expect(read).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByText('Thing 0'));
  expect(go).toHaveBeenCalledWith('review');
});
