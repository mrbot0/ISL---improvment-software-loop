import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { API_SHAPES } from '../test/shapes.js';

const { api } = vi.hoisted(() => ({ api: {} }));
vi.mock('../api.js', () => ({ api }));

import { invalidateResource } from '../hooks.js';
import { setLocale } from '../i18n.js';
import { forgetPrefs, takePrefs } from '../prefs.js';
import CostBudget from './CostBudget.jsx';
import ModelsPanel from './ModelsPanel.jsx';
import { ToastProvider } from './Toast.jsx';
import ApprovalPolicy from './rules/ApprovalPolicy.jsx';
import { CoverageGate, QualityGates } from './rules/Checks.jsx';
import DataEgress from './rules/DataEgress.jsx';
import ProtectedPaths from './rules/ProtectedPaths.jsx';
import { dueWords } from './runs/dueWords.js';
import AdminRules from './ship/AdminRules.jsx';
import { approvedBy } from './ship/modelNames.js';
import AutoPromote from './ship/AutoPromote.jsx';
import Inbox from '../views/Inbox.jsx';
import Review from '../views/Review.jsx';

/** What the company decides for every project, and what a project shows of it. */
const NO_COLOUR = { rules: { 'color-contrast': { enabled: false } } };
const inside = (el) => render(<ToastProvider>{el}</ToastProvider>);
const fill = (label, value, root = screen) => fireEvent.change(root.getByLabelText(label), { target: { value } });
const press = (name, root = screen) => fireEvent.click(root.getByRole('button', { name }));
const panel = async (title) => within((await screen.findByRole('heading', { name: title, level: 3 })).closest('section'));
const answers = (name, value) => { api[name] = vi.fn(async () => structuredClone(typeof value === 'function' ? value() : value)); };
const me = { id: 'u1', email: 'ann@example.com', role: 'user' };

beforeEach(() => {
  setLocale('en');
  invalidateResource('*');
  forgetPrefs();
  history.replaceState(null, '', '/');
  for (const k of Object.keys(api)) delete api[k];
  for (const [k, v] of Object.entries(API_SHAPES)) answers(k, v);
});

describe('the rules of the company', () => {
  const rules = API_SHAPES.companyRules.rules;

  it('are all in the language of the page, and readable by a screen reader', async () => {
    setLocale('it');
    const { container } = inside(<AdminRules />);
    for (const title of ['Cosa deve chiedere ogni progetto', 'Modelli approvati', 'Limiti di spesa']) await screen.findByRole('heading', { name: title });
    await waitFor(() => expect(container.querySelector('.skeleton')).toBeNull());
    expect(await axe(container, NO_COLOUR)).toHaveNoViolations();
    act(() => setLocale('en'));
  });

  it('leave to each project what is left empty, and send the rest', async () => {
    answers('saveCompanyRules', API_SHAPES.companyRules);
    inside(<AdminRules />);
    const p = await panel('What every project has to ask');
    await p.findByLabelText(/^Minimum score/);
    expect(p.getByRole('button', { name: 'Saved' })).toBeDisabled();
    fill(/^Minimum score/, '', p);
    fill('Highest risk applied without a person', 'low', p);
    fill(/^Files no agent may touch/, 'infra/**\n\n secrets/** ', p);
    fireEvent.click(p.getByLabelText(/^A person makes every release/));
    press('Save', p);
    await waitFor(() => expect(api.saveCompanyRules).toHaveBeenCalledWith({
      gates: { minScore: null, maxRisk: 'low', requireTests: true, blockOnHighCve: false }, coverage: { mode: 'off', minPct: null },
      protectedPaths: ['infra/**', 'secrets/**'], personReleases: true, rules: [],
    }));
  });

  it('on the changes that wait are written as in a project, without the mark they are kept with, and can be saved where they cannot be tried', async () => {
    const saved = { ...API_SHAPES.companyRules, rules: { ...rules, rules: [{ id: 'company/pay', when: { paths: ['pay/**'] }, then: 'review' }] } };
    answers('companyRules', saved);
    answers('saveCompanyRules', saved);
    api.simulatePolicy = vi.fn(async () => { throw Object.assign(new Error('forbidden'), { status: 403 }); });
    inside(<AdminRules />);
    const p = await panel('What every project has to ask');
    expect((await p.findByLabelText('Name of the rule')).value).toBe('pay');
    fill('Name of the rule', '', p);
    expect(p.getByRole('button', { name: 'Save' })).toBeDisabled();
    fill('Name of the rule', 'payments', p);
    await waitFor(() => expect(api.simulatePolicy).toHaveBeenCalled());
    await waitFor(() => expect(p.queryByText(/could not be tried|Trying the rules/)).toBeNull());
    press('Save', p);
    await waitFor(() => expect(api.saveCompanyRules.mock.calls[0][0].rules).toEqual([{ id: 'payments', when: { paths: ['pay/**'] }, then: 'review' }]));
  });

  it('are shown in a project next to its own', async () => {
    answers('qualityGates', { ...API_SHAPES.qualityGates, company: { minScore: 80, maxRisk: 'low', requireTests: true, blockOnHighCve: true } });
    answers('coverageGate', { ...API_SHAPES.coverageGate, company: { mode: 'enforce', minPct: 70 } });
    answers('protectedPaths', { paths: [], saved: true, company: ['**/payments/**'] });
    answers('policy', { ...API_SHAPES.policy, company: [{ id: 'company/pay', when: { paths: ['pay/**'] }, then: 'review' }] });
    answers('autoPromote', { ...API_SHAPES.autoPromote, companyWantsAPerson: true });
    inside(<><QualityGates /><CoverageGate /><ProtectedPaths /><ApprovalPolicy /><AutoPromote base="main" /></>);
    for (const said of ['a score of at least 80', 'a person for anything above a low risk', 'a test with every change', 'nothing released while a critical vulnerability is open', 'at least 70% of the new lines run by a test', '**/payments/**', 'pay']) expect(await screen.findByText(said)).toBeTruthy();
    expect(await screen.findByText(/The company wants a person to make every release/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Turn on' })).toBeNull();
  });
});

describe('the approved models', () => {
  it('are compared as the server does', () => {
    const ok = approvedBy(['Qwen3-Coder:*', 'nomic-embed-text:latest']);
    expect(['qwen3-coder:30b', 'remote:qwen3-coder:480b', 'NOMIC-embed-text', 'llama3:8b', 'xqwen3-coder:1b'].map(ok)).toEqual([true, true, true, false, false]);
  });

  it('do not leave out one that is in use without asking', async () => {
    answers('saveApprovedModels', { ...API_SHAPES.approvedModels, on: true, models: ['llama3:8b'] });
    inside(<AdminRules />);
    const p = await panel('Approved models');
    fireEvent.click(await p.findByLabelText(/^Use only the models in this list/));
    fill(/^Models, one per line/, '', p);
    expect(p.getByRole('button', { name: 'Save' })).toBeDisabled();
    press('+ llama3:8b', p);
    expect(p.getByRole('img', { name: 'not in the list' })).toBeTruthy();
    press('Save', p);
    expect((await screen.findByRole('dialog')).textContent).toMatch(/qwen3-coder:30b/);
    expect(api.saveApprovedModels).not.toHaveBeenCalled();
    press('Leave them out');
    await waitFor(() => expect(api.saveApprovedModels).toHaveBeenCalledWith({ on: true, models: ['llama3:8b'] }));
  });

  it('are the only ones that can be chosen', async () => {
    const m = API_SHAPES.models;
    answers('models', { ...m, detected: { ...m.detected, chatModels: ['good:1', 'other:1'], models: [{ id: 'good:1', chat: true, approved: true }, { id: 'other:1', chat: true, approved: false }] } });
    inside(<ModelsPanel />);
    const first = await screen.findByLabelText('Default model');
    expect(within(first).getByRole('option', { name: 'good:1' }).disabled).toBe(false);
    expect(within(first).getByRole('option', { name: 'other:1 (not approved)' }).disabled).toBe(true);
  });
});

describe('the spending limits', () => {
  it('are added, changed and removed together, and never two for the same one', async () => {
    answers('saveSpendingLimits', { ...API_SHAPES.spendingLimits, limits: [] });
    inside(<AdminRules />);
    const p = await panel('Spending limits');
    expect(await p.findByText('Used so far: 48K tokens')).toBeTruthy();
    press('Add a limit', p);
    const second = within(p.getAllByRole('listitem')[1]);
    expect(p.getByRole('button', { name: 'Save' })).toBeDisabled();
    fill('Which one', 'u1', second);
    fill('Tokens', '5000', second);
    expect(p.getByRole('alert').textContent).toMatch(/keep one/);
    fill('Limit for', 'group', second);
    fill('Which one', 'g1', second);
    fill('Money (EUR)', '2.5', second);
    expect(p.getByText(/No model has a price yet/)).toBeTruthy();
    press('Remove the limit for Ann', p);
    press('Save', p);
    await waitFor(() => expect(api.saveSpendingLimits).toHaveBeenCalledWith([{ of: 'group', who: 'g1', period: 'month', tokens: 5000, cost: 2.5 }]));
    expect(within(p.getByRole('table')).getByText('ISL by itself')).toBeTruthy();
  });

  it('leave out one for somebody who is no longer there', async () => {
    const old = { ...API_SHAPES.spendingLimits.limits[0], id: 'l2', who: 'gone', name: null };
    answers('spendingLimits', { ...API_SHAPES.spendingLimits, limits: [...API_SHAPES.spendingLimits.limits, old] });
    inside(<AdminRules />);
    const p = await panel('Spending limits');
    await p.findByText('Used so far: 48K tokens');
    expect(p.getAllByLabelText('Limit for').length).toBe(1);
  });

  it('are shown to whoever is under them', async () => {
    const reached = { id: 'x', of: 'project', who: 'p', period: 'day', tokens: null, cost: 3, name: 'Shop', used: { tokens: 1, cost: 3 }, reached: true };
    answers('costGovernance', { ...API_SHAPES.costGovernance, mayChangeRates: false, limits: { yours: API_SHAPES.costGovernance.limits.yours, project: [reached] } });
    render(<CostBudget />);
    expect(await screen.findByText('48K of 100K tokens')).toBeTruthy();
    expect(screen.getByText('€3.00 of €3.00')).toBeTruthy();
    expect(screen.getByText(/no new run starts here/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Set the prices' })).toBeNull();
  });
});

describe('people and customers', () => {
  it('are hidden with a choice, and with the words of the company', async () => {
    answers('setEgress', {});
    answers('egressPreview', { redacted: 'to MASKED_EMAIL_3F9A2C', redactions: 0, masked: 1 });
    render(<DataEgress toast={vi.fn()} />);
    fill(/^Hide these words too/, 'Rossi Impianti\nCUST-######', await screen.findByLabelText(/^Hide people and customers/).then(() => screen));
    press('Save');
    await waitFor(() => expect(api.setEgress).toHaveBeenCalledWith({ alsoHide: ['Rossi Impianti', 'CUST-######'] }));
    fill('Text to try', 'to ann@example.org');
    press('Try');
    expect((await screen.findByText(/1 personal value hidden/)).closest('[role=status]').textContent).toMatch(/MASKED_EMAIL/);
  });

  it('are counted, not named, for who may only read', async () => {
    const { policy, ...rest } = API_SHAPES.egress;
    answers('egress', { ...rest, mayChange: false, policy: { ...policy, hiddenNames: 3 } });
    render(<DataEgress />);
    expect(await screen.findByText('3 more words are hidden.')).toBeTruthy();
    expect(screen.queryByLabelText(/^Hide these words too/)).toBeNull();
    expect(screen.getByLabelText(/^Hide people and customers/)).toBeDisabled();
    expect(screen.getByText(/only who sets the company rules can change them/)).toBeTruthy();
    expect(screen.getByText(/this page does not say which/)).toBeTruthy();
  });
});

describe('who decides on a change', () => {
  const HOUR = 3_600_000;
  const base = API_SHAPES.reviewQueue.items[0];
  const people = [{ id: 'u1', name: 'Ann', away: false }, { id: 'u2', name: 'Bob', away: true }];
  const queue = (items, more = {}) => ({ ...API_SHAPES.reviewQueue, items, duty: { automatic: false, hours: 48, people, ...more }, stats: { pending: items.length } });
  const waiting = (id, more) => ({ ...base, id, title: `Change ${id}`, couldDecide: ['u1', 'u2'], ...more });

  it('is said, and the change can be taken, handed over and left to everybody', async () => {
    let items = [waiting(1)];
    answers('reviewQueue', () => queue(items));
    api.giveReview = vi.fn(async (id, { to }) => { items = [waiting(1, to ? { assignedTo: to, assignedName: people.find((p) => p.id === to).name, dueAt: Date.now() - 1 } : {})]; return items[0]; });
    const { container } = render(<Review user={me} toast={vi.fn()} />);
    await screen.findByText('Given to nobody: whoever can decide may take it.');
    press('Take it');
    await waitFor(() => expect(api.giveReview).toHaveBeenCalledWith(1, { to: 'u1' }));
    expect(await screen.findByText('It was given to you.')).toBeTruthy();
    expect(screen.getAllByText('To decide: late').length).toBe(2);
    press('Hand it over');
    expect(within(screen.getByLabelText('Who decides')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Choose', 'Bob (away now)']);
    fill('Who decides', 'u2');
    fill('Time to decide', '24');
    expect(await axe(container, NO_COLOUR)).toHaveNoViolations();
    press('Give it');
    await waitFor(() => expect(api.giveReview).toHaveBeenLastCalledWith(1, { to: 'u2', hours: 24 }));
    expect(await screen.findByText('It was given to Bob.')).toBeTruthy();
    press('Leave it to everybody');
    await waitFor(() => expect(api.giveReview).toHaveBeenLastCalledWith(1, { to: null }));
  });

  it('can be the only ones on the page, until none is left', async () => {
    let items = [waiting(1, { risk: 'high' }), waiting(2, { assignedTo: 'u1', assignedName: 'Ann', dueAt: Date.now() + 5 * HOUR })];
    answers('reviewQueue', () => queue(items));
    render(<Review user={me} toast={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: /^Given to you/ }));
    const list = screen.getByRole('list', { name: 'Changes to review' });
    expect(within(list).getAllByRole('listitem').length).toBe(1);
    items = [waiting(1)];
    await act(async () => { invalidateResource('review:*'); });
    expect(within(screen.getByRole('list', { name: 'Changes to review' })).getByText('Change 1')).toBeTruthy();
  });

  it('offers nothing to who may only look', async () => {
    const { couldDecide: _, ...seen } = waiting(1, { assignedTo: 'u2', assignedName: 'Bob', dueAt: Date.now() + HOUR });
    answers('reviewQueue', () => queue([seen], { people: [] }));
    render(<Review user={{ id: 'u9', email: 'x@example.com' }} toast={vi.fn()} />);
    expect(await screen.findByText('It was given to Bob.')).toBeTruthy();
    for (const name of ['Hand it over', 'Leave it to everybody', 'Take it']) expect(screen.queryByRole('button', { name })).toBeNull();
  });

  it('is set for the project, and each one says when they are away', async () => {
    answers('reviewQueue', () => queue([waiting(1)]));
    answers('setReviewDuty', { automatic: true, hours: 48 });
    answers('savePreferences', {});
    const { container } = render(<Review user={me} toast={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Who decides' }));
    fireEvent.click(await screen.findByLabelText(/^Give every new change to somebody/));
    press('Save');
    await waitFor(() => expect(api.setReviewDuty).toHaveBeenCalledWith({ automatic: true, hours: 48 }));

    const away = await panel('When you are away');
    fill('First day away', '2027-01-04', away);
    expect(away.getByRole('alert').textContent).toMatch(/both/);
    fill('Last day away', '2027-01-02', away);
    expect(away.getByRole('alert').textContent).toMatch(/before the first/);
    fill('Last day away', '2027-01-08', away);
    fill('Your substitute', 'u2', away);
    expect(await axe(container, NO_COLOUR)).toHaveNoViolations();
    press('Save', away);
    await waitFor(() => expect(api.savePreferences).toHaveBeenCalledWith({ away: { from: '2027-01-04', until: '2027-01-08', substitute: 'u2' } }));
    press(await away.findByRole('button', { name: 'I am back' }).then(() => 'I am back'), away);
    await waitFor(() => expect(api.savePreferences).toHaveBeenLastCalledWith({ away: { from: null, until: null, substitute: 'u2' } }));
  });

  it('keeps a substitute who has no right in this project, and says so', async () => {
    takePrefs({ away: { from: null, until: null, substitute: 'u7' } });
    answers('reviewQueue', () => queue([waiting(1)]));
    render(<Review user={me} toast={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Who decides' }));
    expect((await screen.findByLabelText('Your substitute')).selectedOptions[0].textContent).toBe('Somebody who cannot decide in this project');
  });

  it('is said in the list of what needs a person', async () => {
    const item = { id: 'review:1', kind: 'review', level: 'urgent', title: 'Change 1', detail: '', at: Date.now(), to: 'review', dueAt: Date.now() - 1 };
    answers('inbox', { items: [{ ...item, forUser: 'u1', forName: 'Ann' }, { ...item, id: 'review:2', forUser: 'u2', forName: 'Bob' }], unavailable: [] });
    render(<Inbox user={me} />);
    expect(await screen.findByText('for you, late')).toBeTruthy();
    expect(screen.getByText('for Bob, late')).toBeTruthy();
  });

  it('writes the time left as people say it', () => {
    const noon = new Date(2027, 0, 5, 12).getTime();
    expect([dueWords(null, noon), dueWords(noon - 1, noon), dueWords(noon + HOUR, noon)]).toEqual(['', 'late', 'by 1:00 PM today']);
    expect(dueWords(noon + 24 * HOUR, noon)).toMatch(/^by Wed.* 12:00 PM$/);
  });
});
