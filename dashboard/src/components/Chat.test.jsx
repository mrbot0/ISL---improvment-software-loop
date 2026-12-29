import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const { api, chatStream } = vi.hoisted(() => ({ api: {}, chatStream: vi.fn() }));
vi.mock('../api.js', () => ({ api, chatStream }));

import { ToastProvider } from './Toast.jsx';
import Chat, { SUGGESTIONS } from './Chat.jsx';
import { setLocale } from '../i18n.js';
import { invalidateResource } from '../hooks.js';

beforeEach(() => {
  act(() => setLocale('en'));
  for (const k of Object.keys(api)) delete api[k];
  Object.assign(api, { chatThreads: vi.fn().mockResolvedValue([]) });
  invalidateResource('*');
  chatStream.mockReset().mockImplementation(async function* answer() {
    yield { type: 'start', thread: 5, message: 50 };
    yield { type: 'tool', name: 'run_agent', args: { id: 'tester' } };
    yield { type: 'token', text: 'Done' };
    yield { type: 'done', id: 51, thread: 5, content: 'Done.', tools: [], cards: [] };
  });
});

describe('Alfred', () => {
  it('starts with three questions, and asks the chosen one', async () => {
    const changed = vi.fn();
    render(<Chat onStateChange={changed} />);
    expect(SUGGESTIONS).toHaveLength(3);
    SUGGESTIONS.forEach((q) => expect(screen.getByRole('button', { name: q })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: SUGGESTIONS[0] }));
    expect(await screen.findByText('Done.')).toBeTruthy();
    expect(chatStream.mock.calls[0][0]).toBe(SUGGESTIONS[0]);
    // A tool that changes something makes the rest of the dashboard reload.
    expect(changed).toHaveBeenCalled();
  });

  it('asks in the language of the person', async () => {
    act(() => setLocale('it'));
    render(<Chat />);
    fireEvent.click(screen.getByRole('button', { name: 'Che cosa aspetta una mia decisione?' }));
    await waitFor(() => expect(chatStream.mock.calls[0]?.[0]).toBe('Che cosa aspetta una mia decisione?'));
  });

  it('says in the language of the person that there is no model to answer', async () => {
    act(() => setLocale('it'));
    chatStream.mockImplementation(async function* answer() { yield { type: 'error', error: 'The model gone:36b is not installed, and there is no other to use: install one from the Models page' }; });
    render(<Chat />);
    fireEvent.click(screen.getByRole('button', { name: 'Che cosa aspetta una mia decisione?' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/gone:36b non è installato/);
  });

  it('sends with Enter, and keeps Shift+Enter for a new line', async () => {
    render(<Chat />);
    const box = screen.getByLabelText('Message for Alfred');
    fireEvent.change(box, { target: { value: 'hello' } });
    fireEvent.keyDown(box, { key: 'Enter', shiftKey: true });
    expect(chatStream).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(chatStream).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Done.')).toBeTruthy();
  });

  it('goes on with the last conversation, and keeps them apart', async () => {
    const list = [{ id: 9, title: 'Everybody', shared: true, messages: 3, updatedAt: 9 }, { id: 5, title: 'About apples', messages: 2, updatedAt: 8 }, { id: 4, title: 'About pears', messages: 1, updatedAt: 7 }];
    api.chatThreads = vi.fn(async (q = '') => list.filter((t) => t.title.toLowerCase().includes(q)));
    api.chatThread = vi.fn(async (id) => ({ ...list.find((t) => t.id === id), messages: [{ id: id * 10, role: 'user', content: `said in ${id}` }] }));
    api.deleteChat = vi.fn(async () => ({ deleted: 1, undo: 't' }));
    render(<ToastProvider><Chat /></ToastProvider>);
    expect(await screen.findByText('said in 5')).toBeTruthy(); // not the shared one, though it is newer
    fireEvent.click(screen.getByRole('button', { name: 'Your conversations' }));
    fireEvent.change(await screen.findByLabelText('Search in the conversations'), { target: { value: 'pears' } });
    await waitFor(() => expect(screen.queryByRole('button', { name: /^About apples/ })).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: /^About pears/ }));
    expect(await screen.findByText('said in 4')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Message for Alfred'), { target: { value: 'and now?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(chatStream.mock.calls[0][1]).toMatchObject({ thread: 4 }));
    await screen.findByText('Done.');
    fireEvent.click(screen.getByRole('button', { name: 'New conversation' }));
    expect(screen.queryByText('said in 4')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: SUGGESTIONS[1] }));
    await waitFor(() => expect(chatStream.mock.calls[1][1].thread).toBeUndefined());
    await screen.findByText('Done.');
  });

  it('says a message again, corrected, in the place of the first one', async () => {
    render(<Chat />);
    fireEvent.click(screen.getByRole('button', { name: SUGGESTIONS[0] }));
    await screen.findByText('Done.');
    fireEvent.click(screen.getByRole('button', { name: 'Correct' }));
    fireEvent.change(screen.getByLabelText('Correct the message'), { target: { value: 'better words' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Send' })[0]);
    await waitFor(() => expect(chatStream).toHaveBeenCalledTimes(2));
    expect(chatStream.mock.calls[1]).toEqual(['better words', expect.objectContaining({ thread: 5, instead: 50 })]);
    await screen.findByText('Done.');
    expect(screen.getAllByText(SUGGESTIONS[0])).toHaveLength(1); // the title of the conversation; what was said is gone
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(chatStream.mock.calls[2]?.[0]).toBe('better words'));
    await screen.findByText('Done.');
  });

  it('can be asked again when no answer came', async () => {
    chatStream.mockImplementationOnce(async function* broken() { yield { type: 'start', thread: 5, message: 50 }; yield { type: 'error', error: 'the model does not answer' }; });
    render(<Chat />);
    fireEvent.click(screen.getByRole('button', { name: SUGGESTIONS[0] }));
    expect((await screen.findByRole('alert')).textContent).toBe('the model does not answer');
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Done.')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('knows what is open on the page, unless it is told to leave it out', async () => {
    const view = { page: 'iterations', run: 206 };
    render(<Chat view={view} />);
    fireEvent.click(screen.getByRole('button', { name: /^Explain this run/ }));
    await screen.findByText('Done.');
    expect(chatStream.mock.calls[0][1].view).toEqual(view);
    fireEvent.click(screen.getByRole('button', { name: 'Leave it out' }));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(chatStream.mock.calls[1]?.[1].view).toEqual({ page: 'iterations' }));
    await screen.findByText('Done.');
  });

  it('opens and approves from the answer the proposal it names, when its checks passed', async () => {
    const cards = [{ kind: 'proposal', id: 7, title: 'Faster search', status: 'verified', agent: 'tests', files: 2 }, { kind: 'proposal', id: 8, title: 'Riskier', status: 'failed' }, { kind: 'run', id: 3, title: 'The night one', status: 'committed', score: 81 }];
    chatStream.mockImplementation(async function* answer() { yield { type: 'start', thread: 5, message: 50 }; yield { type: 'done', id: 51, thread: 5, content: 'See #7, #8 and #3.', tools: [], cards }; });
    api.approve = vi.fn().mockRejectedValueOnce(new Error('it no longer applies')).mockResolvedValue({});
    const [opened, changed] = [vi.fn(), vi.fn()];
    render(<Chat onOpen={opened} onStateChange={changed} />);
    fireEvent.click(screen.getByRole('button', { name: SUGGESTIONS[0] }));
    const card = await screen.findByRole('article', { name: '#7 Faster search' });
    expect(within(screen.getByRole('article', { name: '#8 Riskier' })).queryByRole('button', { name: 'Approve' })).toBeNull();
    fireEvent.click(within(card).getByRole('button', { name: 'Approve' }));
    expect((await within(card).findByRole('alert')).textContent).toBe('it no longer applies');
    fireEvent.click(within(card).getByRole('button', { name: 'Approve' }));
    expect(await within(card).findByText('landed')).toBeTruthy();
    expect(changed).toHaveBeenCalled();
    expect(within(card).queryByRole('button', { name: 'Approve' })).toBeNull();
    fireEvent.click(within(screen.getByRole('article', { name: '#3 The night one' })).getByRole('button', { name: 'Open' }));
    expect(opened).toHaveBeenCalledWith(cards[2]);
  });
});
