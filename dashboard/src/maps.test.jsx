import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { setLocale } from './i18n.js';
import { invalidateResource } from './hooks.js';
import { API_SHAPES } from './test/shapes.js';

const api = vi.hoisted(() => ({}));
vi.mock('./api.js', () => ({ api }));

import Bench from './components/fleet/Bench.jsx';
import Instructions from './components/fleet/Instructions.jsx';
import ModelCompare from './components/fleet/ModelCompare.jsx';
import OverTime from './components/managers/OverTime.jsx';
import ProjectMap from './components/metrics/ProjectMap.jsx';
import { entriesAt, largest, squarify } from './components/metrics/treemap.js';
import Graph from './components/project/Graph.jsx';
import ProjectFigures from './components/project/ProjectFigures.jsx';
import { reach, rowsOf } from './components/project/graph.js';

beforeEach(() => { setLocale('en'); api.blastRadius = vi.fn().mockResolvedValue(API_SHAPES.blastRadius); });
afterEach(() => { cleanup(); invalidateResource('*'); });

const f = (file, lines, more = {}) => ({ file, lines, risk: 10, dependents: 0, tested: false, covered: null, changes: 0, changedAt: null, ...more });

describe('the boxes of the map', () => {
  it('are as large as their weight, fill the drawing and never leave it', () => {
    const items = [60, 25, 10, 4, 1, 0].map((weight, i) => ({ i, weight }));
    const boxes = squarify(items, 160, 100);
    expect(boxes).toHaveLength(5); // nothing is drawn for an empty file
    for (const b of boxes) {
      expect(b.w * b.h).toBeCloseTo((b.weight / 100) * 16_000, 4);
      expect(b.x + b.w).toBeLessThanOrEqual(160.0001);
      expect(b.y + b.h).toBeLessThanOrEqual(100.0001);
    }
    for (const a of boxes) for (const b of boxes) if (a !== b) expect(a.x + a.w <= b.x + 1e-6 || b.x + b.w <= a.x + 1e-6 || a.y + a.h <= b.y + 1e-6 || b.y + b.h <= a.y + 1e-6).toBe(true);
  });

  it('skip the folders that hold only another folder, and keep every line', () => {
    const files = [f('src/main/java/a/One.java', 5), f('src/main/java/b/Two.java', 7), f('run.sh', 1)];
    expect(entriesAt(files).map((e) => [e.name, e.lines])).toEqual([['src/main/java', 12], ['run.sh', 1]]);
    expect(entriesAt(files, 'src/main/java').map((e) => e.name)).toEqual(['b/Two.java', 'a/One.java'].map((x) => x.split('/')[0]));
    const { shown, rest } = largest(Array.from({ length: 50 }, (_, i) => ({ path: `f${i}`, lines: 1, files: [f(`f${i}`, 1)] })), 40);
    expect([shown.length, rest.entries, rest.lines]).toEqual([39, 11, 11]);
  });
});

describe('ProjectMap', () => {
  it('opens a folder, and says of a file who would feel a mistake in it', async () => {
    api.projectMap = vi.fn().mockResolvedValue({ files: [f('src/a.js', 100), f('src/deep/b.js', 40, { risk: 90, changes: 2 }), f('main.js', 10, { tested: true })], left: 0, measured: false, days: 90 });
    render(<ProjectMap />);
    fireEvent.click(await screen.findByRole('button', { name: /^src: 140 lines, risk 33 out of 100/ }));
    fireEvent.click(screen.getByRole('button', { name: /^a\.js: 100 lines/ }));
    expect(await screen.findByText('A mistake here reaches 1 file')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tests' }));
    expect(screen.getByRole('button', { name: /^a\.js: 100 lines, no test/ })).toBeTruthy();
    expect(screen.getByText(/Nobody has measured the tests yet/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Recent changes' }));
    fireEvent.click(screen.getByRole('button', { name: 'The whole project' }));
    expect(screen.getByRole('button', { name: /^src: 140 lines, changed 2 times in 90 days/ })).toBeTruthy();
  });
});

describe('who uses whom', () => {
  const nodes = ['web', 'orders', 'money', 'mail'].map((id) => ({ id, files: 1 }));
  const edges = [['web', 'orders'], ['orders', 'money'], ['money', 'orders'], ['orders', 'mail']].map(([from, to]) => ({ from, to, count: 1 }));

  it('puts who calls above who is called, and a circle on one row', () => {
    expect(rowsOf(nodes, edges)).toEqual([['web'], ['money', 'orders'], ['mail']]);
    expect(rowsOf(nodes, []).flat()).toHaveLength(4);
    expect([...reach('mail', (id) => edges.filter((e) => e.to === id).map((e) => e.from))].sort()).toEqual(['money', 'orders', 'web']);
  });

  it('says what stops with a part, near and far', async () => {
    api.dependencyGraph = vi.fn().mockResolvedValue({ of: 'services', nodes, edges });
    const { container } = render(<Graph />);
    fireEvent.click(await screen.findByRole('button', { name: /^mail/ }));
    expect(container.textContent).toMatch(/these feel it at once: orders\./);
    expect(container.textContent).toMatch(/Through them, also: money, web\./);
    expect(container.textContent).toMatch(/To work it needs: nothing else in the project\./);
    expect(within(screen.getByRole('button', { name: /^web/ })).getByText('would stop too')).toBeTruthy();
  });
});

describe('ModelCompare', () => {
  it('calls best only what was judged enough times to say it', async () => {
    const model = (name, more) => ({ model: name, calls: 10, failed: 0, tokens: 1, msPerCall: 1000, tokensPerSecond: 10, costPerCall: null, quality: null, genres: [], ...more });
    api.compareModels = vi.fn().mockResolvedValue({ days: 30, currency: 'EUR', tasks: [{ purpose: 'implement', calls: 30, models: [
      model('lucky', { quality: { landed: 1, decided: 1, rate: 100 }, msPerCall: 9000 }), model('good', { quality: { landed: 8, decided: 10, rate: 80 } }), model('poor', { quality: { landed: 2, decided: 10, rate: 20 }, msPerCall: 5000 })] }] });
    render(<ModelCompare />);
    const row = async (name) => (await screen.findByRole('rowheader', { name })).closest('tr').textContent;
    expect(await row('lucky')).toMatch(/1 of 1, too few to say/);
    expect(await row('lucky')).not.toMatch(/best/);
    expect((await row('good')).match(/best/g)).toHaveLength(2);
    expect(await row('poor')).not.toMatch(/best/);
  });
});

describe('the same exercises for every model', () => {
  const exercises = [{ id: 'defect', title: 'Find and correct a defect', agent: 'quality' }, { id: 'tests', title: 'Write tests that notice errors', agent: 'tests' }];
  it('shows the marks, asks four models at most, and says how far it is', async () => {
    api.modelsBench = vi.fn().mockResolvedValue({ exercises, models: ['a', 'b', 'c', 'd', 'e'], running: null, board: [
      { model: 'a', installed: true, at: 1, average: 50, before: 40, runs: 2, ms: 61000, tokens: 1200, marks: [{ task: 'defect', mark: 100, note: '6 of 6 tests pass', ms: 1 }, { task: 'tests', mark: null, note: 'it wrote no test', ms: 1 }] }] });
    api.startBench = vi.fn().mockResolvedValue({});
    const { unmount } = render(<Bench />);
    const row = (await screen.findByRole('rowheader', { name: /^a/ })).closest('tr').textContent;
    expect(row).toMatch(/50it was 40.*1006 of 6 tests pass.*not judged/);
    const go = screen.getByRole('button', { name: 'Give them the exercises' });
    expect(go.disabled).toBe(true);
    for (const m of ['a', 'b', 'c', 'd']) fireEvent.click(screen.getByLabelText(m));
    expect(screen.getByLabelText('e').disabled).toBe(true);
    fireEvent.click(go);
    await waitFor(() => expect(api.startBench).toHaveBeenCalledWith(['a', 'b', 'c', 'd']));
    unmount();
    api.modelsBench = vi.fn().mockResolvedValue({ exercises, models: ['a'], running: { run: 1, models: ['a'], model: 'a', task: 'tests', done: 1, total: 2 }, board: [] });
    invalidateResource('models-bench');
    render(<Bench />);
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/a is doing: Write tests that notice errors · 1 of 2/));
  });

  it('two texts can be tried side by side, and a person can end it', async () => {
    const version = (v, more) => ({ version: v, systemPrompt: `text ${v}`, objective: 'o', by: 'isl', note: null, createdAt: 1, active: false, runs: 0, accepted: 0, rejected: 0, ...more });
    api.agentPrompts = vi.fn().mockResolvedValue({ versions: [version(2), version(1, { active: true })], trial: { since: 1, needed: 6, verdict: null, before: { version: 1, runs: 3, accepted: 1, rejected: 1 }, after: { version: 2, runs: 4, accepted: 2, rejected: 0 } } });
    api.endAgentTrial = vi.fn().mockResolvedValue({});
    render(<Instructions agent={{ id: 'ux', name: 'UX' }} />);
    const trial = await screen.findByRole('region', { name: 'Instructions being tried' });
    expect(trial.textContent).toMatch(/Accepted 2, refused 0, in 4 runs.*Accepted 1, refused 1, in 3 runs/);
    fireEvent.click(within(trial).getByRole('button', { name: 'Keep the new ones' }));
    await waitFor(() => expect(api.endAgentTrial).toHaveBeenCalledWith('ux', 'new'));
  });
});

describe('the managers and the projects', () => {
  it('shows how each manager has been, and opens it', async () => {
    api.managersHistory = vi.fn().mockResolvedValue({ days: 30, managers: [{ manager: 'Risk', spans: [{ from: 1, to: 2, status: 'alert' }], alertShare: 40, decisions: 1 }, { manager: 'Quality', spans: [], alertShare: null, decisions: 0 }] });
    const open = vi.fn();
    render(<OverTime onOpen={open} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Risk' }));
    expect(open).toHaveBeenCalledWith('Risk');
    expect(screen.getByRole('img', { name: /40% of the time/ })).toBeTruthy();
    expect(screen.queryByText('Quality')).toBeNull();
  });

  it('leaves out what is not known of a project instead of writing zero', () => {
    const { container, rerender } = render(<ProjectFigures f={{ started: true, working: false, health: null, healthBefore: null, runs: null, last: null, backlog: null, reviews: 2, questions: null, warnings: 0 }} />);
    expect(container.textContent).toMatch(/2 changes to review/);
    expect(container.textContent).not.toMatch(/Health|null|NaN|Still to do/);
    rerender(<ProjectFigures f={{ started: false }} />);
    expect(container.textContent).toMatch(/Never opened yet/);
  });
});
