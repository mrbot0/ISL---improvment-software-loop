import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

const { api, chatStream } = vi.hoisted(() => ({ api: {}, chatStream: vi.fn() }));
vi.mock('../api.js', () => ({ api, chatStream }));

import Chat, { SUGGESTIONS } from './Chat.jsx';
import { setLocale } from '../i18n.js';

beforeEach(() => {
  act(() => setLocale('en'));
  Object.assign(api, { messages: vi.fn().mockResolvedValue([]), clearMessages: vi.fn().mockResolvedValue({ ok: true }) });
  chatStream.mockReset().mockImplementation(async function* answer() {
    yield { type: 'tool', name: 'run_agent', args: { id: 'tester' } };
    yield { type: 'token', text: 'Done' };
    yield { type: 'done', content: 'Done.', tools: [] };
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
});
