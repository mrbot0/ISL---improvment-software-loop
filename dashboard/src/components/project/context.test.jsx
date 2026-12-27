import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { setLocale } from '../../i18n.js';
import { invalidateResource } from '../../hooks.js';
import italian from '../../i18n.it.js';

const api = vi.hoisted(() => ({}));
vi.mock('../../api.js', () => ({ api }));

import Context from '../../views/Context.jsx';
import { FINDING_KINDS } from './ContextFindings.jsx';

const now = Date.now();
const question = (id, text, extra = {}) => ({ id, ord: 0, question: text, answer: null, source: 'pending', rationale: null, updatedAt: now, ...extra });
const profile = { summary: 'A booking service', whatItIs: 'An app', stack: ['go'], docHighlights: [{ path: 'docs/a.md', why: 'How bookings work' }], updatedAt: 1 };
const status = (extra = {}) => ({ profile, questions: [question(1, 'Who uses it?')], documents: { total: 1, byType: { md: 1 }, stale: 0, failed: 0, chars: 10 }, codeStats: null, pending: 1, findings: [], ...extra });
const doc = { id: 5, relPath: 'docs/a.md', type: 'md', title: 'Bookings', size: 10, chars: 10, hash: 'h', mtime: 1, stale: false, error: null, indexedAt: now };
const finding = (id, extra = {}) => ({ id, relPath: 'docs/a.md', kind: 'stale', severity: 'medium', message: `problem ${id}`, detail: 'src/gone.js', resolved: false, createdAt: now, ...extra });

const toast = vi.fn();
const show = (props = {}) => render(<Context toast={toast} {...props} />);
const refresh = () => act(async () => { invalidateResource('context:*'); });

beforeEach(() => {
  setLocale('en');
  vi.clearAllMocks();
  Object.assign(api, {
    context: vi.fn().mockResolvedValue(status()),
    contextDocuments: vi.fn().mockResolvedValue([doc]),
    contextDocument: vi.fn().mockResolvedValue({ ...doc, text: 'A booking is confirmed when it is paid.' }),
    contextFindings: vi.fn().mockResolvedValue([finding(1), finding(2, { resolved: true })]),
    contextSituation: vi.fn().mockResolvedValue({ snapshot: { activeIteration: null, runningTasks: [], recentlyLanded: [], backlog: { functions: 2, features: 1 }, contextFindings: 1, contextReady: true }, areas: [] }),
    glossary: vi.fn().mockResolvedValue({ words: [], missing: [] }),
    knowledge: vi.fn().mockResolvedValue({ query: '', results: [], stats: { documents: 3, byKind: {}, avgTokens: 1, embedModel: null, embedded: 0, building: false, buildProgress: null } }),
    contextBuild: vi.fn().mockResolvedValue({ started: true }),
    contextIngest: vi.fn().mockResolvedValue({ started: true }),
    contextVerify: vi.fn().mockResolvedValue({ started: true }),
    answerQuestion: vi.fn().mockResolvedValue({ pending: 0 }),
    resolveFinding: vi.fn().mockResolvedValue({ ok: true }),
  });
});
afterEach(() => { cleanup(); vi.useRealTimers(); invalidateResource('*'); });

const field = () => screen.findByLabelText('Your answer: Who uses it?');

describe('answering a question', () => {
  it('keeps the text and the focus when a build replaces the questions with new rows', async () => {
    show();
    const box = await field();
    box.focus();
    fireEvent.change(box, { target: { value: 'Hotel own' } });
    api.context.mockResolvedValue(status({ questions: [question(8, 'Another one?'), question(9, 'who uses  it?')] }));
    await refresh();
    expect(await screen.findByText('Another one?')).toBeTruthy();
    const after = screen.getByDisplayValue('Hotel own');
    expect(after).toBe(box);
    expect(document.activeElement).toBe(box);

    fireEvent.click(within(after.closest('form')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.answerQuestion).toHaveBeenCalledWith(9, 'Hotel own'));
  });

  it('keeps the text even when ISL stops asking', async () => {
    show();
    fireEvent.change(await field(), { target: { value: 'Hotel owners' } });
    api.context.mockResolvedValue(status({ questions: [] }));
    await refresh();
    expect(await screen.findByText(/no longer asks this/)).toBeTruthy();
    expect(screen.getByDisplayValue('Hotel owners')).toBeTruthy();
  });

  it('keeps the text when the server refuses it', async () => {
    api.answerQuestion.mockRejectedValue(new Error('not allowed'));
    show();
    fireEvent.change(await field(), { target: { value: 'Hotel owners' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('not allowed', { type: 'error' }));
    expect(screen.getByDisplayValue('Hotel owners')).toBeTruthy();
  });

  it('shows the answer once it is stored, and lets it be changed', async () => {
    show();
    fireEvent.change(await field(), { target: { value: 'Hotels' } });
    api.context.mockResolvedValue(status({ questions: [question(1, 'Who uses it?', { answer: 'Hotels', source: 'user' })] }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Change the answer: Who uses it?' }));
    expect(screen.getByDisplayValue('Hotels')).toBeTruthy();
  });
});

describe('a build', () => {
  it('is watched closely only until it has written its result', async () => {
    vi.useFakeTimers();
    show();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    expect(api.context).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Rebuild the context' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(screen.getByText(/ISL is reading the project/)).toBeTruthy();
    const before = api.context.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(10_100); });
    expect(api.context.mock.calls.length).toBe(before + 2);

    api.context.mockResolvedValue(status({ profile: { ...profile, updatedAt: 2 } }));
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    expect(screen.queryByText(/ISL is reading the project/)).toBeNull();
    const done = api.context.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(api.context.mock.calls.length).toBe(done);
  });

  it('is over when its event arrives, even if nothing could be written', async () => {
    const { rerender } = show({ events: [{ type: 'context.built', ts: 10 }] });
    fireEvent.click(await screen.findByRole('button', { name: 'Rebuild the context' }));
    expect(await screen.findByText(/ISL is reading the project/)).toBeTruthy();
    rerender(<Context toast={toast} events={[{ type: 'context.built', ts: 10 }, { type: 'context.built', ts: 11 }]} />);
    await waitFor(() => expect(screen.queryByText(/ISL is reading the project/)).toBeNull());
  });
});

describe('the documents', () => {
  it('open on what ISL read in them', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: /^docs\/a\.md/ }));
    const panel = await screen.findByRole('dialog', { name: 'Bookings' });
    expect(within(panel).getByText('How bookings work')).toBeTruthy();
    expect(within(panel).getByText('A booking is confirmed when it is paid.')).toBeTruthy();
    expect(within(panel).getByText('problem 1')).toBeTruthy();
    fireEvent.keyDown(panel, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('say so when there is no text to read', async () => {
    api.contextDocument.mockResolvedValue({ ...doc, error: 'encrypted file', text: '' });
    show();
    fireEvent.click(await screen.findByRole('button', { name: /^docs\/a\.md/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('encrypted file');
  });

  it('list the open problems, each with what to do about it', async () => {
    show();
    expect(await screen.findByText('problem 1')).toBeTruthy();
    expect(screen.queryByText('problem 2')).toBeNull();
    expect(screen.getByText(/names files that are gone/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Mark as done: problem 1' }));
    await waitFor(() => expect(api.resolveFinding).toHaveBeenCalledWith(1));
  });
});

it('says every kind of problem in Italian', () => {
  for (const { label, todo } of Object.values(FINDING_KINDS)) {
    expect(italian[label], label).toBeTruthy();
    expect(italian[todo], todo).toBeTruthy();
  }
});

it('has no blockers for a keyboard or a screen reader', async () => {
  const { container } = show();
  fireEvent.click(await screen.findByRole('button', { name: /^docs\/a\.md/ }));
  await screen.findByText('A booking is confirmed when it is paid.');
  expect(await axe(container, { rules: { 'color-contrast': { enabled: false } } })).toHaveNoViolations();
});
