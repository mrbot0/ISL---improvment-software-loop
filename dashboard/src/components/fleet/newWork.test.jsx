import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { VIEW_PROPS } from '../../test/fixtures.js';
import { API_SHAPES } from '../../test/shapes.js';
import { invalidateResource } from '../../hooks.js';
import { setLocale } from '../../i18n.js';

const api = vi.hoisted(() => ({}));
vi.mock('../../api.js', () => ({ api }));

import Fleet from '../../views/Fleet.jsx';
import AddEntry from './AddEntry.jsx';
import '../../fieldErrors.js';

/** Work that starts from an error or from a version, and agents that a person adds. */
const toast = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  setLocale('en');
  for (const [name, value] of Object.entries({ ...API_SHAPES, agentsList: VIEW_PROPS.agents, libraries: { libraries: [{ name: 'react', version: '18.3.1' }, { name: 'left-pad', version: null }] } })) api[name] = vi.fn().mockResolvedValue(value);
  act(() => invalidateResource('*'));
});

describe('adding work', () => {
  const add = () => {
    const done = { onAdd: vi.fn(), onDone: vi.fn(), onClose: vi.fn() };
    return { ...done, ...render(<AddEntry areas={['api']} toast={toast} {...done} />) };
  };
  const pick = (name) => fireEvent.click(screen.getByRole('button', { name }));

  it('takes a pasted error, and says which files it goes through', async () => {
    api.repairFromError = vi.fn().mockResolvedValue({ id: 4, title: 'TypeError', known: false, places: [{ file: 'src/a.js', line: 3 }, { file: 'src/a.js', line: 9 }, { file: 'src/b.js', line: 1 }] });
    const { onDone, onClose, container } = add();
    pick('An error that happened');
    const go = screen.getByRole('button', { name: 'Look for the cause' });
    fireEvent.click(go);
    expect(screen.getByText('This cannot be empty.')).toBeTruthy();
    expect(api.repairFromError).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/The whole error/), { target: { value: 'TypeError: x is undefined\n  at src/a.js:3' } });
    fireEvent.change(screen.getByLabelText(/What you were doing/), { target: { value: 'Saving' } });
    expect((await axe(container)).violations).toEqual([]);
    fireEvent.click(go);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.repairFromError).toHaveBeenCalledWith({ error: 'TypeError: x is undefined\n  at src/a.js:3', note: 'Saving' });
    expect(toast.mock.calls[0][0]).toBe('Added to the backlog. It goes through src/a.js, src/b.js.');
    expect(onDone).toHaveBeenCalled();
  });

  it('keeps the text when the error is refused', async () => {
    api.repairFromError = vi.fn().mockRejectedValue(new Error('no'));
    const { onClose } = add();
    pick('An error that happened');
    fireEvent.change(screen.getByLabelText(/The whole error/), { target: { value: 'something that is long enough' } });
    fireEvent.click(screen.getByRole('button', { name: 'Look for the cause' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('no', { type: 'error' }));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/The whole error/).value).toBe('something that is long enough');
  });

  it('moves a library to a new version in stages', async () => {
    api.planUpgrade = vi.fn().mockResolvedValue({ id: 5, title: 'Move react to 19', stages: [1, 2, 3], files: 12 });
    const { onClose } = add();
    pick('A new version of a library');
    const field = await screen.findByLabelText(/Library or framework/);
    fireEvent.change(field, { target: { value: 'reac' } });
    expect(screen.getByRole('button', { name: 'Plan the move' }).disabled).toBe(true);
    fireEvent.change(field, { target: { value: 'react' } });
    expect(screen.getByText('This project uses 18.3.1')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/New version/), { target: { value: '19' } });
    fireEvent.click(screen.getByRole('button', { name: 'Plan the move' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.planUpgrade).toHaveBeenCalledWith({ library: 'react', to: '19', note: '' });
    expect(toast.mock.calls[0][0]).toMatch(/3 stages.*12 files/);
  });
});

describe('an agent of this project', () => {
  const mine = { ...VIEW_PROPS.agents[0], id: 'payments', name: 'Payments keeper', custom: { owner: 'Implementation', theme: 'backend' }, maxProposals: 1 };
  const actions = { runAgent: vi.fn(), updateAgent: vi.fn(), refetch: vi.fn() };
  const fleet = (agents) => render(<Fleet {...VIEW_PROPS} agents={agents} actions={actions} toast={toast} />);

  it('is written in one form, and opens when it is there', async () => {
    api.createAgent = vi.fn().mockResolvedValue({ ...mine });
    fleet([VIEW_PROPS.agents[0]]);
    fireEvent.click(screen.getByRole('button', { name: 'New agent' }));
    const panel = await screen.findByRole('dialog', { name: 'New agent' });
    await within(panel).findByLabelText(/Kind of work/);
    const go = within(panel).getByRole('button', { name: 'Add the agent' });
    fireEvent.change(within(panel).getByLabelText('Name'), { target: { value: 'Payments keeper' } });
    fireEvent.change(within(panel).getByLabelText(/What it is for/), { target: { value: 'Rounding and currencies' } });
    fireEvent.click(go); // it says what is missing, and where
    expect(within(panel).getByText('This cannot be empty.').previousElementSibling).toBe(within(panel).getByLabelText(/Instructions/));
    expect(api.createAgent).not.toHaveBeenCalled();
    fireEvent.change(within(panel).getByLabelText(/Files it looks after/), { target: { value: 'src/pay/**\n\nsrc/money.js' } });
    fireEvent.change(within(panel).getByLabelText(/Instructions/), { target: { value: 'Every amount is a whole number of cents, and never a decimal.' } });
    expect((await axe(panel)).violations).toEqual([]);
    fireEvent.click(go);
    await waitFor(() => expect(api.createAgent).toHaveBeenCalled());
    expect(api.createAgent.mock.calls[0][0]).toMatchObject({ name: 'Payments keeper', include: ['src/pay/**', 'src/money.js'] });
    await waitFor(() => expect(actions.refetch).toHaveBeenCalled());
  });

  it('can start from another one, also from one that comes with ISL', async () => {
    api.createAgent = vi.fn().mockResolvedValue({ ...mine, id: 'implementer-2', name: 'Implementer 2' });
    fleet([mine, VIEW_PROPS.agents[0]]);
    fireEvent.click(screen.getByRole('button', { name: 'Implementer' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Implementer' })).getByRole('button', { name: 'Duplicate' }));
    const panel = await screen.findByRole('dialog', { name: 'Duplicate Implementer' });
    expect(await within(panel).findByLabelText('Name')).toHaveValue('Implementer 2');
    expect(within(panel).getByLabelText(/Files it looks after/)).toHaveValue('src/**');
    fireEvent.click(within(panel).getByRole('button', { name: 'Add the agent' }));
    await waitFor(() => expect(api.createAgent).toHaveBeenCalledWith(expect.objectContaining({ from: VIEW_PROPS.agents[0].id, name: 'Implementer 2', include: ['src/**'] })));
  });

  it('is deleted with a way back, and one of ISL cannot be', async () => {
    api.deleteAgent = vi.fn().mockResolvedValue({ ok: true, undo: { id: 'u1' } });
    fleet([mine, VIEW_PROPS.agents[0]]);
    fireEvent.click(screen.getByRole('button', { name: 'Implementer' }));
    const theirs = await screen.findByRole('dialog', { name: 'Implementer' });
    expect(within(theirs).queryByRole('button', { name: 'Delete it' })).toBeNull();
    fireEvent.keyDown(theirs, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Payments keeper' }));
    const panel = await screen.findByRole('dialog', { name: 'Payments keeper' });
    expect(within(panel).getByText('This agent was added here')).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'Delete it' }));
    await waitFor(() => expect(api.deleteAgent).toHaveBeenCalledWith('payments'));
    await waitFor(() => expect(toast.mock.calls.at(-1)[1].undo).toBeTypeOf('function'));
  });
});
