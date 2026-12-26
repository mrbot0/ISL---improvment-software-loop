import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { setLocale } from '../../i18n.js';
import { invalidateResource } from '../../hooks.js';

const api = vi.hoisted(() => ({}));
vi.mock('../../api.js', () => ({ api }));

import Explorer from '../../views/Explorer.jsx';
import CodeEditor from '../CodeEditor.jsx';

const DIFF = 'diff --git a/a.py b/a.py\n--- a/a.py\n+++ b/a.py\n@@ -1 +1 @@\n-one\n+two\n';
const file = (path, content, extra = {}) => ({ path, ref: 'main', content, editable: true, exists: true, ...extra });
const toast = vi.fn();
const show = () => render(<Explorer proposals={[]} onOpenProposal={vi.fn()} toast={toast} />);
const text = (path) => screen.findByLabelText(`Text of ${path}`);
const inTree = async (name) => fireEvent.click(await screen.findByRole('button', { name }));
let disk;

beforeEach(() => {
  setLocale('en');
  vi.clearAllMocks();
  disk = { 'a.py': 'two', 'b.py': 'bee' };
  Object.assign(api, {
    projects: vi.fn().mockResolvedValue({ list: [], active: { id: 'shop' }, access: null }),
    filesStatus: vi.fn().mockResolvedValue({ branch: 'trunk', workBranch: 'agents/x', workAhead: 1, modified: [{ code: 'M', path: 'a.py' }, { code: 'D', path: 'gone.py' }] }),
    filesTree: vi.fn((path, ref) => Promise.resolve({ path, ref, entries: [{ name: 'a.py', type: 'file', path: 'a.py' }, { name: 'b.py', type: 'file', path: 'b.py' }] })),
    fileRead: vi.fn((path) => Promise.resolve(path in disk ? file(path, disk[path]) : file(path, '', { exists: false }))),
    fileWrite: vi.fn((path, content) => { disk[path] = content; return Promise.resolve({ ok: true, path, bytes: content.length }); }),
    fileDiff: vi.fn((path) => Promise.resolve({ path, diff: DIFF })),
    blastRadius: vi.fn().mockResolvedValue({}),
  });
});
afterEach(() => { cleanup(); invalidateResource('*'); });

describe('a changed file', () => {
  it('opens on what changed, and from there on its text', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: /a\.py\s*changed/ }));
    await waitFor(() => expect(api.fileDiff).toHaveBeenCalledWith('a.py'));
    expect(await screen.findByText(/@@ -1 \+1 @@/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'The file' }));
    expect((await text('a.py')).value).toBe('two');
  });

  it('says so when there is no difference to show', async () => {
    api.fileDiff.mockResolvedValue({ path: 'a.py', diff: '' });
    show();
    fireEvent.click(await screen.findByRole('button', { name: /a\.py\s*changed/ }));
    expect(await screen.findByText('No difference to show')).toBeTruthy();
  });

  it('that was deleted cannot be edited back by accident', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: /gone\.py\s*deleted/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'The file' }));
    expect(await screen.findByText('This file is not here any more.')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});

describe('editing', () => {
  it('never writes the text of one file into another', async () => {
    show();
    await inTree('a.py');
    fireEvent.change(await text('a.py'), { target: { value: 'mine' } });
    api.fileRead.mockReturnValue(new Promise(() => {})); // the next file is slow to arrive
    await inTree('b.py');
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    expect(api.fileWrite).not.toHaveBeenCalled();
  });

  it('keeps what is not saved when another file is opened', async () => {
    show();
    await inTree('a.py');
    fireEvent.change(await text('a.py'), { target: { value: 'mine' } });
    await inTree('b.py');
    await text('b.py');
    await inTree(/^a\.py/);
    expect((await text('a.py')).value).toBe('mine');
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    await waitFor(() => expect(api.fileWrite).toHaveBeenCalledWith('a.py', 'mine'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' }).disabled).toBe(true));
    expect((await text('a.py')).value).toBe('mine');
  });

  it('warns when the file changed on the disk meanwhile', async () => {
    show();
    await inTree('a.py');
    fireEvent.change(await text('a.py'), { target: { value: 'mine' } });
    disk['a.py'] = 'theirs';
    await act(async () => { invalidateResource('files:*'); });
    expect((await screen.findByRole('alert')).textContent).toContain('changed on the disk');
    fireEvent.click(screen.getByRole('button', { name: 'Drop my text' }));
    await waitFor(async () => expect((await text('a.py')).value).toBe('theirs'));
  });

  it('forgets nothing from one project into another', async () => {
    show();
    await inTree('a.py');
    fireEvent.change(await text('a.py'), { target: { value: 'mine' } });
    api.projects.mockResolvedValue({ list: [], active: { id: 'blog' }, access: null });
    await act(async () => { invalidateResource('*'); });
    await waitFor(() => expect(screen.queryByLabelText('Text of a.py')).toBeNull());
    await inTree('a.py');
    expect((await text('a.py')).value).toBe('two');
  });
});

it('shows a folder that could not be read as an error, not as empty', async () => {
  api.filesTree.mockRejectedValue(new Error('no such folder'));
  show();
  expect((await screen.findByRole('alert')).textContent).toContain('no such folder');
});

it('lets a keyboard out of the editor', () => {
  const onChange = vi.fn();
  render(<CodeEditor value="a" onChange={onChange} />);
  const box = screen.getByLabelText('Text of the file');
  expect(fireEvent.keyDown(box, { key: 'Tab' })).toBe(false); // indents
  fireEvent.keyDown(box, { key: 'Escape' });
  expect(fireEvent.keyDown(box, { key: 'Tab' })).toBe(true); // moves on
});

it('has no blockers for a keyboard or a screen reader', async () => {
  const { container } = show();
  await inTree('b.py');
  await text('b.py');
  expect(await axe(container, { rules: { 'color-contrast': { enabled: false } } })).toHaveNoViolations();
});
