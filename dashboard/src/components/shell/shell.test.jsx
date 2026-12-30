import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { mockApi } from '../../test/fixtures.js';
import { navCatalog } from '../../nav.js';
import { setLocale } from '../../i18n.js';

vi.mock('../../api.js', () => ({ api: mockApi() }));

import Sidebar from './Sidebar.jsx';
import Topbar from './Topbar.jsx';
import PipelineControl from './PipelineControl.jsx';
import { ShutdownScreen } from './Screens.jsx';
import Menu, { MenuItem } from '../Menu.jsx';
import { useConfirm } from '../ConfirmDialog.jsx';

const noop = () => {};
const account = { user: { email: 'op@example.com', name: 'Op', role: 'admin' }, role: 'owner', theme: 'dark', setTheme: noop, density: 'comfortable', setDensity: noop, locale: 'en', setLocale: noop, wsStatus: 'online', onShortcuts: noop, onLogout: noop };
const switcher = { projects: [{ id: 'a', name: 'Shop' }], active: { id: 'a', name: 'Shop' }, onSwitch: noop, onManage: noop };
const side = (props = {}) => render(<Sidebar groups={navCatalog(true)} page="runs" badges={{ runs: { n: 3, tone: 'warn' } }} onGo={noop} onSearch={noop} onChat={noop} onClose={noop} onToggleCollapsed={noop} switcher={switcher} account={account} {...props} />);

beforeEach(() => setLocale('en'));

describe('the main menu', () => {
  it('shows every page, marks the current one and says what waits there', () => {
    side();
    const current = screen.getByRole('button', { name: /^Runs/ });
    expect(current.getAttribute('aria-current')).toBe('page');
    expect(current.textContent).toContain('3');
    expect(screen.getAllByRole('button', { current: 'page' })).toHaveLength(1);
    expect(screen.getByRole('button', { name: /^Admin/ })).toBeTruthy();
  });

  it('keeps every name readable when it is reduced to icons', () => {
    side({ collapsed: true });
    expect(screen.getByRole('button', { name: 'Runs' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Expand menu' })).toBeTruthy();
  });

  it('speaks Italian', () => {
    act(() => setLocale('it'));
    side();
    expect(screen.getByRole('button', { name: /^Esecuzioni/ })).toBeTruthy();
  });

  it('has no blockers for a keyboard or a screen reader', async () => {
    const { container } = side();
    expect(await axe(container, { rules: { 'color-contrast': { enabled: false } } })).toHaveNoViolations();
  });

  it('offers the shutdown only to who may do it', () => {
    side();
    fireEvent.click(screen.getByRole('button', { name: 'Your account' }));
    expect(screen.queryByText('Shut down ISL')).toBeNull();
  });
});

describe('the pipeline control', () => {
  const control = { looping: true, running: true, current: 41, todayCount: 3, maxPerDay: 50, parallel: { maxTasks: 2 }, batch: { improvements: 3, features: 2 }, restartable: [{ id: 9 }] };
  const actions = { startLoop: vi.fn(), stopLoop: vi.fn(), cancelCurrent: vi.fn(), runIteration: vi.fn(), restartLoop: vi.fn() };
  const props = { control, actions, guard: (fn) => fn(), onNavigate: vi.fn(), onExport: noop };

  it('says what is happening and offers the one opposite action', () => {
    const { rerender } = render(<PipelineControl {...props} />);
    expect(screen.getByText('Running #41')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(actions.stopLoop).toHaveBeenCalledOnce();
    rerender(<PipelineControl {...props} control={{ ...control, looping: false, running: false }} />);
    expect(screen.getByText('Stopped')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start' })).toBeTruthy();
  });

  it('does not offer a second run while one is going', () => {
    render(<PipelineControl {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'More pipeline actions' }));
    expect(screen.getByRole('button', { name: /Run once now/ }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Cancel this run/ }));
    expect(actions.cancelCurrent).toHaveBeenCalledOnce();
  });

  it('is switched off for a role that may only look, and the bar says why', () => {
    render(<Topbar places={[{ label: 'Runs', to: 'runs' }]} help={{}} access={{ role: 'viewer', capabilities: ['project.read', 'code.read'] }} wsStatus="online" repo={{}} onNavigate={noop} pipeline={props} />);
    expect(screen.getByText('View only').closest('[title]').title).toContain('Can look');
    const stop = screen.getByRole('button', { name: 'Stop' });
    expect(stop.disabled).toBe(true);
    expect(stop.className).toContain('hidden sm:inline-flex'); // on a phone it would push the rest off the screen
  });
});

describe('Topbar', () => {
  const bar = (title) => <Topbar places={[{ label: title, to: 'runs' }, { label: 'All runs', to: 'iterations' }, { label: '#206', to: 'iterations/206' }]} help={{}} project="Flower shop" access={null} wsStatus="online" repo={{}} onNavigate={noop} pipeline={{ control: {}, actions: {}, guard: noop }} />;

  it('says the project and the page, with one heading for the page', () => {
    render(bar('Runs'));
    expect(screen.getByRole('link', { name: 'Flower shop' }).getAttribute('href')).toBe('#/projects');
    expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual(['Runs']);
    expect(screen.getByText('#206').getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'All runs' }).getAttribute('href')).toBe('#/iterations');
  });
});

describe('Menu', () => {
  const open = () => {
    render(<Menu label="More" trigger="…">{(close) => <><MenuItem label="One" onClick={close} /><MenuItem label="Two" /></>}</Menu>);
    const button = screen.getByRole('button', { name: 'More' });
    fireEvent.click(button);
    return button;
  };

  it('closes on Escape and gives the focus back', () => {
    const button = open();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    fireEvent.keyDown(screen.getByText('One'), { key: 'Escape' });
    expect(screen.queryByText('One')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('closes when something else is pressed, and moves with the arrows', () => {
    const button = open();
    fireEvent.keyDown(button, { key: 'ArrowDown' });
    expect(document.activeElement.textContent).toBe('One');
    fireEvent.keyDown(document.activeElement, { key: 'ArrowDown' });
    expect(document.activeElement.textContent).toBe('Two');
    fireEvent.pointerDown(document.body);
    expect(screen.queryByText('One')).toBeNull();
  });
});

describe('a confirmation that must be typed', () => {
  function Asker({ onAnswer }) {
    const [confirm, ui] = useConfirm();
    return <>{ui}<button type="button" onClick={async () => onAnswer(await confirm({ title: 'Off?', typed: 'ISL', confirmLabel: 'Shut down' }))}>ask</button></>;
  }

  it('does nothing until the word is right', async () => {
    const answer = vi.fn();
    render(<Asker onAnswer={answer} />);
    fireEvent.click(screen.getByText('ask'));
    const go = screen.getByRole('button', { name: 'Shut down' });
    expect(go.disabled).toBe(true);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'isl' } });
    expect(go.disabled).toBe(false);
    fireEvent.click(go);
    await waitFor(() => expect(answer).toHaveBeenCalledWith(true));
  });
});

it('the last screen says how to come back, and what happened to the run', () => {
  render(<ShutdownScreen result={{ cancelledIteration: 12 }} />);
  expect(screen.getByText('node supervisor.mjs')).toBeTruthy();
  expect(screen.getByText(/run in progress was interrupted/)).toBeTruthy();
});
