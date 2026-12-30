import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { mockApi } from '../../test/fixtures.js';

const toast = vi.hoisted(() => vi.fn());
const MODELS = {
  detected: { detectedAt: 1, providers: { ollama: { ok: true, count: 2 } }, models: [{ id: 'small:4b', chat: true }, { id: 'big:27b', chat: true }], chatModels: ['small:4b', 'big:27b'], embedModels: [] },
  config: { default: null, chat: null, embed: null, roles: { plan: 'small:4b' } },
  effective: { default: { model: 'big:27b', from: 'env' }, chat: {}, embed: {}, roles: {} },
};
const setModelConfig = vi.hoisted(() => vi.fn());
vi.mock('../../api.js', () => {
  const rest = mockApi();
  return { api: new Proxy({}, { get: (_t, name) => (name === 'models' ? () => Promise.resolve(MODELS) : name === 'setModelConfig' ? setModelConfig : rest[name]) }) };
});
vi.mock('../Toast.jsx', () => ({ useToast: () => toast }));
const { default: Settings } = await import('../../views/Settings.jsx');

const controller = (over = {}) => ({ intervalSeconds: 60, workBranch: 'agents/auto-improve', todayCount: 1, parallel: { maxTasks: 2 }, batch: { improvements: 3, features: 2 }, fleet: { pending: 0, maxPending: 25 }, ...over });
const kpi = { 'weight.review': 0.2, 'weight.security': 0.2, 'weight.regression': 0.3, 'weight.test': 0.15, 'weight.workbench': 0.15, rollback_threshold: 60, review_floor: 70, max_parallel_tasks: 2 };
const page = (over = {}, actions) => <Settings iteration={{ controller: controller(over), kpi }} actions={actions} theme="dark" setTheme={() => {}} toast={toast} />;
const group = (name) => screen.getByRole('region', { name });
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

let actions;
beforeEach(() => { toast.mockClear(); actions = { setControl: vi.fn().mockResolvedValue({}), setKpi: vi.fn().mockResolvedValue({}), settings: vi.fn().mockResolvedValue({}) }; });

describe('Settings', () => {
  it('saves only the fields that were changed, as numbers', async () => {
    render(page({}, actions));
    type('Improvements per run', '5');
    fireEvent.click(within(group('Pace and size of the work')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(actions.setControl).toHaveBeenCalledWith({ improvements: 5 }));
    expect(actions.setKpi).not.toHaveBeenCalled();
  });

  it('keeps what is not saved in one group while another is saved', async () => {
    render(page({}, actions));
    type('Seconds between two runs', '90');
    type('Lowest total score', '65');
    fireEvent.click(within(group('How a run is judged')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(actions.setKpi).toHaveBeenCalledWith({ rollback_threshold: 65 }));
    expect(screen.getByLabelText('Seconds between two runs')).toHaveValue(90);
    expect(within(screen.getByRole('navigation')).getAllByText(/not saved/)).toHaveLength(1);
  });

  it('follows a value changed somewhere else, except where somebody is typing', () => {
    const { rerender } = render(page({}, actions));
    type('Seconds between two runs', '90');
    rerender(page({ intervalSeconds: 120, batch: { improvements: 7, features: 2 } }, actions));
    expect(screen.getByLabelText('Seconds between two runs')).toHaveValue(90);
    expect(screen.getByLabelText('Improvements per run')).toHaveValue(7);
  });

  it('keeps the change and says why when saving is refused', async () => {
    actions.setControl.mockRejectedValue(new Error('not allowed'));
    render(page({}, actions));
    type('Seconds between two runs', '90');
    fireEvent.click(within(group('Pace and size of the work')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('not allowed', { type: 'error' }));
    expect(screen.getByLabelText('Seconds between two runs')).toHaveValue(90);
  });

  it('can undo what was not saved', () => {
    render(page({}, actions));
    type('Seconds between two runs', '90');
    fireEvent.click(screen.getByRole('button', { name: 'Undo the edits' }));
    expect(screen.getByLabelText('Seconds between two runs')).toHaveValue(60);
  });

  it('shows all five checks, and their shares make the whole score', () => {
    render(page({}, actions));
    const shares = screen.getAllByRole('slider').map((s) => parseInt(s.getAttribute('aria-valuetext'), 10));
    expect(shares).toHaveLength(5);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(100);
  });

  it('says which model really works: the one in the place of what is not installed, and the strongest when nobody chose', async () => {
    const before = MODELS.effective;
    MODELS.effective = { default: { model: 'big:27b', from: 'installed' }, chat: { model: 'big:27b', from: 'setting', missing: 'gone:36b' }, embed: { model: '', from: 'default', missing: 'words:1b' }, roles: {} };
    try {
      render(page({}, actions));
      expect(await screen.findByText(/In use: big:27b, the strongest one installed/)).toBeTruthy();
      expect(screen.getByText(/In use: big:27b, because gone:36b is not installed/)).toBeTruthy();
      expect(screen.getByText(/In use: none\. words:1b is not installed/)).toBeTruthy();
    } finally { MODELS.effective = before; }
  });

  it('changes the model of one step without touching the others', async () => {
    setModelConfig.mockResolvedValue({});
    render(page({}, actions));
    fireEvent.change(await screen.findByLabelText('Implement'), { target: { value: 'big:27b' } });
    fireEvent.click(within(group('Models')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(setModelConfig).toHaveBeenCalledWith({ roles: { implement: 'big:27b' } }));
  });

  it('shows where approved proposals go today, and sends only another choice', async () => {
    render(page({ fleet: { pending: 0, maxPending: 25, applyMode: 'direct' } }, actions));
    const place = screen.getByLabelText('Where an approved proposal goes');
    expect(place).toHaveValue('direct');
    expect(within(place).queryByText('Leave it as it is')).toBeNull();
    fireEvent.change(place, { target: { value: 'branch' } });
    fireEvent.click(within(group('Proposals of single agents')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(actions.settings).toHaveBeenCalledWith({ applyMode: 'branch' }));
  });

  it('never sends a place for the proposals that nobody chose', async () => {
    render(page({}, actions));
    type('Proposals before a warning', '30');
    fireEvent.click(within(group('Proposals of single agents')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(actions.settings).toHaveBeenCalledWith({ maxPending: 30 }));
  });
});
