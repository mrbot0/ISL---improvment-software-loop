import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { invalidateResource } from '../../hooks.js';
import { setLocale } from '../../i18n.js';
import { VIEW_PROPS } from '../../test/fixtures.js';
import { API_SHAPES } from '../../test/shapes.js';

const api = vi.hoisted(() => ({}));
vi.mock('../../api.js', () => ({ api }));
import Fleet from '../../views/Fleet.jsx';
import Specialists, { PlanSpecialists } from '../runs/Specialists.jsx';
import { stage as told } from '../runs/flowEvents.js';
import { pickAgents, pluginsOf } from './trades.js';

const FROM = { name: 'night-team', title: 'Night Team', version: '1.2.0', root: 'C:\\night' };
const isl = VIEW_PROPS.agents[0];
const guest = (id, name, role, more) => ({ ...isl, id, name, description: `About ${name}`, custom: { theme: 'backend', owner: 'Services', role, called: null, plugin: FROM, ...more } });
const TEAM = [isl, guest('cash', 'Cash engineer', 'writes'), guest('query', 'Query reviewer', 'reviews', { called: { times: 4, points: 2, at: Date.now() - 60000 } }), guest('lead', 'Night lead', 'advises')];
const found = (more = {}) => ({
  plugin: FROM, plugins: [{ root: 'C:\\night', title: 'Night Team', agents: 3 }], leftBehind: ['protocol'], gone: [],
  agents: TEAM.slice(1).map((a) => ({ file: `${a.id}.md`, id: a.id, called: a.name, description: a.description, role: a.custom.role, theme: 'backend', state: 'new', leftOut: a.id === 'cash' ? [{ guide: 'money', part: 'Long' }] : [], guides: [] })), ...more,
});
const toast = vi.fn();
const actions = { runAgent: vi.fn(), updateAgent: vi.fn(), refetch: vi.fn() };
const fleet = (agents = TEAM) => render(<Fleet {...VIEW_PROPS} agents={agents} actions={actions} toast={toast} />);
const cards = () => screen.getAllByRole('article').map((c) => within(c).getByRole('heading').textContent);

beforeEach(() => {
  vi.clearAllMocks();
  setLocale('en');
  for (const [name, value] of Object.entries(API_SHAPES)) api[name] = vi.fn().mockResolvedValue(value);
  api.lookAtPlugin = vi.fn().mockResolvedValue(found());
  api.importPlugin = vi.fn().mockResolvedValue({ plugin: 'Night Team', added: ['cash', 'query', 'lead'], updated: [], kept: [], same: 0 });
  act(() => invalidateResource('*'));
});

describe('the agents of a plugin', () => {
  it('are shown before they come in, by what they do, and come in all together', async () => {
    fleet([isl]);
    fireEvent.click(screen.getByRole('button', { name: 'Agents of a plugin' }));
    const panel = await screen.findByRole('dialog', { name: 'Agents of a plugin' });
    const go = within(panel).getByRole('button', { name: 'Bring them all in' });
    expect(go.disabled).toBe(true);
    fireEvent.change(within(panel).getByLabelText(/Folder of the plugin/), { target: { value: ' C:\\night ' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Look inside' }));
    await within(panel).findByText('Night Team');
    expect(api.lookAtPlugin).toHaveBeenCalledWith('C:\\night');
    for (const group of ['They write', 'They judge', 'They advise']) expect(within(within(panel).getByRole('list', { name: group })).getAllByRole('listitem')).toHaveLength(1);
    expect(within(panel).getByText('Left out for this reason: protocol.')).toBeTruthy();
    expect(within(panel).getByText(/Too long to be read whole at every step: Cash engineer/)).toBeTruthy();
    expect((await axe(panel)).violations).toEqual([]);
    fireEvent.click(go);
    await waitFor(() => expect(actions.refetch).toHaveBeenCalled());
    expect(api.importPlugin).toHaveBeenCalledWith('C:\\night');
    expect(toast).toHaveBeenCalledWith('Agents of Night Team: 3 added, 0 updated', { type: 'success' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('that are already here can be updated, and a wrong folder says why', async () => {
    api.lookAtPlugin = vi.fn().mockRejectedValueOnce(new Error('This folder is not there.'));
    fleet();
    fireEvent.click(screen.getByRole('button', { name: 'Agents of a plugin' }));
    const panel = await screen.findByRole('dialog', { name: 'Agents of a plugin' });
    expect(within(panel).getByLabelText(/Folder of the plugin/).value).toBe('C:\\night');
    const look = within(panel).getByRole('button', { name: 'Look inside' });
    fireEvent.click(look);
    await within(panel).findByText('This folder is not there.');
    const all = found().agents;
    api.lookAtPlugin.mockResolvedValue(found({ agents: [{ ...all[0], state: 'yours' }, { ...all[1], state: 'changed' }, { ...all[2], state: 'same' }], gone: [{ id: 'old', name: 'Old one' }] }));
    fireEvent.click(look);
    await within(panel).findByText('0 new, 2 to update, 1 already here');
    expect(within(panel).queryByText('This folder is not there.')).toBeNull();
    expect(within(panel).getByText(/your words stay in use/)).toBeTruthy();
    expect(within(panel).getByText(/still here: Old one/)).toBeTruthy();
    expect(within(panel).getByRole('button', { name: 'Update them' }).disabled).toBe(false);
    api.lookAtPlugin.mockResolvedValue(found({ agents: all.map((a) => ({ ...a, state: 'same' })) }));
    fireEvent.click(look);
    await within(panel).findByText('They are all here, as the plugin has them');
    expect(within(panel).getByRole('button', { name: 'Update them' }).disabled).toBe(true);
  });

  it('are found by a word, by what they do and by where they come from', async () => {
    fleet();
    expect(cards()).toHaveLength(4);
    fireEvent.click(screen.getByRole('button', { name: 'They judge' }));
    expect(cards()).toEqual(['Query reviewer']);
    expect(screen.getByText('1 of 4 shown')).toBeTruthy();
    expect(screen.getByText('Judges the changes of others')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'All the agents' }));
    fireEvent.change(screen.getByLabelText('Where they come from'), { target: { value: 'isl' } });
    expect(cards()).toEqual([isl.name]);
    fireEvent.change(screen.getByLabelText('Where they come from'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Find an agent'), { target: { value: 'nothing like it' } });
    expect(screen.getByText('No agent like this')).toBeTruthy();
    expect(pickAgents(TEAM, { text: 'NIGHT lead' }).map((a) => a.id)).toEqual(['lead']);
    expect(pluginsOf(TEAM)).toMatchObject([{ name: 'night-team', agents: 3 }]);
  });

  it('written for ISL are not shown as of the plugin they came with', async () => {
    const ours = guest('pay', 'Payments engineer', 'writes', { plugin: { ...FROM, title: 'ISL', ours: true } });
    const all = [...TEAM, ours];
    expect(pluginsOf(all).map((p) => [p.name, p.agents])).toEqual([['night-team', 3]]);
    expect(pickAgents(all, { from: 'isl' }).map((a) => a.id)).toEqual([isl.id, 'pay']);
    expect(pickAgents(all, { from: 'night-team' })).toHaveLength(3);
    fleet(all);
    fireEvent.click(screen.getByRole('button', { name: 'Payments engineer' }));
    const panel = await screen.findByRole('dialog', { name: 'Payments engineer' });
    expect(within(panel).getByText('It was written for ISL, and comes with it.')).toBeTruthy();
    expect(within(panel).queryByRole('button', { name: /Delete all the agents/ })).toBeNull();
  });

  it('say what they do in their panel, and go away together with a way back', async () => {
    api.removePlugin = vi.fn().mockResolvedValue({ deleted: 3, undo: { id: 'u1' } });
    fleet();
    fireEvent.click(screen.getByRole('button', { name: 'Query reviewer' }));
    const panel = await screen.findByRole('dialog', { name: 'Query reviewer' });
    expect(within(panel).getByText(/called on 4 changes and found 2 things wrong/)).toBeTruthy();
    expect(within(panel).queryByText('How its changes went')).toBeNull();
    expect(within(panel).getByText('It comes from Night Team, version 1.2.0.')).toBeTruthy();
    expect((await axe(panel)).violations).toEqual([]);
    fireEvent.click(within(panel).getByRole('button', { name: 'Delete all the agents of Night Team' }));
    await waitFor(() => expect(api.removePlugin).toHaveBeenCalledWith('night-team'));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Agents of Night Team deleted: 3', expect.objectContaining({ undo: expect.any(Function) })));
  });

  it('that read a change are in its run, with what they saw', async () => {
    const point = { file: 'db/2.sql', quote: 'SELECT * FROM users', severity: 'high', problem: 'Reads every column.', fix: 'Name them.' };
    const { container, rerender } = render(<Specialists phases={[{ phase: 'review', result: { specialists: [{ id: 'q', name: 'Query reviewer', points: [point] }, { id: 's', name: 'Style reviewer', points: [] }, { id: 'x', name: 'Slow one', points: [], error: 'timeout' }] } }]} />);
    expect(screen.getByText('Reads every column.')).toBeTruthy();
    expect(screen.getByText('db/2.sql: SELECT * FROM users')).toBeTruthy();
    expect(screen.getByText(/saw nothing wrong/)).toBeTruthy();
    expect(screen.getByText(/did not answer: timeout/)).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);
    expect(told({ type: 'review.specialist', agentName: 'Query reviewer', points: 1, worst: 'Reads every column.' })).toMatchObject({ text: 'Query reviewer read the change: things wrong 1', sub: 'Reads every column.' });
    rerender(<Specialists phases={[{ phase: 'review', result: null }]} />);
    expect(container.textContent).toBe('');
  });

  it('that read a plan are in its run, with what they said before the work started', async () => {
    const point = { task: 'T1', title: 'Change the email', problem: 'The old session stays open.', fix: 'Close it.' };
    const { container, rerender } = render(<PlanSpecialists phases={[{ phase: 'plan', result: { specialists: [{ id: 't', name: 'Threat modeling', points: [point] }, { id: 'u', name: 'UX design', points: [] }, { id: 'x', name: 'API design', points: [], error: 'timeout' }] } }]} />);
    expect(screen.getByText('The old session stays open.')).toBeTruthy();
    expect(screen.getByText('Change the email')).toBeTruthy();
    expect(screen.getByText('What to do: Close it.')).toBeTruthy();
    expect(screen.getByText(/had nothing to add/)).toBeTruthy();
    expect(screen.getByText(/did not answer: timeout/)).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);
    expect(told({ type: 'plan.specialist', agentName: 'UX design', points: 2, worst: 'No way back.' })).toMatchObject({ text: 'UX design read the plan: remarks 2', sub: 'No way back.' });
    expect(told({ type: 'plan.specialist', agentName: 'UX design', points: 0 }).text).toBe('UX design read the plan and had nothing to add');
    rerender(<PlanSpecialists phases={[{ phase: 'plan', result: {} }]} />);
    expect(container.textContent).toBe('');
  });

  it('that come with ISL can be looked at without a folder, and are never shown as one', async () => {
    const team = TEAM.map((a) => (a.custom?.plugin ? { ...a, custom: { ...a.custom, plugin: { ...FROM, root: 'isl:team' } } } : a));
    api.lookAtPlugin.mockResolvedValue(found({ plugin: { ...FROM, root: 'isl:team' } }));
    fleet(team);
    fireEvent.click(screen.getByRole('button', { name: 'Agents of a plugin' }));
    const panel = await screen.findByRole('dialog', { name: 'Agents of a plugin' });
    expect(within(panel).getByLabelText(/Folder of the plugin/).value).toBe('');
    fireEvent.click(within(panel).getByRole('button', { name: 'The team that comes with ISL' }));
    await waitFor(() => expect(api.lookAtPlugin).toHaveBeenCalledWith('isl:team'));
    fireEvent.click(await within(panel).findByRole('button', { name: 'Bring them all in' }));
    await waitFor(() => expect(api.importPlugin).toHaveBeenCalledWith('isl:team'));
  });
});
