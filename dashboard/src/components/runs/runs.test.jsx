import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { mockApi } from '../../test/fixtures.js';
import { invalidateResource } from '../../hooks.js';
import { setLocale } from '../../i18n.js';

// The usual answers, except for what a test assigns.
vi.mock('../../api.js', () => {
  const usual = mockApi();
  return { api: new Proxy({}, { get: (own, name) => own[name] ?? usual[name] }) };
});

import { api } from '../../api.js';
import Runs from '../../views/Runs.jsx';
import Iterations from '../../views/Iterations.jsx';
import Flow from '../../views/Flow.jsx';
import Notifications, { targetOf } from '../../views/Notifications.jsx';
import Summary from '../../views/Summary.jsx';
import ProposalDetail from '../ProposalDetail.jsx';
import ProposalList from '../ProposalList.jsx';
import { GatePills, GateRecord } from '../GateRecord.jsx';
import { RunTasks } from './RunTasks.jsx';
import { splitFiles } from '../code.js';

const now = Date.now();
const fail = (message, status) => Object.assign(new Error(message), { status });
const noBlockers = async (container) => expect(await axe(container, { rules: { 'color-contrast': { enabled: false } } })).toHaveNoViolations();

beforeEach(() => act(async () => { setLocale('en'); invalidateResource('*'); }));

describe('the runs that ended badly', () => {
  const run = (id, status, more) => ({ id, status, planTitle: `Plan ${id}`, filesChanged: 0, restarts: 0, taskCounts: {}, totalTasks: 0, startedAt: now, failure: { kind: 'interruption', title: 'Stopped', explanation: 'the server went down', remedy: 'goes on' }, ...more });
  const board = { busy: false, count: 9, runs: [run(1, 'error'), run(2, 'interrupted'), run(3, 'interrupted')] };

  it('restarts only the runs on screen', async () => {
    api.problemRuns = vi.fn(async (status) => ({ ...board, runs: board.runs.filter((r) => !status || r.status === status) }));
    api.restartAllRuns = vi.fn(async () => ({ queued: 2 }));
    render(<Runs toast={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Interrupted' }));
    await waitFor(() => expect(screen.queryByText('Plan 1')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Restart these 2' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Restart them' }));
    await waitFor(() => expect(api.restartAllRuns).toHaveBeenCalledWith([2, 3]));
  });

  it('says how many runs clearing takes away, hidden ones included', async () => {
    api.problemRuns = vi.fn(async () => board);
    api.dismissAllRuns = vi.fn(async () => ({ dismissed: 9, undo: 'back' }));
    const toast = vi.fn();
    render(<Runs toast={toast} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Clear the list' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('9 runs are off the list', { type: 'success', undo: expect.any(Function) }));
  });

  it('shows a refusal', async () => {
    api.problemRuns = vi.fn(async () => board);
    api.dismissRun = vi.fn(async () => { throw fail('not allowed', 403); });
    const toast = vi.fn();
    render(<Runs toast={toast} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Take run #1 off this list' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('not allowed', { type: 'error' }));
  });
});

describe('one run', () => {
  const runs = [
    { id: 8, status: 'committed', planTitle: 'Speed up search', scores: { total: 90 }, startedAt: now },
    { id: 4, status: 'rolled_back', planTitle: 'Speed up search', scores: { total: 40 }, startedAt: now },
  ];
  const detail = (id) => ({ ...runs.find((r) => r.id === id), scores: { total: 90 }, phases: [], tasks: [], baseCommit: 'base123', commitSha: 'abc1234567', branch: 'work', diff: '' });
  const view = (props) => render(<Iterations iteration={{ recent: [] }} control={{ running: false, looping: false, restartable: [] }} actions={{}} toast={vi.fn()} {...props} />);

  beforeEach(() => {
    api.iterations = vi.fn(async () => runs);
    api.iteration = vi.fn(async (id) => detail(id));
    api.similarChanges = vi.fn(async () => ({ query: '', changes: [{ id: '8', title: 'Speed up search', score: 90, files: 2 }] }));
    api.contract = vi.fn(async () => ({ counts: { routes: 12, exportedSymbols: 0 } }));
    api.contractDiff = vi.fn(async () => ({ ok: true, diff: { breaking: [{ kind: 'route-removed', subject: 'GET /x' }], behavioural: [], additive: [], worst: 'breaking' } }));
  });

  it('shows the runs of one day, for who comes from a point of a chart, and all of them again', async () => {
    location.hash = '#/iterations?on=2026-12-03';
    view();
    const [start, end] = [new Date(2026, 11, 3).getTime(), new Date(2026, 11, 4).getTime()];
    await waitFor(() => expect(api.iterations).toHaveBeenCalledWith(250, undefined, { from: start, to: end }));
    expect(await screen.findByText(/^Ended on /)).toBeTruthy();
    api.iterations.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Show all the days' }));
    await waitFor(() => expect(api.iterations).toHaveBeenCalledWith(250, undefined, null));
    expect(location.hash).toBe('#/iterations');
    expect(screen.queryByText(/^Ended on /)).toBeNull();
  });

  it('says that nothing ended that day, instead of asking for a first run', async () => {
    location.hash = '#/iterations?on=2026-12-03';
    api.iterations = vi.fn(async () => []);
    view();
    expect(await screen.findByText('No run ended that day')).toBeTruthy();
    location.hash = '';
  });

  it('says whether this was tried before and how it went, and opens that run', async () => {
    view();
    const section = (await screen.findByRole('heading', { name: 'Similar past changes' })).closest('section');
    const past = await within(section).findByRole('button');
    expect(past.textContent).toContain('rolled back');
    expect(api.similarChanges).toHaveBeenCalledWith('Speed up search');
    fireEvent.click(past);
    await waitFor(() => expect(api.iteration).toHaveBeenCalledWith(4));
  });

  it('compares the contract only when asked, and only for what this run did', async () => {
    view();
    const ask = await screen.findByRole('button', { name: /Compare now/ });
    expect(api.contractDiff).not.toHaveBeenCalled();
    expect(api.contract).not.toHaveBeenCalled();
    fireEvent.click(ask);
    expect(await screen.findByText('GET /x')).toBeTruthy();
    expect(screen.getByText(/Address removed/)).toBeTruthy();
    expect(api.contractDiff).toHaveBeenCalledWith('abc1234567^', 'abc1234567');
    expect(screen.getByText(/Nothing that came later is included/)).toBeTruthy();
    expect(await screen.findByText('12')).toBeTruthy();
  });

  it('compares with the files of today when the run has no commit, and says so', async () => {
    api.iteration = vi.fn(async (id) => ({ ...detail(id), commitSha: null }));
    view();
    fireEvent.click(await screen.findByRole('button', { name: /Compare now/ }));
    expect(await screen.findByText('GET /x')).toBeTruthy();
    expect(api.contractDiff).toHaveBeenCalledWith('base123', null);
    expect(screen.getByText(/Later changes are included/)).toBeTruthy();
  });

  it('shows a similar attempt that is no longer in the list, with how it ended', async () => {
    api.similarChanges = vi.fn(async () => ({ query: '', changes: [{ id: '2', title: 'Make search quicker', status: 'rejected', why: 'Implementation error — the test suite fails', score: 30, files: 1 }] }));
    setLocale('it');
    try {
      view();
      const past = (await screen.findByText('Make search quicker')).closest('button');
      expect(past.textContent).toContain('Modifica sbagliata: i test falliscono');
    } finally {
      setLocale('en');
    }
  });

  it('says why a run failed in the language of the page', async () => {
    api.iteration = vi.fn(async (id) => ({ ...detail(id), status: 'error', failure: { kind: 'interruption', title: 'Interrupted — the server stopped mid-run', explanation: 'A step exceeded its time budget and was killed. The work was cut short, not rejected.', remedy: 'Restart: the edits are replayed into a fresh sandbox and the run continues from the "test" phase.' } }));
    setLocale('it');
    try {
      view();
      expect(await screen.findByText('Interrotta: il server si è fermato a metà esecuzione')).toBeTruthy();
      expect(screen.getByText(/ha superato il tempo a disposizione/)).toBeTruthy();
      expect(screen.getByText(/continua dal passo “Test”/)).toBeTruthy();
    } finally {
      setLocale('en');
    }
  });

  it('does not hide a comparison that failed', async () => {
    api.contractDiff = vi.fn(async () => { throw fail('HTTP 400', 400); });
    view();
    fireEvent.click(await screen.findByRole('button', { name: /Compare now/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('HTTP 400');
  });

  it('shows a refused start instead of swallowing it', async () => {
    const toast = vi.fn();
    view({ toast, actions: { startLoop: async () => { throw fail('not allowed', 403); } } });
    fireEvent.click(await screen.findByRole('button', { name: 'Start' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('not allowed', { type: 'error' }));
  });

  it('draws the reason a run stopped, not the name of its icon', async () => {
    view({ control: { running: false, restartable: [{ id: 4, status: 'interrupted', failure: { kind: 'interruption', title: 'Stopped' }, filesChanged: 2 }] } });
    const row = (await screen.findByRole('button', { name: 'Restart run #4' })).closest('li');
    expect(row.textContent).toContain('interrupted');
    expect(row.textContent).not.toContain('pause');
  });

  it('has no blockers for a keyboard or a screen reader', async () => {
    const { container } = view();
    await screen.findByRole('heading', { name: 'Similar past changes' });
    await noBlockers(container);
  });
});

describe('what the checks found', () => {
  it('does not paint a failed check green: the detail keeps the verdict one level down', () => {
    render(<GateRecord gates={{}} detail={{ coverage: { applicable: true, pct: 12, executable: 25, floor: 50, mode: 'enforce', verdict: { pass: false, reason: 'only 12% is tested' } } }} />);
    expect(screen.getByText('12% of 25 new lines').className).toContain('bad');
    expect(screen.getByText('only 12% is tested')).toBeTruthy();
  });

  it('says which mistakes the tests let through, and why they were not tried', () => {
    const { unmount } = render(<><GatePills gates={{ mutation: { checked: true, tried: 3, noticed: 1 } }} /><GateRecord gates={{}} detail={{ mutation: { checked: true, tried: 3, noticed: 1, mode: 'enforce', missed: [{ file: 'fees.js', line: 7, from: '>', to: '<=' }] } }} /></>);
    expect(screen.getByText('mistakes the tests noticed: 1 of 3')).toBeTruthy();
    expect(screen.getByText(/fees\.js:7/)).toBeTruthy();
    expect(screen.getByText('If they notice none, the change is undone')).toBeTruthy();
    unmount();
    act(() => setLocale('it'));
    render(<GateRecord gates={{}} detail={{ mutation: { checked: false, reason: 'no suite looks at the changed files', mode: 'advisory' } }} />);
    expect(screen.getByText('nessun gruppo di test guarda i file modificati')).toBeTruthy();
  });

  it('shows how one would know that a task worked, and what it removes on purpose', () => {
    render(<RunTasks tasks={[{ id: 1, title: 'Faster desk', status: 'done' }, { id: 2, title: 'Other', status: 'done' }]} plan={{ tasks: [{ title: 'Faster desk', acceptance: 'one query instead of ten', breaks: ['openAll'] }] }} />);
    expect(screen.getByText('It has worked when: one query instead of ten')).toBeTruthy();
    expect(screen.getByText('Removes on purpose: openAll')).toBeTruthy();
    expect(screen.getAllByText(/It has worked when/)).toHaveLength(1);
  });
});

describe('a diff', () => {
  const lines = (body, head = '@@ -1,3 +1,3 @@') => splitFiles(['diff --git a/q.sql b/q.sql', '--- a/q.sql', '+++ b/q.sql', head, ...body].join('\n'))[0];

  it('counts a removed "--" comment and an added "++" line, which look like file headers', () => {
    const f = lines([' select 1;', '--- old comment', '+-- new comment', '+++i;', '-x'], '@@ -1,3 +1,3 @@');
    expect([f.add, f.del]).toEqual([2, 2]);
    expect(f.lines.find((l) => l.text === '--- old comment').kind).toBe('del');
  });

  it('keeps the next file apart when a hunk was cut short', () => {
    const files = splitFiles(['diff --git a/a b/a', '@@ -1,9 +1,9 @@', '+one', 'diff --git a/b b/b', '@@ -0,0 +1 @@', '+two'].join('\n'));
    expect(files.map((f) => [f.path, f.add])).toEqual([['a', 1], ['b', 1]]);
  });
});

describe('notifications', () => {
  it.each([
    ['iteration:206', 'iteration', 'iterations/206'], ['iteration', 'iteration', 'iterations'], ['review', 'governance', 'review'], ['#context', 'system', 'context'], ['#compliance', 'system', 'compliance'],
    ['runtime', 'system', 'runtime'], [null, 'rollback', 'reliability'], [undefined, 'unheard-of', null],
  ])('link %s of kind %s leads to %s', (link, kind, tab) => expect(targetOf({ link, kind })).toBe(tab));

  const one = { id: 1, ts: now, kind: 'iteration', severity: 'warning', title: 'A thing', read: false };

  it('keeps marking what was unread after the badge went out', async () => {
    const actions = { readNotifications: vi.fn(async () => {}) };
    const { rerender } = render(<Notifications notifications={{ list: [one], unread: 1 }} actions={actions} />);
    expect(actions.readNotifications).toHaveBeenCalledTimes(1);
    rerender(<Notifications notifications={{ list: [{ ...one, read: true }], unread: 0 }} actions={actions} />);
    expect(screen.getByText('unread')).toBeTruthy();
  });

  it('are taken away together, all the equal ones of a group, or kept as unread', async () => {
    const markNotifications = vi.fn(async () => {});
    const list = [{ ...one, id: 3, read: true }, { ...one, id: 2, read: true }, { ...one, id: 1, title: 'Another', read: true }];
    render(<Notifications notifications={{ list, unread: 0 }} actions={{ markNotifications }} />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select: A thing' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Take away' })); });
    expect(markNotifications).toHaveBeenLastCalledWith([3, 2], 'away');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all the notifications' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Keep as unread' })); });
    expect(markNotifications).toHaveBeenLastCalledWith([3, 2, 1], 'unread');
  });

  it('counts "warning" as a warning, and survives a refused "read"', async () => {
    render(<Notifications notifications={{ list: [one], unread: 1 }} actions={{ readNotifications: async () => { throw fail('no', 403); } }} />);
    expect(screen.getByRole('button', { name: /Warnings/ })).toBeTruthy();
  });
});

describe('what landed', () => {
  it('opens a change in a dialog, and says when it cannot be loaded', async () => {
    api.commitDetail = vi.fn(async () => { throw fail('gone', 404); });
    render(<Summary toast={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: /Improve x/ }));
    const dialog = screen.getByRole('dialog');
    expect((await within(dialog).findByRole('alert')).textContent).toContain('gone');
    expect(within(dialog).getByRole('button', { name: 'Close' })).toBeTruthy();
  });
});

describe('proposals', () => {
  const p = (id, more) => ({ id, agentId: 'tests', title: `Proposal ${id}`, status: 'verified', severity: 'low', additions: 1, deletions: 0, paths: ['a'], createdAt: now, verification: { ok: true, checks: [] }, diff: '', ...more });

  it('puts what can be decided first, then the most severe', () => {
    render(<ProposalList proposals={[p(1), p(2, { status: 'failed', severity: 'critical' }), p(3, { severity: 'high' })]} onOpen={() => {}} />);
    expect(screen.getAllByText(/^Proposal \d$/).map((e) => e.textContent)).toEqual(['Proposal 3', 'Proposal 1', 'Proposal 2']);
  });

  it('does not carry a note over to another proposal', async () => {
    api.proposal = vi.fn(async (id) => p(id));
    const { rerender } = render(<ProposalDetail id={1} onClose={() => {}} />);
    fireEvent.change(await screen.findByRole('textbox', { name: 'Note (optional)' }), { target: { value: 'about the first' } });
    rerender(<ProposalDetail id={2} onClose={() => {}} />);
    await screen.findByRole('heading', { name: 'Proposal 2' });
    expect(screen.getByRole('textbox', { name: 'Note (optional)' }).value).toBe('');
  });

  it('keeps the note when the server refuses', async () => {
    api.proposal = vi.fn(async (id) => p(id));
    api.approve = vi.fn(async () => { throw fail('not allowed', 403); });
    render(<ProposalDetail id={3} onClose={() => {}} />);
    fireEvent.change(await screen.findByRole('textbox', { name: 'Note (optional)' }), { target: { value: 'fine by me' } });
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect((await screen.findByRole('alert')).textContent).toBe('not allowed');
    expect(screen.getByRole('textbox', { name: 'Note (optional)' }).value).toBe('fine by me');
  });
});

describe('for a keyboard or a screen reader', () => {
  it('the live view has no blockers, running or idle', async () => {
    api.events = vi.fn(async () => [{ id: 1, type: 'iteration.phase', iterationId: 7, phase: 'plan', status: 'ok', score: 80, summary: 's', ts: now }]);
    const run = { id: 7, status: 'committed', planTitle: 'P', scores: { total: 80 }, finishedAt: now };
    const { container, rerender } = render(<Flow events={[]} orchestrator={{ fleet: { queued: ['tests'] } }} iteration={{ recent: [run] }} activeRun={{ id: 7, phase: 'plan', startedAt: now, phaseAt: now }} />);
    expect(await screen.findByText('Plan: done, score 80')).toBeTruthy();
    await noBlockers(container);
    rerender(<Flow events={[]} orchestrator={{}} iteration={{ recent: [run] }} activeRun={null} />);
    await noBlockers(container);
  });

  it('a proposal has no blockers', async () => {
    api.proposal = vi.fn(async (id) => ({ id, agentId: 'tests', title: 'A proposal', rationale: 'r', status: 'failed', severity: 'high', confidence: 60, paths: ['a'], additions: 1, deletions: 2, createdAt: now, diff: 'diff --git a/x b/x\n@@ -1 +1 @@\n-a\n+b', verification: { ok: false, checks: [{ name: 'lint', ok: false, exitCode: 2, ms: 1500, output: '' }] } }));
    const { container } = render(<ProposalDetail id={41} onClose={() => {}} />);
    await screen.findByRole('heading', { name: 'A proposal' });
    await noBlockers(container);
  });
});
