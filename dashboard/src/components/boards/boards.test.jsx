import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import italian from '../../i18n.it.js';
import { invalidateResource } from '../../hooks.js';
import { API_SHAPES } from '../../test/shapes.js';

const api = vi.hoisted(() => ({}));
vi.mock('../../api.js', () => ({ api: new Proxy(api, { get: (t, k) => (t[k] ??= vi.fn()), has: () => true }) }));
const { reasons, stateOf, together } = await import('./projects.js');
const { PANELS } = await import('./panels.jsx');
const { ahead } = await import('./Compared.jsx');
const { default: Board } = await import('./Board.jsx');
const { default: Wall } = await import('./Wall.jsx');
const { default: Boards } = await import('../../views/Boards.jsx');
const { default: Portfolio } = await import('../../views/Portfolio.jsx');
const { default: Report, explained } = await import('../../views/Report.jsx');
const { ABOUT } = await import('../numbers.js');

const context = { control: { looping: false }, activeRun: null, events: [], codeStats: null, project: { id: 'shop', name: 'Shop' }, onNavigate: vi.fn() };
const answers = (over = {}) => { for (const [k, v] of Object.entries({ ...API_SHAPES, ...over })) api[k] = vi.fn().mockResolvedValue(v); };
beforeEach(() => { answers(); ['boards', 'projects', 'projects-overview'].forEach(invalidateResource); });
afterEach(() => { vi.useRealTimers(); document.documentElement.style.fontSize = ''; });

describe('every project, and which one needs somebody', () => {
  const list = [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }, { id: 'c', name: 'Gamma' }, { id: 'd', name: 'Old', archived: true }];
  const now = [{ id: 'a', started: true, health: 80, healthBefore: 78, reviews: 0, questions: 0, warnings: 0 }, { id: 'b', started: true, health: 60, healthBefore: 70, reviews: 2, questions: 1, warnings: 0, last: { status: 'error', at: 1 } }, { id: 'c', started: false }];

  it('puts the ones in trouble first, and leaves out what is put away', () => {
    const rows = together(list, now, [{ id: 'a', landed: 4, cost: 2, over: [] }]);
    expect(rows.map((p) => p.name)).toEqual(['Beta', 'Alpha', 'Gamma']);
    expect(rows.map(stateOf)).toEqual(['needs', 'quiet', 'new']);
    expect(rows[0].waiting).toBe(3);
  });

  it('says what it does not know, and not zero', () => {
    const [p] = together([list[0]], [], []);
    expect([p.landed, p.cost, p.health, p.waiting]).toEqual([undefined, undefined, undefined, null]);
  });

  it('takes a small fall of the health for the noise it is', () => {
    expect(reasons({ health: 76, healthBefore: 80 })).toEqual([]);
    expect(reasons({ health: 75, healthBefore: 80 })).toHaveLength(1);
  });

  it('names the best only where one way is better, and somebody is behind', () => {
    const projects = [{ id: 'a', health: 80 }, { id: 'b', health: 60 }, { id: 'c' }];
    const health = { better: 'up', of: (p) => p.health };
    expect(ahead(projects, health)).toEqual(['a']);
    expect(ahead(projects, { ...health, better: 'down' })).toEqual(['b']);
    expect(ahead(projects, { of: health.of })).toBeNull();
    expect(ahead([projects[0], { id: 'd', health: 80 }], health)).toBeNull();
    expect(ahead([projects[0], projects[2]], health)).toBeNull();
  });

  it('puts two of them beside each other, and keeps them in the address', async () => {
    answers({ projects: { ...API_SHAPES.projects, list }, projectsOverview: { projects: now } });
    render(<Portfolio onSwitch={vi.fn()} onNavigate={vi.fn()} toast={vi.fn()} />);
    expect(await screen.findByText(/1 project needs somebody: Beta\./)).toBeInTheDocument();
    for (const name of ['Alpha', 'Beta']) fireEvent.click(within(screen.getByText(name, { selector: 'th *, th' }).closest('tr')).getByRole('checkbox'));
    fireEvent.click(await screen.findByRole('button', { name: /Put them beside each other/ }));
    const beside = await screen.findByRole('region', { name: 'Beside each other' });
    expect(within(beside).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Figure', 'Beta', 'Alpha']);
    expect(location.hash).toMatch(/beside=b(%2C|,)a/);
  });
});

describe('a dashboard', () => {
  it('has panels with a name of their own, in Italian too', () => {
    expect(new Set(PANELS.map((p) => p.id)).size).toBe(PANELS.length);
    expect(PANELS.flatMap((p) => [p.title, p.hint]).filter((s) => !italian[s])).toEqual([]);
  });

  it.each(PANELS.map((p) => [p.title, p]))('draws «%s» also when there is no answer yet, and makes nothing up', async (_, panel) => {
    invalidateResource('*');
    for (const k of Object.keys(API_SHAPES)) api[k] = vi.fn().mockResolvedValue(null);
    const { container } = render(panel.draw(context));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(container.textContent).not.toMatch(/NaN|undefined|null|never been checked|No unsafe change/);
  });

  it('leaves out a panel that ISL no longer has', () => {
    const { container } = render(<Board panels={[{ id: 'gone', wide: true }, { id: 'activity', wide: false }]} context={context} />);
    expect(container.querySelectorAll('.grid > div')).toHaveLength(1);
  });

  it('is written with its panels in the order they were put, and says who else sees it', async () => {
    answers({ boards: { ...API_SHAPES.boards, boards: [] } });
    api.createBoard = vi.fn().mockResolvedValue({ id: 'new' });
    render(<Boards context={context} online toast={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'New dashboard' }));
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: ' Costs ' } });
    for (const title of ['The main figures', 'Health over time', 'Needs you', 'What landed']) fireEvent.click(screen.getByRole('button', { name: `Take away "${title}"` }));
    fireEvent.click(screen.getByRole('button', { name: 'Add "Technical debt"' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move "Technical debt" up' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Technical debt: as wide as the page' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sales' }));
    fireEvent.click(screen.getByRole('button', { name: /Save/ }));
    await waitFor(() => expect(api.createBoard).toHaveBeenCalled());
    expect(api.createBoard.mock.calls[0][0]).toEqual({ name: 'Costs', panels: [{ id: 'debt', wide: true }, { id: 'runs', wide: false }], shared: { everyone: false, roles: [], groups: ['g1'] } });
  });

  it('of somebody else can be copied and not changed', async () => {
    const theirs = { ...API_SHAPES.boards.boards[0], mine: false, mayChange: false, owner: 'Lia', shared: { everyone: true, roles: [], groups: [] } };
    answers({ boards: { ...API_SHAPES.boards, boards: [theirs] } });
    render(<Boards context={context} online toast={vi.fn()} />);
    expect(await screen.findByText('made by Lia')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Other actions: Monday meeting' }));
    expect(screen.queryByText('Change the dashboard')).toBeNull();
    fireEvent.click(screen.getByText('Make a copy of my own'));
    expect(screen.getByLabelText(/^Name/)).toHaveValue('Monday meeting, copy');
    expect(screen.getByRole('checkbox', { name: 'Everybody who uses ISL' })).not.toBeChecked();
  });
});

describe('on the monitor of a wall', () => {
  const boards = [{ id: '1', name: 'One', panels: [{ id: 'activity' }] }, { id: '2', name: 'Two', panels: [{ id: 'activity' }] }];
  const wall = (over) => <Wall boards={boards} start="1" every={0} onEvery={vi.fn()} onBoard={vi.fn()} context={context} online onClose={vi.fn()} {...over} />;

  it('goes from one dashboard to the next, and stays where it is if nobody asked', () => {
    vi.useFakeTimers();
    const next = vi.fn();
    const { rerender } = render(wall({ onBoard: next }));
    act(() => { vi.advanceTimersByTime(400_000); });
    expect(next).not.toHaveBeenCalled();
    rerender(wall({ onBoard: next, every: 60 }));
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(next).toHaveBeenCalledWith('2');
    rerender(wall({ onBoard: next, every: 60, start: '2' }));
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(next).toHaveBeenLastCalledWith('1');
  });

  it('is larger while it is open, says when the figures are old, and closes with Escape', () => {
    const close = vi.fn();
    const { rerender, unmount } = render(wall({ onClose: close }));
    expect(document.documentElement.style.fontSize).toBe('20px');
    expect(screen.queryByRole('status')).toBeNull();
    rerender(wall({ onClose: close, online: false }));
    expect(screen.getByRole('status')).toHaveTextContent('No connection: these figures are old');
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'One' }), { key: 'Escape' });
    expect(close).toHaveBeenCalled();
    unmount();
    expect(document.documentElement.style.fontSize).toBe('');
  });
});

describe('the report', () => {
  const show = () => render(<Report project={{ id: 'shop', name: 'Shop' }} user={{ name: 'Ann' }} context={context} />);

  it('prints what is ticked, on white, with a name for the file', async () => {
    const seen = vi.fn();
    window.print = () => { window.dispatchEvent(new Event('beforeprint')); seen(document.documentElement.dataset.theme, document.title); window.dispatchEvent(new Event('afterprint')); };
    document.documentElement.dataset.theme = 'dark'; document.title = 'Management · ISL';
    show();
    const sheet = screen.getByRole('article', { name: 'The report' });
    expect(await within(sheet).findByRole('heading', { name: 'Technical debt' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Technical debt' }));
    expect(within(sheet).queryByRole('heading', { name: 'Technical debt' })).toBeNull();
    fireEvent.change(screen.getByLabelText(/^A few words at the top/), { target: { value: 'A good month.' } });
    expect(within(sheet).getByText('A good month.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Print or save as PDF/ }));
    expect(seen).toHaveBeenCalledWith('light', 'ISL - Shop - Last 30 days');
    expect([document.documentElement.dataset.theme, document.title]).toEqual(['dark', 'Management · ISL']);
  });

  it('can be about a dashboard, and then says which project the figures are of', async () => {
    show();
    await screen.findByRole('option', { name: 'Monday meeting' });
    fireEvent.change(screen.getByLabelText('What it is about'), { target: { value: 'b1' } });
    const sheet = screen.getByRole('article', { name: 'The report' });
    expect(within(sheet).getByRole('heading', { level: 2, name: 'Monday meeting' })).toBeInTheDocument();
    expect(within(sheet).getByText('Where a panel is about one project, it is Shop.')).toBeInTheDocument();
  });

  it('explains at the end every figure that it can hold', () => {
    const all = explained(PANELS.map((p) => p.id));
    expect(all.filter((k) => !ABOUT[k])).toEqual([]);
    expect(PANELS.filter((p) => p.paper && p.id !== 'languages' && !explained([p.id]).length).map((p) => p.id)).toEqual([]);
  });
});
