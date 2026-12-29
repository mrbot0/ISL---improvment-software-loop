import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import Table from './Table.jsx';
import { forgetPrefs, takePrefs } from '../../prefs.js';
import { api } from '../../api.js';

const saved = vi.hoisted(() => []);
vi.mock('../saving.js', async (original) => ({ ...(await original()), saveFile: (name, content) => saved.push([name, content]) }));

const PEOPLE = [
  { id: 1, name: 'Marta', runs: 12, team: 'Web', open: true },
  { id: 2, name: 'Luca', runs: 3, team: 'Core', open: true },
  { id: 3, name: 'Ada', runs: 40, team: 'Web', open: false },
  { id: 4, name: 'Zoe', runs: 7, team: 'Core', open: true },
];
const COLUMNS = [
  { key: 'name', label: 'Name', main: true },
  { key: 'runs', label: 'Runs', num: true, total: 'sum' },
  { key: 'team', label: 'Team', filter: 'choice' },
];
const draw = (props) => render(<Table id="people" name="People" rows={PEOPLE} columns={COLUMNS} {...props} />);
const names = () => screen.queryAllByRole('rowheader').map((c) => c.textContent);
const sortBy = (name) => fireEvent.click(within(screen.getByRole('columnheader', { name: new RegExp(`^${name}`) })).getByRole('button'));
const options = () => fireEvent.click(screen.getByRole('button', { name: /Columns and files/ }));

beforeEach(() => {
  cleanup();
  forgetPrefs();
  location.hash = '#/people';
  vi.spyOn(api, 'savePreferences').mockResolvedValue({});
});

describe('order', () => {
  it('goes up, then down, then back as it came, and says so to a screen reader', () => {
    draw();
    sortBy('Runs');
    expect(names()).toEqual(['Luca', 'Zoe', 'Marta', 'Ada']);
    expect(screen.getByRole('columnheader', { name: /^Runs/ })).toHaveAttribute('aria-sort', 'ascending');
    sortBy('Runs');
    expect(names()).toEqual(['Ada', 'Marta', 'Zoe', 'Luca']);
    sortBy('Runs');
    expect(names()).toEqual(['Marta', 'Luca', 'Ada', 'Zoe']);
  });

  it('is kept for the person, on every computer', () => {
    draw();
    sortBy('Name');
    expect(api.savePreferences).toHaveBeenLastCalledWith({ tables: { people: { sort: { key: 'name', dir: 'asc' } } } });
  });
});

describe('filters', () => {
  it('work together, are in the address, and are taken away with one press', async () => {
    draw();
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Filter by Team' }), { target: { value: 'Web' } });
    expect(names()).toEqual(['Marta', 'Ada']);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter by Runs' }), { target: { value: '>20' } });
    await waitFor(() => expect(names()).toEqual(['Ada']));
    expect(new URLSearchParams(location.hash.split('?')[1]).get('people')).toBe('team:Web~runs:>20');
    expect(screen.getByRole('status')).toHaveTextContent('1 of 4 shown');
    fireEvent.click(screen.getByRole('button', { name: 'Clear the filters' }));
    expect(names()).toHaveLength(4);
    expect(location.hash).toBe('#/people');
  });

  it('are there already when one opens a link that has them', () => {
    history.replaceState(null, '', '#/people?people=team%3ACore');
    draw();
    expect(names()).toEqual(['Luca', 'Zoe']);
    expect(screen.getByRole('combobox', { name: 'Filter by Team' })).toHaveValue('Core');
  });

  it('that leave nothing say so, and can still be changed', () => {
    history.replaceState(null, '', '#/people?people=name%3Anobody');
    draw();
    expect(screen.getByText('Nothing matches these filters')).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Filter by Name' })).toHaveValue('nobody');
  });
});

describe('the ones ticked', () => {
  it('get one action all together, and only those it makes sense for', async () => {
    const run = vi.fn().mockResolvedValue(true);
    draw({ actions: [{ label: 'Close', run, when: (p) => p.open }] });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all the rows shown' }));
    expect(screen.getByText('4 selected')).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Close (3)' })); });
    expect(run.mock.calls[0][0].map((p) => p.name)).toEqual(['Marta', 'Luca', 'Zoe']);
    expect(screen.queryByText(/selected/)).toBeNull();
  });

  it('are only the ones one sees: a filter leaves out the others', () => {
    draw({ actions: [{ label: 'Close', run: vi.fn() }] });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all the rows shown' }));
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Filter by Team' }), { target: { value: 'Web' } });
    expect(screen.getByText('2 selected')).toBeInTheDocument();
  });

  it('stay ticked when the action says it did not go through', async () => {
    draw({ actions: [{ label: 'Close', run: async () => false }] });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select: Luca' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Close' })); });
    expect(screen.getByText('1 selected')).toBeInTheDocument();
  });
});

describe('columns', () => {
  it('can be hidden, moved and put back', () => {
    draw();
    options();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Team' }));
    expect(screen.queryByRole('columnheader', { name: /Team/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Move before: Runs' }));
    expect(screen.getAllByRole('columnheader').map((h) => h.dataset.column)).toEqual(['runs', 'name']);
    fireEvent.click(screen.getByRole('button', { name: /Put it back as it was/ }));
    expect(screen.getAllByRole('columnheader').map((h) => h.dataset.column)).toEqual(['name', 'runs', 'team']);
  });

  it('stay in sight when one asks: they go first and stick there', () => {
    draw();
    options();
    fireEvent.click(screen.getByRole('button', { name: 'Keep in sight: Team' }));
    const first = screen.getAllByRole('columnheader')[0];
    expect(first.dataset.column).toBe('team');
    expect(first.style.position).toBe('sticky');
  });

  it('get wider with the mouse and with the keyboard', () => {
    draw();
    const handle = screen.getByRole('separator', { name: 'Width of Name' });
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    expect(api.savePreferences.mock.lastCall[0].tables.people.widths).toHaveProperty('name');
    expect(screen.getByRole('separator', { name: 'Width of Name' })).toHaveAttribute('aria-valuenow', '64');
  });

  it('hidden from the start until somebody asks for them', () => {
    draw({ columns: [...COLUMNS, { key: 'id', label: 'Number', off: true }] });
    expect(screen.queryByRole('columnheader', { name: /Number/ })).toBeNull();
    options();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Number' }));
    expect(screen.getByRole('columnheader', { name: /Number/ })).toBeInTheDocument();
  });
});

describe('groups and totals', () => {
  it('adds up each group and everything', () => {
    takePrefs({ tables: { people: { group: 'team' } } });
    draw();
    expect(screen.getAllByRole('row').filter((r) => r.className.includes('table-total')).map((r) => r.textContent.replace(/\s+/g, ' ').trim())).toEqual(['Total 10', 'Total 52', 'Total of all 62']);
    fireEvent.click(screen.getByRole('button', { name: /^Core/ }));
    expect(names().filter((n) => !/Core|Web/.test(n))).toEqual(['Marta', 'Ada']);
  });

  it('has no total for one row alone', () => {
    draw({ rows: PEOPLE.slice(0, 1) });
    expect(screen.queryByText('Total')).toBeNull();
  });
});

describe('a long list', () => {
  it('draws a hundred rows at a time', () => {
    draw({ rows: Array.from({ length: 250 }, (_, i) => ({ id: i, name: `P${i}`, runs: i, team: 'Web' })) });
    expect(names()).toHaveLength(100);
    fireEvent.click(screen.getByRole('button', { name: 'Show 100 more' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show 50 more' }));
    expect(names()).toHaveLength(250);
    expect(screen.queryByRole('button', { name: /more$/ })).toBeNull();
  });

  it('that comes from the server is filtered there, keeps its order and asks for the rest', async () => {
    const more = { total: 900, load: vi.fn(), ask: vi.fn() };
    draw({ more, columns: [{ key: 'name', label: 'Name', main: true, filter: 'text' }, { key: 'runs', label: 'Runs' }] });
    expect(screen.getByRole('status')).toHaveTextContent('900 rows');
    expect(within(screen.getByRole('columnheader', { name: 'Name' })).queryByRole('button')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter by Name' }), { target: { value: 'ada' } });
    await waitFor(() => expect(more.ask).toHaveBeenLastCalledWith({ name: 'ada' }));
    expect(names()).toHaveLength(4); // what is shown changes when the answer comes
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(more.load).toHaveBeenCalledOnce();
  });
});

describe('the file', () => {
  const take = async (what) => { options(); await act(async () => { fireEvent.click(screen.getByRole('button', { name: new RegExp(what) })); }); return saved.pop(); };

  it('has the columns and the rows one sees, in that order, with what they are worth', async () => {
    history.replaceState(null, '', '#/people?people=team%3AWeb');
    draw({ columns: [...COLUMNS, { key: 'id', label: 'Number', off: true }, { key: 'open', label: 'Open it', file: false, render: () => <button type="button">Open</button> }] });
    sortBy('Runs'); sortBy('Runs');
    const [name, csv] = await take('CSV file');
    expect(name).toMatch(/^people-\d{4}-\d\d-\d\d\.csv$/);
    expect(csv.slice(1)).toBe('Name,Runs,Team\r\nAda,40,Web\r\nMarta,12,Web\r\n');
    expect((await take('Excel file'))[0]).toMatch(/\.xlsx$/);
  });

  it('of a list that is on the server has all of it, not only the part that was read', async () => {
    draw({ more: { total: 5, load: vi.fn(), ask: vi.fn(), everything: vi.fn().mockResolvedValue([...PEOPLE, { id: 5, name: 'Eva', runs: 1, team: 'Core' }]) } });
    expect((await take('CSV file'))[1]).toContain('Eva,1,Core');
  });
});

describe('without a mouse, and without seeing it', () => {
  it('goes up and down along the same thing of each row', () => {
    const onOpen = vi.fn();
    draw({ onOpen, actions: [{ label: 'Close', run: vi.fn() }] });
    const luca = screen.getByRole('button', { name: 'Luca' });
    luca.focus();
    fireEvent.keyDown(luca, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Ada' }));
    fireEvent.click(document.activeElement);
    expect(onOpen).toHaveBeenCalledWith(PEOPLE[2]);
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it('has no fault that a machine can find', async () => {
    history.replaceState(null, '', '#/people?people=team%3AWeb');
    const { container } = draw({ onOpen: vi.fn(), actions: [{ label: 'Close', run: vi.fn() }] });
    options();
    expect((await axe(container)).violations).toEqual([]);
  });

  it('says the name of the column beside each value, for the phone', () => {
    draw();
    expect(within(screen.getAllByRole('row')[1]).getAllByRole('cell').map((c) => c.dataset.label)).toEqual(['Runs', 'Team']);
  });
});
