import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { invalidateResource } from '../../hooks.js';
import { setLocale } from '../../i18n.js';
import { API_SHAPES } from '../../test/shapes.js';

const api = vi.hoisted(() => ({}));
vi.mock('../../api.js', () => ({ api }));
import Research from '../../views/Research.jsx';

const DESK = API_SHAPES.researchDesk;
const toast = vi.fn();
const go = vi.fn();
const show = (desk = DESK, capabilities = null) => {
  api.researchDesk = vi.fn().mockResolvedValue(desk);
  if (capabilities) api.roles = vi.fn().mockResolvedValue({ ...API_SHAPES.roles, you: { ...API_SHAPES.roles.you, capabilities } });
  return render(<Research agents={[{ id: 'services', name: 'Services engineer' }]} toast={toast} onNavigate={go} />);
};

beforeEach(() => {
  vi.clearAllMocks();
  setLocale('en');
  for (const [name, value] of Object.entries(API_SHAPES)) api[name] = vi.fn().mockResolvedValue(value);
  for (const name of ['addFeature', 'undo', 'setResearchDesk', 'stopResearch']) api[name] = vi.fn().mockResolvedValue({ ok: true });
  act(() => invalidateResource('*'));
});

describe('online research', () => {
  it('says who is free, who is looking for what, and where each answer comes from', async () => {
    const { container } = show();
    const who = await screen.findByRole('list', { name: 'Who looks online' });
    expect(within(who).getByText('free · questions answered 4')).toBeTruthy();
    expect(within(who).getByText('reading the pages')).toBeTruthy();
    expect(screen.getByText('asked by Services engineer in run 4')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Where it comes from: Does the client retry a request that timed out?' }));
    expect(screen.getByText(/no longer retries a request/)).toBeTruthy();
    expect(screen.getAllByRole('link').map((a) => [a.href, a.rel])).toEqual([['https://lib.example/4', 'noopener noreferrer'], ['https://forum.example/1', 'noopener noreferrer']]);
    expect(screen.getByText('Why it was changed')).toBeTruthy();
    expect(screen.getByText('2 statements were left out: no page says them.')).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);
  });

  it('asks one of them, all of them, or the most suited, and keeps the text when it is refused', async () => {
    show();
    api.askOnline = vi.fn().mockRejectedValueOnce(new Error('Too many')).mockResolvedValueOnce({ asked: [{ id: 5, known: false }] });
    fireEvent.click(await screen.findByRole('button', { name: 'Ask a question' }));
    const form = screen.getByRole('form', { name: 'Ask a question' });
    const send = within(form).getByRole('button', { name: 'Ask' });
    fireEvent.change(within(form).getByLabelText('What do you want to know?'), { target: { value: 'Too short' } });
    expect(send.disabled).toBe(true);
    fireEvent.change(within(form).getByLabelText('What do you want to know?'), { target: { value: ' Which queue keeps the order? ' } });
    fireEvent.change(within(form).getByLabelText('Who looks'), { target: { value: 'all' } });
    fireEvent.click(within(form).getByRole('button', { name: 'A thorough study' }));
    fireEvent.click(send);
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Too many', { type: 'error' }));
    expect(api.askOnline).toHaveBeenCalledWith({ question: 'Which queue keeps the order?', why: null, depth: 'deep', again: false, everybody: true });
    fireEvent.change(within(form).getByLabelText('Who looks'), { target: { value: 'docs-researcher' } });
    fireEvent.click(send);
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Ask a question' })).toBeNull());
    expect(api.askOnline.mock.calls[1][0]).toMatchObject({ to: 'docs-researcher' });
    expect(toast).toHaveBeenLastCalledWith('The question was taken: the answer arrives here', { type: 'success' });
  });

  it('stops, asks again, deletes with a way back, and turns an answer into work', async () => {
    show();
    api.deleteResearch = vi.fn().mockResolvedValue({ deleted: 1, undo: 'tok' });
    const q = 'Does the client retry a request that timed out?';
    fireEvent.click(await screen.findByRole('button', { name: 'Stop looking for: Which queue keeps the order?' }));
    await waitFor(() => expect(api.stopResearch).toHaveBeenCalledWith(3));
    await waitFor(() => expect(screen.getByRole('button', { name: `Add to the backlog: ${q}` }).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: `Add to the backlog: ${q}` }));
    await waitFor(() => expect(api.addFeature).toHaveBeenCalledWith({ title: q, description: 'Not since version 4.\nVersion 4 does not retry. (https://lib.example/4)', area: null, priority: 60 }));
    await waitFor(() => expect(screen.getByRole('button', { name: `Delete: ${q}` }).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: `Delete: ${q}` }));
    await waitFor(() => expect(api.deleteResearch).toHaveBeenCalledWith(2));
    await waitFor(() => expect(toast.mock.calls.at(-1)[1].undo).toBeTypeOf('function'));
    await act(async () => { await toast.mock.calls.at(-1)[1].undo(); });
    expect(api.undo).toHaveBeenCalledWith('tok');
    fireEvent.click(screen.getByRole('button', { name: `Ask again: ${q}` }));
    expect(screen.getByLabelText('What do you want to know?').value).toBe(q);
  });

  it('offers nothing to who may only read, and says why nobody can look', async () => {
    show({ ...DESK, closed: 'searching the web is switched off in the rules of this project' }, ['project.read', 'code.read']);
    await screen.findByText(/Nobody can look online: searching the web is switched off/);
    await waitFor(() => expect(screen.queryByRole('switch')).toBeNull());
    expect(screen.queryByRole('button', { name: /Ask|Stop|Delete|backlog/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open the rules' }));
    expect(go).toHaveBeenCalledWith('governance');
  });

  it('closes the desk to the other agents', async () => {
    show();
    const s = await screen.findByRole('switch', { name: 'The other agents can ask them' });
    fireEvent.click(s);
    await waitFor(() => expect(api.setResearchDesk).toHaveBeenCalledWith({ agentsMayAsk: false }));
  });
});
