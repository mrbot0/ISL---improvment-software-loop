import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { VIEW_PROPS } from '../../test/fixtures.js';
import { API_SHAPES } from '../../test/shapes.js';
import { invalidateResource } from '../../hooks.js';
import { setLocale } from '../../i18n.js';

const api = vi.hoisted(() => ({}));
vi.mock('../../api.js', () => ({ api }));

import { stage as told } from '../runs/flowEvents.js';
import { RunTasks } from '../runs/RunTasks.jsx';
import WritingLanguage from '../metrics/WritingLanguage.jsx';
import AgentPanel from './AgentPanel.jsx';
import BacklogEntries from './BacklogEntries.jsx';

const agent = { ...VIEW_PROPS.agents[0], objective: 'Keep it simple' };
const toast = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  setLocale('en');
  for (const [name, value] of Object.entries(API_SHAPES)) api[name] = vi.fn().mockResolvedValue(value);
  api.restoreAgentPrompt = vi.fn().mockResolvedValue({});
  api.setWritingLanguage = vi.fn().mockResolvedValue({});
  act(() => invalidateResource('*'));
});
const panel = (props = {}) => render(<AgentPanel agent={agent} runs={[{ id: 7, status: 'done', startedAt: Date.now(), summary: 'ok' }]} onClose={vi.fn()} onRun={vi.fn()} onUpdate={vi.fn().mockResolvedValue(true)} toast={toast} {...props} />);

describe('what an agent is told, and what it said', () => {
  it('shows every version with what came of it, takes an older one back, and saves a new one', async () => {
    const onUpdate = vi.fn().mockResolvedValue(true);
    const { container } = panel({ onUpdate });
    await screen.findByText('Runs: 4. Proposals accepted: 2, refused: 1.');
    fireEvent.click(screen.getByRole('button', { name: 'Read version 1' }));
    expect(screen.getByText(/Write changes\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Use version 1' }));
    await waitFor(() => expect(api.restoreAgentPrompt).toHaveBeenCalledWith(agent.id, 1));

    fireEvent.click(screen.getByRole('button', { name: 'Rewrite the instructions' }));
    const box = screen.getByRole('textbox', { name: `Instructions of ${agent.name}` });
    const save = box.closest('form').querySelector('button[type=submit]');
    expect(save.disabled).toBe(true);
    fireEvent.change(box, { target: { value: 'Write very small changes.' } });
    fireEvent.click(save);
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith({ systemPrompt: 'Write very small changes.' }, 'Saved as a new version'));
    expect((await axe(container)).violations).toEqual([]);
  });

  it('says how sure it is next to how often it was right', async () => {
    panel();
    expect(await screen.findByText(/It says it is 88% sure on average, and 38% of its last 8 proposals were accepted\. It is less right than it says\./)).toBeTruthy();
  });

  it('opens what was said in a run, with the long parts closed, and goes back', async () => {
    panel();
    fireEvent.click(screen.getByRole('button', { name: 'Read how run 7 went' }));
    expect(await screen.findByText('I read it first.')).toBeTruthy();
    expect(api.conversations).toHaveBeenCalledWith({ run: 7 });
    expect(screen.getByText('Improve x.')).toBeTruthy();
    expect(screen.queryByText('You write small changes.')).toBeNull();
    const read = screen.getByText('path: src/x.js').closest('details');
    act(() => { read.open = true; fireEvent(read, new Event('toggle')); });
    expect(within(read).getByText(/export const x = 1;/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back to the agent' }));
    expect(await screen.findByRole('button', { name: 'Run now' })).toBeTruthy();
  });

  it('says that a conversation is not kept', async () => {
    api.conversations.mockResolvedValue({ conversations: [] });
    panel();
    fireEvent.click(screen.getByRole('button', { name: 'Read how run 7 went' }));
    expect(await screen.findByText('This conversation is not kept')).toBeTruthy();
  });
});

describe('the tasks of a run', () => {
  const tasks = [
    { id: 1, title: 'Improve x', status: 'done', agent: 'quality', proof: { status: 'proved', why: '' } },
    { id: 2, title: 'Repair y', status: 'done', agent: 'quality', proof: { status: 'passes_before', why: '' } },
  ];
  const plan = {
    tasks: [{ title: 'Improve x', opinion: { verdict: 'fix', why: 'src/b.js uses it too' }, stages: [{ title: 'Improve x' }, { title: 'Show x' }] }],
    rejected: [{ title: 'Remove z', pathIssue: 'the second reader of the plan found it wrong: z is used' }],
  };
  it('says what proves a repair, what the second reader changed, what was left out, and opens the conversation', async () => {
    const run = <RunTasks tasks={tasks} plan={plan} runId={1} />;
    const { rerender } = render(run);
    expect(screen.getByText('Its test fails without the repair and passes with it.')).toBeTruthy();
    expect(screen.getByText(/it does not show the defect/)).toBeTruthy();
    expect(screen.getByText('Corrected by the second reader of the plan: src/b.js uses it too')).toBeTruthy();
    expect(screen.getByText('First of 2 stages. The others follow, one per run: Show x.')).toBeTruthy();
    expect(screen.getByText('Left out of the plan: 1')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Read how it was done: Improve x' }));
    expect(await screen.findByText('I read it first.')).toBeTruthy();
    act(() => setLocale('it'));
    rerender(<RunTasks tasks={[...tasks]} plan={plan} runId={1} />);
    expect(screen.getByText(/chi ha riletto il piano lo ha trovato sbagliato: z is used/)).toBeTruthy();
  });
});

describe('the backlog', () => {
  const all = [
    { id: 1, title: 'Payments', status: 'split', priority: 60, source: 'operator' },
    { id: 2, title: 'Keep them', status: 'deferred', priority: 60, parentId: 1, stage: 1, source: 'operator' },
    { id: 3, title: 'Show them', status: 'pending', priority: 60, parentId: 1, stage: 2, source: 'operator' },
    { id: 4, title: 'Check the input', status: 'pending', priority: 75, source: 'agent', agent: 'security', askedBy: 'docs' },
  ];
  it('says who left an entry, and which stage another one waits for', () => {
    render(<BacklogEntries features={{ all, counts: { pending: 2, split: 1, deferred: 1 } }} onUpdate={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getByText('stage 2 of "Payments"')).toBeTruthy();
    expect(screen.getByText('waits for stage 1, which was put aside')).toBeTruthy();
    expect(screen.getByText('left by docs for security')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /In stages/ }));
    expect(screen.getByText('Payments')).toBeTruthy();
  });
});

describe('the language of the agents', () => {
  it('follows who reads until one is chosen', async () => {
    render(<WritingLanguage toast={toast} />);
    const box = await screen.findByRole('combobox', { name: 'The agents write in' });
    expect(box.value).toBe('');
    expect(screen.getByRole('option', { name: 'The language of the people who use ISL (English)' })).toBeTruthy();
    fireEvent.change(box, { target: { value: 'it' } });
    await waitFor(() => expect(api.setWritingLanguage).toHaveBeenCalledWith('it'));
    fireEvent.change(box, { target: { value: '' } });
    await waitFor(() => expect(api.setWritingLanguage).toHaveBeenLastCalledWith(null));
  });
});

describe('the timeline', () => {
  it('tells what the agents say to each other, and when the web could not be read', () => {
    expect(told({ type: 'impl.asked', from: 'ux', to: 'security', question: 'May I?' })).toMatchObject({ text: 'ux asks security', sub: 'May I?' });
    expect(told({ type: 'backlog.handed_over', from: 'docs', to: 'security', title: 'Check it' })).toMatchObject({ text: 'docs leaves work for security', sub: 'Check it' });
    expect(told({ type: 'agent.started', agentId: 'ux', resumed: 4 }).sub).toBe('It takes up its work again after step 4');
    expect(told({ type: 'research.finished', proposals: 0, blind: true }).sub).toMatch(/No search engine could be read/);
    setLocale('it');
    expect(told({ type: 'search.unreadable', engine: 'DuckDuckGo', why: 'no answer in time' })).toMatchObject({ text: 'DuckDuckGo non si è potuto leggere', sub: 'nessuna risposta in tempo' });
  });
});
