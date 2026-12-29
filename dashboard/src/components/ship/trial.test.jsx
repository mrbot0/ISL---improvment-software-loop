import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';

const { api } = vi.hoisted(() => ({ api: {} }));
vi.mock('../../api.js', () => ({ api }));

import { OpenPreviews, Preview } from './Previews.jsx';
import TrialAttacks from '../rules/TrialAttacks.jsx';
import { invalidateResource } from '../../hooks.js';
import { setLocale } from '../../i18n.js';

const SHA = 'abc1234def5678abc1234def5678abc1234def56';
const one = { id: 'p1', commit: SHA, title: 'Cart remembers', runId: 3, by: 'ann@example.test', state: 'open', why: null, note: null, output: null, parts: ['interface', 'server'], openedAt: Date.now(), until: Date.now(), url: 'http://p1.localhost:7879/?isl-key=k' };
const found = [
  { kind: 'database', where: '/rows', seen: 'GET /rows?name=1', severity: 'critical', what: 'What is written in the address or in the form becomes part of a query', how: 'Pass the values to the database as parameters, never inside the text of the query.' },
  { kind: 'database', where: '/more', seen: 'GET /more?name=1', severity: 'critical', what: 'What is written in the address or in the form becomes part of a query', how: 'Pass the values to the database as parameters, never inside the text of the query.' },
  { kind: 'framed', where: '/', seen: 'x', severity: 'low', what: 'Another site can put these pages inside one of its own', how: 'Add frame-ancestors to the Content-Security-Policy.' },
];
const last = { id: 1, at: Date.now(), commit: SHA, runId: null, writes: false, tried: 120, live: 8, left: 0, isolated: true, why: null, findings: found, current: true };
let rights;
const previews = (list, more) => api.previews.mockResolvedValue({ whyNot: null, most: 3, outside: false, previews: list, ...more });
const attacks = (d) => api.attacks.mockResolvedValue({ mode: { runs: false, writes: false }, going: false, last, ...d });

beforeEach(() => {
  setLocale('en');
  rights = ['code.read', 'loop.run', 'governance.write', 'backlog.write'];
  Object.assign(api, {
    roles: vi.fn(async () => ({ you: { role: 'x', capabilities: rights } })), previews: vi.fn(), openPreview: vi.fn().mockResolvedValue(one), closePreview: vi.fn().mockResolvedValue({}),
    attacks: vi.fn(), runAttacks: vi.fn().mockResolvedValue({}), setAttacksMode: vi.fn().mockResolvedValue({}), attacksToWork: vi.fn().mockResolvedValue({ added: 1 }),
  });
  invalidateResource('*');
});

describe('a change to open', () => {
  it('is started once, and then it is a link', async () => {
    previews([]);
    render(<Preview commit="abc1234" />);
    const start = await screen.findByRole('button', { name: /See it running/ });
    previews([one]);
    fireEvent.click(start);
    const link = await screen.findByRole('link', { name: /Open the preview/ });
    expect(api.openPreview).toHaveBeenCalledWith('abc1234');
    expect([link.href, link.rel]).toEqual([one.url, 'noopener noreferrer']);
  });

  it('is not offered to who may not read the code, nor started by who may not run', async () => {
    rights = ['project.read'];
    previews([one]);
    const { container } = render(<><Preview commit="abc1234" /><OpenPreviews /></>);
    await waitFor(() => expect(api.roles).toHaveBeenCalled());
    await act(async () => {});
    expect([container.textContent, api.previews.mock.calls.length]).toEqual(['', 0]); // not even asked before knowing
    rights = ['code.read'];
    invalidateResource('*');
    previews([]);
    render(<Preview commit="abc1234" />);
    await waitFor(() => expect(api.previews).toHaveBeenCalled());
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('the list says what is missing and closes one', async () => {
    previews([one, { ...one, id: 'p2', state: 'open', parts: ['interface'], note: 'the server started but never answered', output: 'no database' }, { ...one, id: 'p3', state: 'failed', parts: [], url: null, why: 'the build of web fails' }]);
    const { container } = render(<OpenPreviews />);
    const [first, second, third] = await screen.findAllByRole('listitem');
    expect(within(second).getByText('Only the interface is running: the server started but never answered')).toBeTruthy();
    expect(within(third).getByRole('alert').textContent).toBe('the build of web fails');
    expect(within(third).queryByRole('link')).toBeNull();
    fireEvent.click(within(first).getByRole('button', { name: /Close the preview/ }));
    await waitFor(() => expect(api.closePreview).toHaveBeenCalledWith('p1'));
    expect((await axe(container)).violations).toEqual([]);
  });
});

describe('the trial attacks', () => {
  it('put together what is the same mistake, and hand it over', async () => {
    attacks();
    const { container } = render(<TrialAttacks toast={vi.fn()} />);
    expect(await screen.findByText(/120 attacks on 8 addresses. What gave way is below/)).toBeTruthy();
    expect(screen.getAllByText('What is written in the address or in the form becomes part of a query')).toHaveLength(1);
    expect(screen.getByText('/more')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Add to the backlog: What is written/ }));
    await waitFor(() => expect(api.attacksToWork).toHaveBeenCalledWith(['database']));
    expect((await axe(container)).violations).toEqual([]);
  });

  it('ask before they write, and say why nothing was tried', async () => {
    attacks({ last: { ...last, live: 0, findings: [], why: 'it does not start' } });
    render(<TrialAttacks toast={vi.fn()} />);
    expect(await screen.findByText('Nothing could be tried: it does not start')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: /Try the requests that write too/ }));
    expect(api.setAttacksMode).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Try them too' }));
    await waitFor(() => expect(api.setAttacksMode).toHaveBeenCalledWith({ writes: true }));
  });

  it('never say that all is well when no address answered', async () => {
    attacks({ last: { ...last, live: 0, findings: [] } });
    render(<TrialAttacks toast={vi.fn()} />);
    expect(await screen.findByText(/no address answered/)).toBeTruthy();
    expect(screen.queryByText(/nothing gave way/)).toBeNull();
  });
});
