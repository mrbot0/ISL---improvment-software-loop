import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { mockApi } from './test/fixtures.js';
import { invalidateResource } from './hooks.js';
import { setLocale } from './i18n.js';

vi.mock('./api.js', () => {
  const usual = mockApi();
  return { api: new Proxy({}, { get: (own, name) => own[name] ?? usual[name] }) };
});
import { api } from './api.js';
import { follow, startFrom, tell } from './live.js';
import Working from './components/runs/Working.jsx';
import TaskTimeline, { barsOf } from './components/runs/TaskTimeline.jsx';
import Replay from './components/runs/Replay.jsx';
import { eventsFrom, momentsOf, sceneAt } from './components/runs/replay.js';

const noBlockers = async (container) => expect(await axe(container, { rules: { 'color-contrast': { enabled: false } } })).toHaveNoViolations();
beforeEach(() => act(async () => { setLocale('en'); startFrom([]); invalidateResource('*'); }));

const task = { iterationId: 9, taskId: 4, taskTitle: 'Limit the logins' };
const begins = { type: 'impl.task_started', iterationId: 9, taskId: 4, index: 2, total: 3, title: 'Limit the logins', agent: 'security', ts: 1000 };

describe('who is at work', () => {
  it('is followed from the first word to the last', () => {
    const steps = [begins, { type: 'impl.token', ...task, kind: 'thinking', text: 'The door ' }, { type: 'impl.token', ...task, kind: 'thinking', text: 'is open.' }];
    let w = steps.reduce(follow, {});
    expect(w['task:4']).toMatchObject({ agent: 'security', n: 2, of: 3, thinks: 'The door is open.', did: [], touched: [] });
    w = follow(w, { type: 'impl.tool', ...task, tool: 'read_file', path: 'src/login.js', ts: 2 });
    w = follow(w, { type: 'impl.tool', ...task, tool: 'edit_file', path: 'src/login.js', ts: 3 });
    expect(w['task:4'].thinks).toBe('The door is open.'); // still there to be read, until another thought begins
    w = follow(w, { type: 'impl.token', ...task, kind: 'content', text: 'Closed.' });
    expect(w['task:4']).toMatchObject({ thinks: '', says: 'Closed.', touched: ['src/login.js'] });
    expect(follow(w, { type: 'log', message: 'x' })).toBe(w);
    expect(follow(w, { type: 'impl.task_finished', ...task })).toEqual({});
    // A page opened in the middle has not seen it begin.
    expect(follow({}, { type: 'agent.token', agentId: 'docs', runId: 3, kind: 'content', text: 'Hi' })['agent:docs']).toMatchObject({ run: 3, says: 'Hi' });
  });

  it('is shown while it happens, and can be read in full', async () => {
    api.conversations = vi.fn().mockResolvedValue({ conversations: [{ id: 1, taskId: 4, agentId: 'security', status: 'running', startedAt: 1 }] });
    api.conversation = vi.fn().mockResolvedValue({ id: 1, status: 'running', startedAt: 1, messages: [{ seq: 1, step: 1, role: 'tool', tool: 'edit_file', args: { path: 'src/login.js', old_string: 'open()', new_string: 'closed()' }, content: 'ok' }] });
    const { container } = render(<Working />);
    expect(container.textContent).toBe('');
    act(() => [begins, { type: 'impl.tool', ...task, tool: 'edit_file', path: 'src/login.js', ts: 2 }].forEach(tell));
    act(() => tell({ type: 'impl.token', ...task, kind: 'thinking', text: 'The door is open.' }));
    expect(screen.getByRole('heading', { name: 'Who is working now' })).toBeTruthy();
    expect(screen.getByText('Task 2 of 3')).toBeTruthy();
    expect(await screen.findByText('The door is open.')).toBeTruthy(); // words are shown a few times a second
    await noBlockers(container);
    fireEvent.click(screen.getByRole('button', { name: 'Read everything about: Limit the logins' }));
    expect(await screen.findByText('- open()')).toBeTruthy();
    expect(screen.getByText('+ closed()')).toBeTruthy();
    act(() => tell({ type: 'iteration.finished', iterationId: 9 }));
    expect(screen.queryByRole('heading', { name: 'Who is working now' })).toBeNull();
    expect(screen.getByText('+ closed()')).toBeTruthy(); // what is being read stays
  });
});

const T = 1_700_000_000_000;
const tasks = [
  { id: 1, title: 'One', agent: 'tests', status: 'done', startedAt: T, finishedAt: T + 60_000, filesChanged: ['a.js'] },
  { id: 2, title: 'Two', agent: 'docs', status: 'failed', startedAt: T, finishedAt: T + 30_000, error: 'it gave up' },
  { id: 3, title: 'Three', agent: 'security', status: 'done', startedAt: T + 60_000, finishedAt: T + 100_000 },
];
const waves = [{ wave: 1, tasks: [0, 1], waits: [] }, { wave: 2, tasks: [2], waits: [{ index: 2, why: 'file', for: 0, file: 'a.js' }] }];

describe('the time of the tasks', () => {
  it('says who worked together, who waited and for what', async () => {
    const { container } = render(<TaskTimeline tasks={tasks} waves={waves} savedMs={30_000} />);
    expect(screen.getByText('It waited for "One": both change a.js.')).toBeTruthy();
    expect(screen.getByText('about 30 seconds saved by working together')).toBeTruthy();
    expect(barsOf(tasks, waves).rows.map((r) => r.from - T)).toEqual([0, 0, 60_000]);
    await noBlockers(container);
  });
  it('puts in order an old run, whose tasks were all written down at the same moment', () => {
    const old = tasks.map((t) => ({ ...t, startedAt: T }));
    expect(barsOf(old, waves).rows.map((r) => r.from - T)).toEqual([0, 0, 60_000]);
    expect(render(<TaskTimeline tasks={tasks.slice(0, 1)} waves={waves} />).container.textContent).toBe('');
  });
});

describe('a run watched again', () => {
  const it9 = {
    id: 9, status: 'committed', trigger: 'loop', planTitle: 'Close the door', startedAt: T - 5000, finishedAt: T + 120_000, scores: { total: 88 }, tasks,
    phases: [{ phase: 'plan', status: 'ok', summary: 'three tasks', startedAt: T - 4000, finishedAt: T - 1000 }, { phase: 'implement', status: 'ok', startedAt: T - 500, finishedAt: T + 101_000 }],
  };
  it('tells how everything stood at each moment, even when its events are gone', () => {
    const moments = momentsOf(it9, []);
    expect(moments.map((m) => m.s.text)[0]).toBe('Run #9 started');
    const at = (text) => sceneAt(it9, moments, moments.findIndex((m) => m.s.text.startsWith(text)));
    expect(at('Plan: it begins').tasks.map((t) => t.status)).toEqual(['pending', 'pending', 'pending']);
    expect(at('Task 2 did not land').tasks.map((t) => t.status)).toEqual(['running', 'failed', 'pending']);
    expect(at('Run #9: ').tasks.map((t) => t.status)).toEqual(['done', 'failed', 'done']);
    expect(at('Run #9: ').phases.map((p) => p.status)).toEqual(['ok', 'ok']);
    expect(eventsFrom({ id: 1, startedAt: T, tasks: null })).toHaveLength(1);
  });

  it('goes back and forth, and plays by itself', async () => {
    api.iterationEvents = vi.fn().mockResolvedValue([]);
    render(<Replay it={it9} onClose={() => {}} />);
    const bar = await screen.findByLabelText('Moment of the run');
    const said = () => bar.getAttribute('aria-valuetext');
    expect(said()).toMatch(/Run #9 started/);
    fireEvent.click(screen.getByRole('button', { name: 'One step forward' }));
    expect(said()).toMatch(/Plan: it begins/);
    fireEvent.change(bar, { target: { value: String(bar.max) } });
    expect(said()).toMatch(/Run #9: /);
    expect(screen.getByRole('button', { name: 'One step forward' }).disabled).toBe(true);
    await noBlockers(screen.getByRole('dialog'));
    fireEvent.click(within(screen.getByRole('group', { name: 'Speed' })).getByRole('button', { name: '5×' }));
    fireEvent.click(screen.getByRole('button', { name: 'Play' })); // from the end, it begins again
    await waitFor(() => expect(Number(bar.value)).toBeGreaterThan(1), { timeout: 3000 });
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy();
  });
});
