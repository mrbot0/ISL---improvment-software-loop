import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { setLocale } from '../../i18n.js';
import { invalidateResource } from '../../hooks.js';
import { API_SHAPES } from '../../test/shapes.js';
import { ToastProvider } from '../Toast.jsx';

const api = vi.hoisted(() => ({}));
vi.mock('../../api.js', () => ({ api }));

import Advice from './Advice.jsx';
import Blocks from './Blocks.jsx';
import ManagerDetail from './ManagerDetail.jsx';
import ManagerRules from './ManagerRules.jsx';
import Today from '../../views/Today.jsx';
import Reliability from '../../views/Reliability.jsx';
import Glossary from '../project/Glossary.jsx';
import Contracts from '../project/Contracts.jsx';
import BacklogGoal from '../fleet/BacklogGoal.jsx';

const now = Date.now();
const rights = (...mine) => ({ you: { role: 'operator', capabilities: mine } });
const ALL = ['governance.write', 'scope.write', 'backlog.write', 'loop.run', 'agents.run', 'services.run', 'context.write'];
const show = (ui) => render(<ToastProvider>{ui}</ToastProvider>);
const clean = (c) => axe(c, { rules: { 'color-contrast': { enabled: false } } });

beforeEach(() => {
  setLocale('en');
  for (const [name, value] of Object.entries(API_SHAPES)) api[name] = vi.fn().mockResolvedValue(value);
  Object.assign(api, {
    roles: vi.fn().mockResolvedValue(rights(...ALL)),
    decideAdvice: vi.fn().mockResolvedValue({ advice: {}, said: 'Up to 3 task(s) at the same time from now on.' }),
    saveManagerSettings: vi.fn().mockResolvedValue(API_SHAPES.managerSettings),
    setGoal: vi.fn().mockResolvedValue({}), defineTerm: vi.fn().mockResolvedValue({}), forgetTerm: vi.fn().mockResolvedValue({}),
    tryServices: vi.fn().mockResolvedValue({ tried: 1 }), reliabilitySignal: vi.fn().mockResolvedValue({ ok: true }),
  });
});
afterEach(() => { cleanup(); setLocale('en'); act(() => invalidateResource('*')); });

describe('an advice', () => {
  const advice = { id: 4, what: 'Try 3 together.', action: { do: 'set_parallel', value: 3 }, since: now - 3 * 86_400_000 };

  it('is done with its button, and says what was done', async () => {
    show(<Advice advice={advice} />);
    expect(screen.getByText(/Try 3 together/).textContent).toMatch(/first said 3d ago/);
    fireEvent.click(screen.getByRole('button', { name: 'Do it' }));
    expect(await screen.findByText('Up to 3 task(s) at the same time from now on.')).toBeTruthy();
    expect(api.decideAdvice).toHaveBeenCalledWith(4, { decision: 'follow' });
  });

  it('is refused only with a reason, and put off for the days chosen', async () => {
    show(<Advice advice={advice} />);
    fireEvent.click(screen.getByRole('button', { name: 'No, thanks' }));
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Why not/), { target: { value: 'the model is shared' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(api.decideAdvice).toHaveBeenCalledWith(4, { decision: 'close', reason: 'the model is shared' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Later' }));
    fireEvent.change(screen.getByLabelText('Say it again in'), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(api.decideAdvice).toHaveBeenCalledWith(4, { decision: 'postpone', days: 30 }));
  });

  it('offers the agent that can look into it, to who may start one', async () => {
    const asks = { ...advice, action: null, helper: { id: 'debugging-rca', name: 'Debugging RCA' } };
    show(<Advice advice={asks} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Have Debugging RCA look into it' }));
    await waitFor(() => expect(api.decideAdvice).toHaveBeenCalledWith(4, { decision: 'ask' }));
    cleanup();
    act(() => invalidateResource('*'));
    api.roles = vi.fn().mockResolvedValue(rights('scope.write'));
    show(<Advice advice={asks} />);
    await screen.findByRole('button', { name: 'I did it' });
    expect(screen.queryByRole('button', { name: /look into it/ })).toBeNull();
  });

  it('has no buttons for who may not decide, and only the way there when there is nothing to do for you', async () => {
    api.roles = vi.fn().mockResolvedValue(rights());
    show(<Advice advice={{ ...advice, action: { do: 'open', page: 'context' } }} />);
    await waitFor(() => expect(screen.queryByRole('button')).toBeNull());
    expect(screen.getByRole('link', { name: 'Open the page' }).getAttribute('href')).toBe('#/context');
  });
});

describe('behind a manager', () => {
  it('answers its questions, shows its figures and its history', async () => {
    api.manager = vi.fn().mockResolvedValue({ ...API_SHAPES.manager, advice: [{ id: 1, text: 'Do x', status: 'closed', reason: 'not now', by: 'a@b.c', decidedAt: now, followed: 2, solved: 1, since: now, endedAt: null }] });
    show(<ManagerDetail name="Quality" onClose={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Which check fails most?' }));
    await waitFor(() => expect(api.askManager).toHaveBeenCalledWith('Quality', 'which_check_fails'));
    expect(screen.getByText(/you said no/).textContent).toMatch(/“not now” · it was enough 1 times out of 2/);
    expect(screen.getByRole('img', { name: /Day by day/ })).toBeTruthy();
    expect(await clean(document.body)).toHaveNoViolations();
  });

  it('tries a number on the past before saving it', async () => {
    show(<ManagerDetail name="Quality" onClose={() => {}} />);
    const box = await screen.findByLabelText(/Alarm when fewer proposals/);
    fireEvent.change(box, { target: { value: '800' } });
    expect(screen.getByRole('alert').textContent).toBe('A number from 0 to 100');
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    fireEvent.change(box, { target: { value: '80' } });
    fireEvent.click(screen.getByRole('button', { name: 'Try it on the past' }));
    expect(await screen.findByText(/raised its voice 2 days\. With 50 it did 0 days/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.saveManagerSettings).toHaveBeenCalledWith({ thresholds: { passRate: 80 } }));
  });

  it('marks on the curve the days in which something changed', () => {
    const points = [1, 2, 3].map((i) => ({ t: i * 86_400_000, passRate: i * 10 }));
    const { container } = render(<Blocks blocks={[{ kind: 'curve', title: 'Day by day', series: [{ key: 'passRate', label: 'checks passed (%)' }], points, marks: [{ t: 86_400_001, what: 'model', agent: 'tests', model: 'm:7b' }], unit: '' }, { kind: 'table', title: 'By language', columns: ['language', 'rate'], rows: [['Go', '40%'], ['Rust', null]] }]} />);
    expect(container.querySelectorAll('[data-mark]')).toHaveLength(1);
    expect(screen.getByText(/tests now works with m:7b/)).toBeTruthy();
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(3);
  });

  it('changes who comes first, what one may do and who looks after an agent', async () => {
    show(<ManagerRules onClose={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Move Quality up' }));
    await waitFor(() => expect(api.saveManagerSettings).toHaveBeenCalledWith({ order: ['Quality', 'Risk'] }));
    await waitFor(() => expect(screen.getByLabelText('What Quality may do')).not.toBeDisabled());
    fireEvent.change(screen.getByLabelText('What Quality may do'), { target: { value: 'acts' } });
    await waitFor(() => expect(api.saveManagerSettings).toHaveBeenCalledWith({ freedom: { Quality: 'acts' } }));
    await waitFor(() => expect(screen.getByLabelText('What Quality may do')).not.toBeDisabled());
    fireEvent.change(screen.getByLabelText(/^Security/i), { target: { value: 'Quality' } });
    await waitFor(() => expect(api.saveManagerSettings).toHaveBeenCalledWith({ agents: { security: 'Quality' } }));
    expect(await clean(document.body)).toHaveNoViolations();
  });
});

describe('today', () => {
  it('says what happened, what is stuck and what comes next, in words', async () => {
    api.today = vi.fn().mockResolvedValue({
      ...API_SHAPES.today,
      happened: { ...API_SHAPES.today.happened, landed: 2, changes: [{ id: 3, title: 'Faster search', files: 2, at: now }], byManagers: [{ by: 'Operations', what: 'Up to 3 task(s) at the same time from now on.', at: now }] },
      stuck: { ...API_SHAPES.today.stuck, restartable: 1, items: [{ id: 'q:1', kind: 'question', level: 'soon', title: 'Which browsers?', to: 'context', at: now }], advice: [{ id: 1, manager: 'Risk', text: 'Review them.', action: null, since: now }] },
      next: { ...API_SHAPES.today.next, looping: true, queue: [{ id: 1, title: 'Export to PDF', area: 'reports' }] },
    });
    const { container } = show(<Today />);
    expect(await screen.findByText('2 changes landed, 1 run came to nothing, 1 new entry.')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Which browsers/ }).getAttribute('href')).toBe('#/context');
    expect(screen.getByText('Review them.')).toBeTruthy();
    expect(screen.getByText('Export to PDF', { exact: false })).toBeTruthy();
    expect(await clean(container)).toHaveNoViolations();
  });

  it('on a quiet day says so', async () => {
    api.today = vi.fn().mockResolvedValue({ ...API_SHAPES.today, happened: { ...API_SHAPES.today.happened, landed: 0, lost: 0, added: 0 } });
    show(<Today />);
    expect(await screen.findByText('Nothing in the last 24 hours.')).toBeTruthy();
    expect(screen.getByText('Nothing waits for you.')).toBeTruthy();
  });
});

describe('what the managers read', () => {
  it('a word of the project is explained starting from the ones used everywhere', async () => {
    api.glossary = vi.fn().mockResolvedValue({ words: [{ term: 'bake', definition: 'to watch a release', by: 'you' }], missing: [{ word: 'ledger', files: 9 }] });
    show(<Glossary />);
    fireEvent.click(await screen.findByRole('button', { name: 'ledger' }));
    expect(screen.getByLabelText('Word').value).toBe('ledger');
    fireEvent.change(screen.getByLabelText('What it means here'), { target: { value: 'who owes what' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.defineTerm).toHaveBeenCalledWith('ledger', 'who owes what'));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove “bake”' }));
    await waitFor(() => expect(api.forgetTerm).toHaveBeenCalledWith('bake'));
  });

  it('the calls between services say what the other side has, and what it answered', async () => {
    const call = { from: 'web', to: 'api', method: 'GET', path: '/orders', file: 'a.js', line: 3 };
    show(<Contracts contracts={{ calls: [{ ...call, state: 'declared', tried: { ok: false, status: 503 } }, { ...call, path: '/gone', state: 'missing' }], triedAt: now }} />);
    expect(screen.getByText('error 503')).toBeTruthy();
    expect(screen.getByText('nobody answers there')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Try them now' }));
    await waitFor(() => expect(api.tryServices).toHaveBeenCalled());
  });

  it('an objective with a figure shows the way done', async () => {
    api.goal = vi.fn().mockResolvedValue({ text: 'Safer', area: '', areas: [], measure: 'coverage', target: 80, progress: { measure: 'coverage', unit: '%', start: 40, target: 80, now: 50, pct: 25, reached: false }, measures: [{ key: 'coverage', unit: '%', less: false, now: 50 }] });
    show(<BacklogGoal areas={[]} />);
    expect((await screen.findByRole('progressbar')).getAttribute('aria-valuenow')).toBe('25');
    expect(screen.getByText(/from 40% to 80%, now 50%/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Change the objective' }));
    fireEvent.change(screen.getByLabelText(/To reach/), { target: { value: '90' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.setGoal).toHaveBeenCalledWith('Safer', '', { measure: 'coverage', target: '90' }));
  });

  it('a correction that did not help can be put back', async () => {
    api.reliability = vi.fn().mockResolvedValue({ ...API_SHAPES.reliability, outcomes: [{ id: 7, what: 'Fewer proposals', verdict: 'worse', before: 60, after: 30, appliedAt: now, undo: {} }, { id: 8, what: 'Older', verdict: 'undone', before: null, after: null, appliedAt: now, undo: {} }] });
    show(<Reliability />);
    expect((await screen.findByText('it made things worse')).parentElement.textContent).toMatch(/from 60% to 30%/);
    const undo = screen.getAllByRole('button', { name: 'Put it back as it was' });
    expect(undo).toHaveLength(1);
    fireEvent.click(undo[0]);
    await waitFor(() => expect(api.reliabilitySignal).toHaveBeenCalledWith(7, 'undo'));
  });
});
