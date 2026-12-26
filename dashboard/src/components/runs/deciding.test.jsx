import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const api = vi.hoisted(() => ({}));
vi.mock('../../api.js', () => ({ api }));

import DiffViewer from '../DiffViewer.jsx';
import ProposalList from '../ProposalList.jsx';
import ReviewInbox from '../ReviewInbox.jsx';
import { ToastProvider, useToast } from '../Toast.jsx';
import { sideBySide, splitFiles } from '../code.js';
import { forgetComments, useLineComments } from '../lineComments.js';
import { invalidateResource } from '../../hooks.js';

const diff = ['diff --git a/src/a.js b/src/a.js', '--- a/src/a.js', '+++ b/src/a.js', '@@ -10,3 +10,4 @@', ' keep();', '-old();', '+fresh();', '+more();', ' end();'].join('\n');
const p = (id, more) => ({ id, agentId: 'tests', title: `Proposal ${id}`, status: 'verified', severity: 'low', additions: 1, deletions: 0, paths: ['a'], createdAt: Date.now(), ...more });

beforeEach(() => {
  for (const k of Object.keys(api)) delete api[k];
  Object.assign(api, { blastRadius: vi.fn(async () => null), addFeature: vi.fn(async () => ({ id: 1 })), iteration: vi.fn(async (id) => ({ id, diff })) });
  forgetComments();
  invalidateResource('*');
  localStorage.clear();
});

describe('deciding several proposals', () => {
  it('approves only those that passed, one after the other, and says which were refused', async () => {
    const order = [];
    api.approve = vi.fn(async (id) => { order.push(id); if (id === 3) throw new Error('it no longer applies'); });
    render(<ToastProvider><ProposalList proposals={[p(1), p(2, { status: 'failed' }), p(3)]} onOpen={() => {}} /></ToastProvider>);
    for (const n of [1, 2, 3]) fireEvent.click(screen.getByRole('checkbox', { name: `Choose Proposal ${n}` }));
    expect(screen.getByRole('button', { name: 'Reject 3' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Approve 2' }));
    const dialog = screen.getByRole('dialog', { name: 'Approve 2 proposals?' });
    expect(dialog.textContent).not.toContain('Proposal 2');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText('1 proposal approved')).toBeTruthy();
    expect((await screen.findByRole('alert')).textContent).toContain('#3: it no longer applies');
    expect(order).toEqual([3, 1]); // the order of the list: the newest first
  });
});

describe('from the keyboard', () => {
  it('J and K move, A reaches the button without pressing it, and typing is left alone', async () => {
    api.decideReview = vi.fn();
    const items = [1, 2].map((id) => ({ id, status: 'pending', risk: 'low', title: `Change ${id}`, createdAt: Date.now(), reasons: [], iterationId: null }));
    render(<ToastProvider><ReviewInbox items={items} user={{ email: 'me@test' }} /></ToastProvider>);
    fireEvent.keyDown(document.body, { key: 'j' });
    expect(screen.getByRole('heading', { name: 'Change 2' })).toBeTruthy();
    fireEvent.keyDown(document.body, { key: 'k' });
    expect(screen.getByRole('heading', { name: 'Change 1' })).toBeTruthy();
    fireEvent.keyDown(document.body, { key: 'a' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Approve' }));
    expect(api.decideReview).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'j' });
    expect(screen.getByRole('heading', { name: 'Change 1' })).toBeTruthy();
  });
});

describe('comments next to the code', () => {
  const Commented = () => <DiffViewer diff={diff} showBlast={false} comments={useLineComments('x')} />;

  it('are written on a line, or by its number for who has no mouse', () => {
    render(<Commented />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Comment on line 11' }).at(-1));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'use the helper' } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter', ctrlKey: true });
    expect(screen.getByText('use the helper')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Comment' }));
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Line' }), { target: { value: '99' } });
    expect(screen.getByRole('alert').textContent).toBe('This line is not part of the change.');
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Line' }), { target: { value: '12' } });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'and why this?' } });
    fireEvent.submit(screen.getByRole('textbox').closest('form'));
    expect(screen.getByText('and why this?')).toBeTruthy();
  });

  it('are the reason of a refusal, and work to do after an approval', async () => {
    const items = [1, 2].map((id) => ({ id, status: 'pending', risk: 'low', title: `Change ${id}`, createdAt: Date.now(), reasons: [], iterationId: 7 }));
    api.decideReview = vi.fn(async () => ({ status: 'approved' }));
    render(<ToastProvider><ReviewInbox items={items} user={{ email: 'me@test' }} /></ToastProvider>);
    const write = async (text) => {
      fireEvent.click((await screen.findAllByRole('button', { name: 'Comment on line 11' })).at(-1));
      fireEvent.change(screen.getByPlaceholderText('What should be different here?'), { target: { value: text } });
      fireEvent.submit(screen.getByPlaceholderText('What should be different here?').closest('form'));
    };
    await write('use the helper');
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(api.decideReview).toHaveBeenCalledWith(1, 'reject', '- src/a.js, line 11 (`fresh();`): use the helper'));
    await screen.findByRole('heading', { name: 'Change 2' });
    await write('add a test');
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(api.addFeature).toHaveBeenCalledWith(expect.objectContaining({ title: 'Change 2: add a test', description: expect.stringContaining('src/a.js, line 11') })));
    expect(api.decideReview).toHaveBeenLastCalledWith(2, 'approve');
  });
});

describe('before and after', () => {
  it('puts each removed line next to the one that took its place', () => {
    const rows = sideBySide(splitFiles(diff)[0].lines).filter((r) => !r.whole).map((r) => [r.left?.text ?? null, r.right?.text ?? null]);
    expect(rows).toEqual([[' keep();', ' keep();'], ['-old();', '+fresh();'], [null, '+more();'], [' end();', ' end();']]);
  });

  it('is remembered, and loses no line', () => {
    const { unmount, container } = render(<DiffViewer diff={diff} showBlast={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Side by side' }));
    for (const text of ['old();', 'fresh();', 'more();']) expect(container.textContent).toContain(text);
    expect([...container.querySelectorAll('.diff-line')].map((d) => d.dataset.n)).toEqual(['10', '10', '11', '11', '12', '12', '13']);
    unmount();
    render(<DiffViewer diff={diff} showBlast={false} />);
    expect(screen.getByRole('button', { name: 'Side by side' }).getAttribute('aria-pressed')).toBe('true');
  });
});

describe('the way back in a message', () => {
  function Ask({ undo }) { const toast = useToast(); return <button type="button" onClick={() => toast('Deleted', { undo })}>go</button>; }

  it('undoes once, stays while somebody is on it, and says when it is too late', async () => {
    vi.useFakeTimers();
    try {
      const undo = vi.fn(async () => { throw Object.assign(new Error('x'), { status: 410 }); });
      render(<ToastProvider><Ask undo={undo} /></ToastProvider>);
      fireEvent.click(screen.getByRole('button', { name: 'go' }));
      fireEvent.mouseEnter(screen.getByRole('status'));
      act(() => { vi.advanceTimersByTime(60_000); });
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Undo' })); });
      expect(undo).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('alert').textContent).toBe('It can no longer be undone');
    } finally { vi.useRealTimers(); }
  });
});
