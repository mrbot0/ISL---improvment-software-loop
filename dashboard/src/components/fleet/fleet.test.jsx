import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import { axe } from 'vitest-axe';
import { VIEW_PROPS } from '../../test/fixtures.js';
import { API_SHAPES } from '../../test/shapes.js';
import { invalidateResource } from '../../hooks.js';
import { setLocale } from '../../i18n.js';
import italian from '../../i18n.it.js';
import { ALL_PAGES } from '../../pages.js';

const ROUTING = { config: { enabled: true, minParamsB: 4, minSavingRatio: 0.6, maxFiles: 1, maxSteps: 2, maxTargetBytes: 24576, agents: ['docs', 'quality'], readable: true, from: 'default', reason: null } };
const api = vi.hoisted(() => ({}));
const CALLS = ['chooseModels', 'setModelRouting', 'setModelConfig', 'updateFeature', 'deleteFeature', 'addFeature', 'deleteMemory', 'savePreferences'];
vi.mock('../../api.js', () => ({ api }));

import Backlog from '../../views/Backlog.jsx';
import Fleet from '../../views/Fleet.jsx';
import { takePrefs } from '../../prefs.js';
import { AGENT_META, AREAS } from '../ui.jsx';
import { areaOf } from './trades.js';
import Managers from '../../views/Managers.jsx';
import Memory from '../../views/Memory.jsx';
import Models from '../../views/Models.jsx';
import Scope from '../../views/Scope.jsx';
import { KIND } from '../../views/Managers.jsx';
import { ToastProvider } from '../Toast.jsx';
import ModelLibrary from './ModelLibrary.jsx';
import RoutingCard from './RoutingCard.jsx';
import ScopeEditor from './ScopeEditor.jsx';
import { ABOUT, FIGURES, lastDecision } from './ManagerCard.jsx';

const toast = vi.fn();
const answers = (extra) => Object.entries({ ...API_SHAPES, modelRouting: ROUTING, goal: { text: '', area: '' }, backlogClaims: { features: 0, functions: 0, total: 0, running: 0, selectable: { features: 1, functions: 2 } }, agentsList: VIEW_PROPS.agents, ...extra })
  .forEach(([name, value]) => { api[name] = vi.fn().mockResolvedValue(value); });
const said = (type) => toast.mock.calls.filter(([, o]) => o.type === type).map(([text]) => text);

beforeEach(() => {
  vi.clearAllMocks();
  setLocale('en');
  for (const name of CALLS) api[name] = vi.fn().mockResolvedValue({ ok: true });
  answers();
  act(() => invalidateResource('*'));
});

describe('the agents', () => {
  const agent = { ...VIEW_PROPS.agents[0], objective: 'Keep it simple', maxProposals: 2 };
  const actions = { runAgent: vi.fn(), updateAgent: vi.fn() };
  const fleet = (props = {}) => render(<Fleet {...VIEW_PROPS} agents={[agent]} actions={actions} toast={toast} {...props} />);
  const open = async () => {
    const name = screen.getByRole('button', { name: 'Implementer' });
    name.focus();
    fireEvent.click(name);
    return screen.findByRole('dialog', { name: 'Implementer' });
  };

  it('are rows when they are many, to compare them and to turn many on or off together', async () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ ...agent, id: `a${i}`, name: `Agent ${i}`, enabled: i > 1, custom: { theme: i ? 'backend' : 'security' } }));
    const updateAgent = vi.fn().mockResolvedValue({});
    const { container } = fleet({ agents: many, actions: { ...actions, updateAgent } });
    const table = await screen.findByRole('table', { name: 'Agents' });
    expect(within(table).getAllByRole('row')[1].textContent).toMatch(/Agent 0.*Security/);
    expect(within(table).getAllByRole('row')[3].textContent).toMatch(/Agent 2.*Backend & API/);
    fireEvent.click(within(table).getByRole('checkbox', { name: 'Select: Agent 0' }));
    fireEvent.click(within(table).getByRole('checkbox', { name: 'Select: Agent 1' }));
    fireEvent.click(screen.getByRole('button', { name: /^Turn on/ }));
    await waitFor(() => expect(updateAgent.mock.calls).toEqual([['a0', { enabled: true }], ['a1', { enabled: true }]]));
    expect(await axe(container)).toHaveNoViolations();
    fireEvent.click(screen.getByRole('button', { name: 'Cards' }));
    expect(screen.queryByRole('table', { name: 'Agents' })).toBeNull();
    expect(api.savePreferences).toHaveBeenCalledWith({ fleetAs: 'cards' });
    act(() => takePrefs({ fleetAs: null })); // the tests after this one start from no choice
  });

  it('have one colour for each field of work, the same everywhere', () => {
    for (const { area, tint } of Object.values(AGENT_META)) expect(tint).toBe(AREAS[area].tint);
    expect(areaOf({ id: 'mine', custom: { theme: 'tests' } }).tint).toBe(AREAS.tests.tint);
    expect(areaOf({ id: 'somebody-new' }).id).toBe('backend');
  });

  it('opens one in a panel with its manager, its model and how its changes went, and gives the focus back', async () => {
    fleet();
    const panel = await open();
    await within(panel).findByText('Looked after by Quality');
    expect(within(panel).getByRole('radio', { name: /^Any model/ }).checked).toBe(true);
    expect(within(panel).getByText('6 of 8 landed')).toBeTruthy();
    expect(within(panel).getByText('mylib')).toBeTruthy();
    expect(await axe(panel, { rules: { 'color-contrast': { enabled: false } } })).toHaveNoViolations();
    fireEvent.keyDown(document.activeElement, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('button', { name: 'Implementer' })).toHaveFocus();
  });

  it('fixes a model from the panel and gives the choice back', async () => {
    fleet();
    const panel = await open();
    fireEvent.click(await within(panel).findByRole('radio', { name: /^Always the same model/ }));
    const save = within(panel).getAllByRole('button', { name: 'Save' }).find((b) => b.closest('form').textContent.includes('Any model'));
    expect(save).toBeDisabled(); // which one?
    fireEvent.click(within(panel).getByRole('radio', { name: /^qwen3\.6/ }));
    fireEvent.click(save);
    await waitFor(() => expect(api.chooseModels).toHaveBeenCalledWith({ agents: ['implementer'], way: 'fixed', models: ['qwen3.6'] }));
  });

  it('says who is working from the job in the queue, not from the number of the run', () => {
    fleet({ orchestrator: { current: 41, fleet: { current: { agentId: 'implementer' }, queued: [] } } });
    expect(screen.getByText('working now')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Run Implementer now' })).toBeDisabled();
  });

  it('reports a refusal instead of announcing a start', async () => {
    actions.runAgent.mockRejectedValueOnce(new Error('the queue is full'));
    fleet({ orchestrator: { current: null, fleet: { current: null, queued: [] } } });
    fireEvent.click(screen.getByRole('button', { name: 'Run Implementer now' }));
    await waitFor(() => expect(said('error')).toEqual(['the queue is full']));
    expect(said('success')).toEqual([]);
  });

  it('keeps what is being typed when the agents are read again', async () => {
    const onSave = vi.fn().mockResolvedValue(true);
    const { rerender } = render(<ScopeEditor agent={agent} onSave={onSave} />);
    fireEvent.change(screen.getByLabelText('Objective'), { target: { value: 'New aim' } });
    rerender(<ScopeEditor agent={{ ...agent, scope: { ...agent.scope } }} onSave={onSave} />);
    expect(screen.getByLabelText('Objective').value).toBe('New aim');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save' })); });
    expect(onSave).toHaveBeenCalledWith({ objective: 'New aim', maxProposals: 2, maxTokens: null, scope: { include: ['src/**'], exclude: [] } });
  });
});

describe('which models an agent may use', () => {
  const page = () => render(<Models toast={toast} agents={VIEW_PROPS.agents} />);
  const names = () => screen.getAllByRole('rowheader').map((h) => h.querySelector('.font-medium').textContent);

  it('says for each what it may use, what it uses now and why', async () => {
    const { container } = page();
    const row = async (name) => (await screen.findByRole('rowheader', { name: new RegExp(name) })).closest('tr');
    expect((await row('Implementer')).textContent).toMatch(/Any model.*qwen3\.6.*4 of 5 landed.*from Settings/);
    expect((await row('docs')).textContent).toMatch(/small:7b.*among the ones you chose/);
    expect((await row('security')).textContent).toMatch(/gone:7b is not installed any more/);
    expect(await axe(container, { rules: { 'color-contrast': { enabled: false } } })).toHaveNoViolations();
  });

  it('chooses for many together, and only among models an agent can work with', async () => {
    page();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select: docs' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select: security' }));
    expect(screen.getByText('2 selected')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Choose their models' }));
    const box = screen.getByRole('dialog', { name: 'Models of 2 agents' });
    // They do not have the same choice now, so none is shown as theirs.
    expect(within(box).getAllByRole('radio').some((r) => r.checked)).toBe(false);
    fireEvent.click(within(box).getByRole('radio', { name: /^Only some models/ }));
    expect(within(box).getByRole('checkbox', { name: /^mute:8b/ })).toBeDisabled();
    fireEvent.click(within(box).getByRole('checkbox', { name: /^qwen3\.6/ }));
    expect(within(box).queryByText(/leaves this machine/)).toBeNull();
    fireEvent.click(within(box).getByRole('checkbox', { name: /^big:480b-cloud/ }));
    expect(within(box).getByText(/leaves this machine/)).toBeTruthy();
    expect(await axe(box, { rules: { 'color-contrast': { enabled: false } } })).toHaveNoViolations();
    fireEvent.click(within(box).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.chooseModels).toHaveBeenCalledWith({ agents: ['security', 'docs'], way: 'among', models: ['qwen3.6', 'big:480b-cloud'] }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(screen.queryByText('2 selected')).toBeNull());
  });

  it('keeps the choice open when the server refuses it', async () => {
    api.chooseModels = vi.fn().mockRejectedValue(new Error('qwen3.6 is not installed'));
    page();
    fireEvent.click(await screen.findByRole('button', { name: 'Choose the models of docs' }));
    const box = screen.getByRole('dialog', { name: 'Models of docs' });
    expect(within(box).getByRole('checkbox', { name: /^small:7b/ }).checked).toBe(true);
    fireEvent.click(within(box).getByRole('radio', { name: /^Any model/ }));
    fireEvent.click(within(box).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(said('error')).toEqual(['qwen3.6 is not installed']));
    expect(screen.getByRole('dialog', { name: 'Models of docs' })).toBeTruthy();
  });

  it('finds the agents that have a choice of yours', async () => {
    history.replaceState(null, '', '#/models?agents=way%3Aamong');
    page();
    await screen.findByRole('rowheader', { name: /^docs/ });
    expect(screen.getByRole('combobox', { name: 'Filter by May use' })).toHaveValue('among');
    expect(names()).toEqual(['docs']);
    fireEvent.change(screen.getAllByRole('searchbox')[0], { target: { value: 'nobody' } });
    expect(screen.getByText('No agent like this')).toBeTruthy();
    history.replaceState(null, '', '#/models');
  });
});

describe('the models', () => {
  it('turns the smaller models on and off without touching the limits', async () => {
    render(<RoutingCard toast={toast} agents={[{ id: 'docs', name: 'Docs' }]} models={[]} />);
    fireEvent.click(await screen.findByRole('switch', { name: 'Small tasks on smaller models' }));
    await waitFor(() => expect(api.setModelRouting).toHaveBeenCalledWith({ enabled: false }));
  });

  it('shows the limits in units people read and sends them in those of the server', async () => {
    render(<RoutingCard toast={toast} agents={[{ id: 'docs', name: 'Docs' }]} models={[]} />);
    const size = await screen.findByLabelText('Size of those files, at most (KB)');
    expect(size.value).toBe('24');
    expect(screen.getByLabelText('Size of the smaller model, at most (% of the usual one)').value).toBe('60');
    fireEvent.change(size, { target: { value: '32' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'quality' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.setModelRouting).toHaveBeenCalled());
    const sent = api.setModelRouting.mock.calls[0][0];
    expect(sent).toMatchObject({ maxTargetBytes: 32768, minSavingRatio: 0.6, maxFiles: 1, agents: ['docs'] });
    expect(sent).not.toHaveProperty('enabled');
  });

  const use = async () => {
    render(<ModelLibrary toast={toast} events={[]} />);
    const button = await screen.findByRole('button', { name: 'Use qwen3.6' });
    await waitFor(() => expect(button).not.toBeDisabled());
    fireEvent.click(button);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Test and use it' }));
  };

  it('asks the server once, which tests the model and gives it the work', async () => {
    api.adoptModel = vi.fn().mockResolvedValue({ adopted: true, config: { roles: { plan: 'qwen3.6', implement: 'qwen3.6', review: 'qwen3.6' } } });
    await use();
    await waitFor(() => expect(said('success')).toHaveLength(1));
    expect(api.adoptModel).toHaveBeenCalledTimes(1);
    expect(api.adoptModel.mock.calls[0][1].roles.length).toBeGreaterThan(0);
    expect(api.setModelConfig).not.toHaveBeenCalled();
  });

  it('changes nothing and says why when the model does not answer', async () => {
    api.adoptModel = vi.fn().mockResolvedValue({ adopted: false, error: 'no answer' });
    await use();
    await waitFor(() => expect(said('error')).toEqual(['no answer']));
    expect(api.setModelConfig).not.toHaveBeenCalled();
    expect(said('success')).toEqual([]);
  });
});

describe('the managers', () => {
  const brief = { name: 'Risk', role: 'r', icon: 'shield', accent: 'bad', status: 'alert', headline: '2 critical proposals are open.', stats: { critical: 2, loopRunning: true }, recommendations: ['Review them first'], models: [{ agent: 'security', model: 'qwen3.6', kind: 'kept', reason: 'r', advice: 'Install a larger model' }] };

  it('says what each one decided, for whom, and what it needs from a person', async () => {
    api.modelAssignments = vi.fn().mockResolvedValue({ ...API_SHAPES.modelAssignments, history: [{ id: 1, ts: 2000, agent: 'security', decided_by: 'Risk', model: 'big:70b', reason: 'the last changes failed' }] });
    render(<Managers managers={{ briefs: [brief], messages: [{ id: 1, from: 'Risk', to: 'broadcast', kind: 'alert', severity: 'critical', title: 'Older', ts: 1000 }] }} />);
    expect(await screen.findByText(/security now works with big:70b/)).toBeTruthy();
    expect(screen.getByText('Review them first')).toBeTruthy();
    expect(screen.getByText('Install a larger model')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open the page: Risk' }).getAttribute('href')).toBe('#/proposals');
  });

  it('shows its own answer to: what do you need, what did you decide, whom are you waiting for', async () => {
    const full = {
      ...brief, enabled: true, recommendations: ['Not shown twice'], models: [],
      needs: [{ who: 'you', what: 'Approve the two of them' }, { who: 'Insights', what: 'Something for a colleague' }],
      decided: [{ what: 'The loop keeps running.', at: null }, { what: 'Older', at: 5 }],
      asks: [{ to: 'Insights', question: 'Who is failing?', status: 'waiting', at: Date.now() }, { to: 'Context', question: 'Is it ready?', status: 'unanswered', answer: 'it is off', at: 1 }, { to: 'Quality', question: 'Already told', status: 'answered', answer: 'yes', at: 1 }],
    };
    const { container } = render(<Managers managers={{ briefs: [full], messages: [] }} />);
    expect(await screen.findByText('Approve the two of them')).toBeTruthy();
    expect(screen.queryByText(/Something for a colleague|Not shown twice|Already told|Older/)).toBeNull();
    expect(screen.getByText('The loop keeps running.').textContent).toMatch(/still in force/);
    expect(screen.getByText(/Who is failing/).textContent).toMatch(/Waiting for the answer/);
    expect(screen.getByText(/Is it ready/).textContent).toMatch(/Not answered: it is off/);
    expect(await axe(container, { rules: { 'color-contrast': { enabled: false } } })).toHaveNoViolations();
  });

  it('turns a manager off, and then asks nothing in its name', async () => {
    api.setManagerEnabled = vi.fn().mockResolvedValue({ name: 'Risk', enabled: false });
    render(<Managers managers={{ briefs: [brief], messages: [] }} />);
    const button = await screen.findByRole('switch', { name: 'Risk is on' });
    expect(button).toBeChecked();
    fireEvent.click(button);
    // What nobody else will do is said before, not found out after.
    const asked = await screen.findByRole('dialog', { name: 'Without Risk' });
    expect(asked.textContent).toMatch(/Nobody notices/);
    expect(api.setManagerEnabled).not.toHaveBeenCalled();
    fireEvent.click(within(asked).getByRole('button', { name: 'Switch it off' }));
    await waitFor(() => expect(button).not.toBeChecked());
    expect(api.setManagerEnabled).toHaveBeenCalledWith('Risk', false);
    expect(screen.queryByText('Review them first')).toBeNull();
    expect(screen.queryByText('1 needs attention')).toBeNull();
  });

  it('says why a manager could not be turned off, and leaves the switch where it was', async () => {
    api.setManagerEnabled = vi.fn().mockRejectedValue(new Error('administrators only'));
    render(<ToastProvider><Managers managers={{ briefs: [brief], messages: [] }} /></ToastProvider>);
    fireEvent.click(await screen.findByRole('switch', { name: 'Risk is on' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Switch it off' }));
    expect(await screen.findByText('administrators only')).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Risk is on' })).toBeChecked();
  });

  it('shows the switch, but not to be used, to whoever is not an administrator', async () => {
    render(<Managers isAdmin={false} managers={{ briefs: [{ ...brief, enabled: false }], messages: [] }} />);
    const button = await screen.findByRole('switch', { name: 'Risk is on' });
    expect(button).toBeDisabled();
    expect(button).not.toBeChecked();
  });

  it('does not take a question for something said, and has a word for every kind of message', () => {
    const messages = [{ from: 'Risk', kind: 'report', title: 'Said', ts: 1 }, ...['request', 'withdrawn', 'unanswered', 'error'].map((kind, i) => ({ from: 'Risk', kind, title: 'Asked', ts: 5 + i }))];
    expect(lastDecision(brief, messages, [])).toMatchObject({ title: 'Said', decided: false });
    const managers = path.resolve(__dirname, '../../../../src/managers');
    const source = fs.readdirSync(managers).map((f) => fs.readFileSync(path.join(managers, f), 'utf8')).join('\n');
    const kinds = [...source.matchAll(/(?:send\([^,()]+, |shareFinding\()'(\w+)'/g)].map((m) => m[1]);
    expect(new Set(kinds).size).toBeGreaterThan(7);
    expect(kinds.filter((k) => !KIND[k] || !italian[KIND[k]])).toEqual([]);
  });

  it('puts what the manager itself calls its last decision before the messages, but says a change of model piece by piece', () => {
    const history = [{ decided_by: 'Risk', ts: 2000, agent: 'docs', model: 'm' }];
    expect(lastDecision({ ...brief, decided: [{ what: 'The gate blocked a change', at: 3000 }] }, [], history)).toMatchObject({ title: 'The gate blocked a change', at: 3000 });
    expect(lastDecision({ ...brief, decided: [{ what: 'docs now works with m: better', at: 2001 }] }, [], history)).toMatchObject({ byModel: true, model: 'm' });
  });

  it('takes the latest of what it said and what it changed', () => {
    const said = [{ from: 'Risk', kind: 'decision', title: 'Newer', ts: 3000, payload: { agent: 'security' } }];
    expect(lastDecision(brief, said, [{ decided_by: 'Risk', ts: 2000, agent: 'docs', model: 'm' }])).toMatchObject({ title: 'Newer', agents: ['security'] });
    expect(lastDecision(brief, [{ from: 'Risk', kind: 'report', title: 'Older', ts: 1 }, { from: 'Risk', kind: 'alert', title: 'Later', ts: 2 }], [])).toMatchObject({ title: 'Later', decided: false });
    expect(lastDecision(brief, [], [])).toBeNull();
  });

  it('sends to pages that exist and has Italian for every word it can show', () => {
    const tabs = ALL_PAGES.flatMap((p) => p.tabs.map((t) => t.id));
    expect(Object.values(ABOUT).map((a) => a.page).filter((p) => !tabs.includes(p))).toEqual([]);
    expect([...Object.values(FIGURES), ...Object.values(ABOUT).map((a) => a.text)].filter((w) => !italian[w])).toEqual([]);
  });
});

describe('the backlog', () => {
  const entry = { id: 7, title: 'Add coupons', area: 'shop', priority: 95, status: 'pending', failures: 0, source: 'survey', description: '' };
  const backlog = { functions: { counts: { pending: 0 }, top: [] }, features: { counts: { pending: 1, in_progress: 0, deferred: 0, done: 0 }, pending: [entry], all: [entry] } };
  const show = async (extra = {}) => {
    answers({ backlog, ...extra });
    render(<Backlog toast={toast} />);
    await screen.findByText('Add coupons');
  };

  it('raises the priority up to the top and puts an entry aside, in one click each', async () => {
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'Raise the priority' }));
    await waitFor(() => expect(api.updateFeature).toHaveBeenCalledWith(7, { priority: 100 }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Put aside: Add coupons' })).not.toBeDisabled());
    fireEvent.click(screen.getByRole('button', { name: 'Put aside: Add coupons' }));
    await waitFor(() => expect(api.updateFeature).toHaveBeenCalledWith(7, { status: 'deferred' }));
  });

  it('deletes at once, and offers the way back the server gave', async () => {
    api.deleteFeature = vi.fn(async () => ({ deleted: 1, undo: 'token-1' }));
    api.undo = vi.fn(async () => ({ ok: true }));
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'Delete: Add coupons' }));
    await waitFor(() => expect(said('success')).toEqual(['Deleted: "Add coupons"']));
    expect(api.deleteFeature).toHaveBeenCalledWith(7);
    await toast.mock.calls.at(-1)[1].undo();
    expect(api.undo).toHaveBeenCalledWith('token-1');
  });

  it('changes the entries chosen together, and only what was filled in', async () => {
    api.updateFeatures = vi.fn(async (ids) => ({ changed: ids.length, undo: 't' }));
    await show();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Choose Add coupons' }));
    expect(screen.getByRole('button', { name: 'Change them' }).disabled).toBe(true);
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Priority' }), { target: { value: '90' } });
    fireEvent.click(screen.getByRole('button', { name: 'Change them' }));
    await waitFor(() => expect(api.updateFeatures).toHaveBeenCalledWith([7], { priority: 90 }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Change them' })).toBeNull());
  });

  it('in columns, an entry can be moved without dragging, but not into the hands of an agent', async () => {
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'In columns' }));
    expect(location.hash).toContain('columns=1');
    const to = screen.getByRole('combobox', { name: 'Move "Add coupons" to' });
    expect([...to.options].map((o) => o.value)).toEqual(['pending', 'deferred', 'done']);
    fireEvent.change(to, { target: { value: 'done' } });
    await waitFor(() => expect(api.updateFeature).toHaveBeenCalledWith(7, { status: 'done' }));
  });

  it('refuses a title that is already there and keeps what was written', async () => {
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'Add an entry' }));
    const title = screen.getByLabelText('What should be done?');
    fireEvent.change(title, { target: { value: 'Add coupons' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(said('error')).toEqual(['There is already an entry with this title']));
    expect(api.addFeature).not.toHaveBeenCalled();
    fireEvent.change(title, { target: { value: 'Something else' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(api.addFeature).toHaveBeenCalledWith({ title: 'Something else', description: '', area: null, priority: 60 }));
    await waitFor(() => expect(screen.queryByLabelText('What should be done?')).toBeNull());
  });

  const stuck = { features: 3, functions: 1, total: 4, selectable: { features: 1, functions: 0 } };
  it('offers to free the entries of an interrupted run', async () => {
    await show({ backlogClaims: { ...stuck, running: 0 }, reclaimBacklog: { released: 4 } });
    fireEvent.click(await screen.findByRole('button', { name: 'Make them available again' }));
    await waitFor(() => expect(said('success')).toEqual(['4 entries can be picked again']));
  });

  it('does not call them stuck while a run is really working on them', async () => {
    await show({ backlogClaims: { ...stuck, running: 1 } });
    await waitFor(() => expect(api.backlogClaims).toHaveBeenCalled());
    expect(screen.queryByText(/stuck/)).toBeNull();
  });
});

describe('the scope', () => {
  const scope = { focus: { ux: 20, backend: 30 }, exclude: [], caps: { ux: 25 }, enforce: true, directives: '', research: '' };
  beforeEach(() => answers({ scope: { ...API_SHAPES.scope, scope } }));

  it('shows the values the server went back to after a reset', async () => {
    const after = { ...scope, directives: '' };
    answers({ scope: { ...API_SHAPES.scope, scope: { ...scope, directives: 'Old direction' } } });
    api.resetScope = vi.fn().mockImplementation(async () => { api.scope = vi.fn().mockResolvedValue({ ...API_SHAPES.scope, scope: after }); return { scope: after }; });
    render(<Scope toast={toast} />);
    expect((await screen.findByRole('textbox', { name: /^Directions for the agents/ })).value).toBe('Old direction');
    fireEvent.click(await screen.findByRole('button', { name: 'Balanced mix' }));
    await waitFor(() => expect(said('success')).toHaveLength(1));
    expect(screen.getByRole('textbox', { name: /^Directions for the agents/ }).value).toBe('');
    expect(screen.queryByText('You have changes to save')).toBeNull();
  });

  it('really takes a limit away', async () => {
    api.setScope = vi.fn().mockResolvedValue({ scope: { ...scope, caps: {} } });
    render(<Scope toast={toast} />);
    fireEvent.change(await screen.findByLabelText('Limit in percent: UX'), { target: { value: '' } });
    expect(screen.getByText('You have changes to save')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.setScope).toHaveBeenCalled());
    expect(api.setScope.mock.calls[0][0].caps).toEqual({ ux: null });
    expect(screen.getByLabelText('Limit in percent: UX').value).toBe('');
  });

  it('has Italian for every theme of the server', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../../../../src/core/scope.js'), 'utf8').split('export const THEMES = {')[1].split('\n};')[0];
    const words = [...source.matchAll(/(?:label|hint): '([^']+)'/g)].map((m) => m[1]);
    expect(words.length).toBeGreaterThan(10);
    expect(words.filter((w) => !italian[w])).toEqual([]);
  });
});

describe('the memory', () => {
  it('says whether a lesson is working, and forgets one with a way back', async () => {
    const lesson = { ...API_SHAPES.memory.list[0], title: 'Keep edits small', source: 'lesson:behaviour' };
    answers({ memory: { ...API_SHAPES.memory, list: [lesson], impact: [{ code: 'behaviour', verdict: 'working', before: { rate: 0.4 }, after: { rate: 0.1 } }] } });
    render(<Memory toast={toast} />);
    expect(await screen.findByText('It is working: the mistake went from 40% to 10% of the runs.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Forget: Keep edits small' }));
    await waitFor(() => expect(said('success')).toEqual(['Forgotten: "Keep edits small"']));
    expect(api.deleteMemory).toHaveBeenCalledWith(1);
  });

  it('corrects a lesson where it is', async () => {
    api.editMemory = vi.fn(async () => ({ ok: true }));
    answers({ memory: { ...API_SHAPES.memory, list: [{ ...API_SHAPES.memory.list[0], id: 4, title: 'Keep edits small', content: 'old', source: 'lesson:x' }] } });
    render(<Memory toast={toast} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Correct: Keep edits small' }));
    fireEvent.change(screen.getByLabelText('Details (optional)'), { target: { value: 'One function at a time.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.editMemory).toHaveBeenCalledWith(4, expect.objectContaining({ title: 'Keep edits small', content: 'One function at a time.' })));
  });
});
