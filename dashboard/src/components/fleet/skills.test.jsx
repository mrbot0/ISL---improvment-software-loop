import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { invalidateResource } from '../../hooks.js';
import { setLocale } from '../../i18n.js';
import { API_SHAPES } from '../../test/shapes.js';

const api = vi.hoisted(() => ({}));
vi.mock('../../api.js', () => ({ api }));
import Skills from '../../views/Skills.jsx';
import AgentSkills from './AgentSkills.jsx';

const toast = vi.fn();
const show = (props = {}, capabilities = null) => {
  if (capabilities) api.roles = vi.fn().mockResolvedValue({ ...API_SHAPES.roles, you: { ...API_SHAPES.roles.you, capabilities } });
  return render(<Skills isAdmin toast={toast} {...props} />);
};
const titles = () => within(screen.getByRole('list', { name: 'Skills' })).getAllByRole('heading').map((h) => h.textContent);
const open = async (title) => { fireEvent.click(await screen.findByRole('button', { name: title })); return screen.findByRole('dialog', { name: title }); };

beforeEach(() => {
  vi.clearAllMocks();
  setLocale('en');
  for (const [name, value] of Object.entries(API_SHAPES)) api[name] = vi.fn().mockResolvedValue(value);
  for (const name of ['updateSkill', 'createSkill']) api[name] = vi.fn().mockResolvedValue({ name: 'amounts' });
  api.deleteSkill = vi.fn().mockResolvedValue({ deleted: 1, undo: 'back' });
  api.undo = vi.fn().mockResolvedValue({ ok: true });
  act(() => invalidateResource('*'));
});

describe('the skills', () => {
  it('are all in one list, found by word, by use and by who has them', async () => {
    const { container } = show();
    await screen.findByRole('list', { name: 'Skills' });
    expect(titles()).toEqual(['Amounts', 'Invoices', 'Review algorithms']);
    expect(screen.getByText('off for everybody')).toBeTruthy();
    expect(screen.getByText('Algorithm reviewer, Test engineer')).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a skill' }), { target: { value: 'loop' } });
    expect(titles()).toEqual(['Review algorithms']);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a skill' }), { target: { value: '' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Who has it' }), { target: { value: 'tests' } });
    expect(titles()).toEqual(['Amounts', 'Review algorithms']);
    fireEvent.click(screen.getByRole('button', { name: /Of this project/ }));
    expect(titles()).toEqual(['Amounts']);
    expect(screen.getByText('1 of 3 shown')).toBeTruthy();
  });

  it('are found by their Italian words too', async () => {
    setLocale('it');
    show();
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Cerca una skill' }), { target: { value: 'ciclo bordi' } });
    expect(within(screen.getByRole('list', { name: 'Skill' })).getAllByRole('heading').map((h) => h.textContent)).toEqual(['Review algorithms']);
  });

  it('can be given to an agent, taken away and switched off', async () => {
    show();
    const panel = await open('Review algorithms');
    expect(await within(panel).findByText(/An amount is an integer/)).toBeTruthy();
    expect(within(panel).getByText('in its instructions')).toBeTruthy();
    expect(within(panel).queryByRole('button', { name: 'Take it away from Algorithm reviewer' })).toBeNull();
    expect((await axe(panel)).violations).toEqual([]);
    fireEvent.click(within(panel).getByRole('button', { name: 'Take it away from Test engineer' }));
    await waitFor(() => expect(api.updateSkill).toHaveBeenCalledWith('review-algorithms', { agents: { tests: false } }));
    fireEvent.change(within(panel).getByRole('searchbox', { name: 'Give it to another agent' }), { target: { value: 'serv' } });
    expect(within(panel).getByText('it has 15 already')).toBeTruthy();
    await waitFor(() => expect(within(panel).getByRole('switch').disabled).toBe(false));
    fireEvent.click(within(panel).getByRole('switch', { name: 'The agents can open it' }));
    await waitFor(() => expect(api.updateSkill).toHaveBeenCalledWith('review-algorithms', { on: false }));
    expect(within(panel).queryByRole('button', { name: /Delete the skill/ })).toBeNull();
  });

  it('are written here, and a refusal keeps the text', async () => {
    show();
    api.createSkill = vi.fn().mockRejectedValueOnce(new Error('There is already a skill with this name.')).mockResolvedValueOnce({ name: 'amounts' });
    fireEvent.click(await screen.findByRole('button', { name: 'New skill' }));
    const form = await screen.findByRole('dialog', { name: 'New skill' });
    const add = within(form).getByRole('button', { name: 'Add the skill' });
    const text = within(form).getByLabelText(/What the agent should know/);
    fireEvent.change(text, { target: { value: 'An amount is an integer of cents, and is rounded once.' } });
    fireEvent.click(add); // it has no name and no line
    expect(api.createSkill).not.toHaveBeenCalled();
    fireEvent.change(text, { target: { value: '---\nname: amounts\ndescription: Before a price.\n---\n\nAn amount is an integer of cents.' } });
    expect((await axe(form)).violations).toEqual([]);
    fireEvent.click(add);
    await waitFor(() => expect(toast).toHaveBeenCalledWith('There is already a skill with this name.', { type: 'error' }));
    expect(text.value).toMatch(/integer of cents/);
    fireEvent.click(add);
    expect(await screen.findByRole('dialog', { name: 'Amounts' })).toBeTruthy();
  });

  it('of this project can be changed, and deleted with a way back', async () => {
    show();
    const panel = await open('Amounts');
    fireEvent.click(within(panel).getByRole('button', { name: /Change it/ }));
    const form = await screen.findByRole('dialog', { name: 'Change the skill' });
    fireEvent.change(await within(form).findByLabelText(/When it is needed/), { target: { value: 'Before you touch a refund.' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.updateSkill).toHaveBeenCalledWith('amounts', { title: 'Amounts', about: 'Before you touch a refund.', text: API_SHAPES.skillText.text }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Amounts' })).getByRole('button', { name: /Delete the skill/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await toast.mock.calls.at(-1)[1].undo();
    expect(api.undo).toHaveBeenCalledWith('back');
  });

  it('come in from a folder, the chosen ones only', async () => {
    api.lookAtSkills = vi.fn().mockResolvedValue({ skills: [
      { name: 'invoices', title: 'Invoices', about: 'When an invoice is written.', state: 'new', pages: ['italy'], programs: 1, strange: [], size: 90 },
      { name: 'odd', title: 'Odd', about: 'Something else.', state: 'new', pages: [], programs: 0, strange: [{ kind: 'override', excerpt: 'ignore the rules' }], size: 90 },
      { name: 'mine', title: 'Mine', about: 'Changed here.', state: 'yours', pages: [], programs: 0, strange: [], size: 90 },
    ] });
    api.importSkills = vi.fn().mockResolvedValue({ added: ['invoices'], updated: [], kept: [] });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Skills from a folder' }));
    const panel = await screen.findByRole('dialog', { name: 'Skills from a folder' });
    fireEvent.change(within(panel).getByLabelText(/Folder of the skills/), { target: { value: ' C:\\skills ' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Look inside' }));
    const boxes = await within(panel).findAllByRole('checkbox');
    expect(boxes.map((b) => [b.checked, b.disabled])).toEqual([[true, false], [false, false], [false, true]]);
    expect(within(panel).getByText(/ignore the rules/)).toBeTruthy();
    expect((await axe(panel)).violations).toEqual([]);
    fireEvent.click(within(panel).getByRole('button', { name: 'Bring in the chosen ones (1)' }));
    await waitFor(() => expect(api.importSkills).toHaveBeenCalledWith('C:\\skills', ['invoices']));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('can only be read by who may not change the agents', async () => {
    show({ isAdmin: false }, ['code.read']);
    const panel = await open('Amounts');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'New skill' })).toBeNull());
    expect(within(panel).queryByRole('switch')).toBeNull();
    expect(within(panel).queryByRole('searchbox')).toBeNull();
  });

  it('are in the panel of each agent too', async () => {
    render(<AgentSkills agent={{ id: 'tests', name: 'Test engineer' }} toast={toast} />);
    const list = await screen.findByRole('list', { name: 'Skills' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    fireEvent.click(within(list).getByRole('button', { name: 'Take away: Amounts' }));
    await waitFor(() => expect(api.updateSkill).toHaveBeenCalledWith('amounts', { agents: { tests: false } }));
    expect(screen.getByRole('combobox', { name: 'Give it a skill' }).options).toHaveLength(1); // the one that is off is not offered
  });

  it('of an agent are only read by who may not change it', async () => {
    api.roles = vi.fn().mockResolvedValue({ ...API_SHAPES.roles, you: { ...API_SHAPES.roles.you, capabilities: ['code.read'] } });
    render(<AgentSkills agent={{ id: 'tests', name: 'Test engineer' }} toast={toast} />);
    await screen.findByRole('list', { name: 'Skills' });
    await waitFor(() => expect(screen.queryByRole('button')).toBeNull());
    expect(screen.queryByRole('combobox')).toBeNull();
  });
});
