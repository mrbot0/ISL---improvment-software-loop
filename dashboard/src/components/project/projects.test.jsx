import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { setLocale } from '../../i18n.js';
import { invalidateResource } from '../../hooks.js';
import { choose, others } from '../../test/menus.js';

const api = vi.hoisted(() => ({}));
vi.mock('../../api.js', () => ({ api }));

import Projects from '../../views/Projects.jsx';
import { above, inside } from './FolderField.jsx';
import { forgetNewProject } from './NewProject.jsx';
import { API_SHAPES } from '../../test/shapes.js';

const now = Date.now();
const project = (id, extra = {}) => ({ id, name: id, codePath: `C:\\code\\${id}`, baseBranch: 'main', description: '', color: 'brand', archived: false, contextReady: true, createdBy: 'a', createdAt: now, updatedAt: now, mayChange: true, ...extra });
const admin = { id: 1, role: 'admin' };
const toast = vi.fn();
const onSwitch = vi.fn();
/** The disk the server would show: a folder and what is in it. */
const DISK = { '': ['C:\\', 'D:\\'], 'C:\\': ['code'], 'C:\\code': ['blog', 'new shop', 'shop'], 'C:\\code\\new shop': [], 'C:\\code\\shop': ['apps'], 'C:\\code\\shop\\apps': [] };
const PARENT = { '': null, 'C:\\': '', 'C:\\code': 'C:\\', 'C:\\code\\new shop': 'C:\\code', 'C:\\code\\shop': 'C:\\code', 'C:\\code\\shop\\apps': 'C:\\code\\shop' };
const browseFolders = (dir) => {
  const cwd = dir === 'C:\\code\\' ? 'C:\\code' : dir;
  return cwd in DISK ? Promise.resolve({ cwd, parent: PARENT[cwd], dirs: DISK[cwd], isRepo: cwd.endsWith('shop') }) : Promise.reject(new Error('This folder does not exist.'));
};
const show = (props = {}) => render(<Projects user={admin} activeId="shop" onSwitch={onSwitch} toast={toast} {...props} />);
const add = async (kind = 'A software that exists already') => {
  fireEvent.click(await screen.findByRole('button', { name: 'New project' }));
  fireEvent.click(screen.getByRole('radio', { name: new RegExp(`^${kind}`) }));
};
const edit = (name) => choose(name, 'Edit');

beforeEach(() => {
  setLocale('en');
  vi.clearAllMocks();
  onSwitch.mockResolvedValue();
  Object.assign(api, {
    projects: vi.fn().mockResolvedValue({ list: [project('shop'), project('blog'), project('old', { archived: true })], active: project('shop'), access: { role: 'owner' } }),
    updateProject: vi.fn().mockResolvedValue({}),
    archiveProject: vi.fn().mockResolvedValue({}),
    createProject: vi.fn().mockResolvedValue({}),
    changeSource: vi.fn().mockResolvedValue({ updated: true, reanalyzing: true, activeReset: true }),
    validatePath: vi.fn().mockResolvedValue({ exists: true, isDirectory: true, productDirs: ['.'], language: 'go', services: [], baseBranch: 'trunk' }),
    browseFolders: vi.fn(browseFolders),
    projectQuestions: vi.fn(async () => structuredClone(API_SHAPES.projectQuestions)),
  });
});
afterEach(() => { cleanup(); forgetNewProject(); invalidateResource('*'); });

describe('editing a project', () => {
  it('sends only what changed', async () => {
    show();
    await edit('blog');
    fireEvent.change(screen.getByLabelText('Description (optional)'), { target: { value: 'notes' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.updateProject).toHaveBeenCalledWith('blog', { description: 'notes' }));
    expect(onSwitch).not.toHaveBeenCalled();
  });

  it('opens the project in use again when its branch changes, because that is when the branch is read', async () => {
    show();
    await edit('shop');
    fireEvent.change(screen.getByLabelText('Base branch (optional)'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSwitch).toHaveBeenCalledWith('shop'));
    expect(api.updateProject).toHaveBeenCalledWith('shop', { baseBranch: null });
  });

  it('does not save a project without a name', async () => {
    show();
    await edit('blog');
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: '  ' } });
    expect(screen.getByRole('button', { name: 'Save' }).disabled).toBe(true);
  });

  it('is for who the server says, one project at a time', async () => {
    api.projects.mockResolvedValue({ list: [project('shop', { mayChange: false }), project('blog', { mayChange: false }), project('mine')], active: project('shop'), access: { role: 'operator' } });
    show({ user: { id: 2, role: 'user', rights: ['projects.manage'] } });
    expect(await screen.findByRole('button', { name: 'New project' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Other actions:/ }).map((b) => b.getAttribute('aria-label'))).toEqual(['Other actions: shop', 'Other actions: blog', 'Other actions: mine']);
    expect((await others('shop')).getAllByRole('button').map((b) => b.textContent)).toEqual(['What was changed']);
    fireEvent.pointerDown(document.body);
    expect((await others('mine')).getAllByRole('button').map((b) => b.textContent)).toEqual(['What was changed', 'Edit', 'Archive']);
    expect(screen.queryByText('Where others can add projects')).toBeNull();
    // The folder of the open project may be out of their reach: they start from the ones they choose among.
    await add();
    fireEvent.click(screen.getByRole('button', { name: 'Choose from the folders' }));
    await waitFor(() => expect(api.browseFolders).toHaveBeenCalledWith(''));
  });

  it('is not for who has no right to it', async () => {
    api.projects.mockResolvedValue({ list: [project('shop', { mayChange: false }), project('blog', { mayChange: false })], active: project('shop'), access: { role: 'operator' } });
    show({ user: { id: 2, role: 'user' } });
    expect(await screen.findByRole('button', { name: 'Open: blog' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^(Edit|Archive|New project)/ })).toBeNull();
  });
});

describe('the folder of a project', () => {
  it('is chosen by opening folders, and changed only after saying what is lost', async () => {
    show();
    await edit('shop');
    fireEvent.click(screen.getByRole('button', { name: 'Choose from the folders' }));
    fireEvent.click(await screen.findByRole('button', { name: 'apps' }));
    await screen.findByText('There are no folders in here.');
    fireEvent.click(screen.getByRole('button', { name: 'Use this folder' }));
    expect(screen.getByLabelText('Code folder').value).toBe('C:\\code\\shop\\apps');
    expect(await screen.findByText('Main language: go')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Change the folder' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('deletes the backlog');
    expect(api.changeSource).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change the folder' }));
    await waitFor(() => expect(api.changeSource).toHaveBeenCalledWith('shop', 'C:\\code\\shop\\apps'));
  });

  it('of a new project is found next to the open one, without typing', async () => {
    show();
    await add();
    fireEvent.click(screen.getByRole('button', { name: 'Choose from the folders' }));
    fireEvent.click(await screen.findByRole('button', { name: 'new shop' }));
    expect(await screen.findByText('git repository')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Use this folder' }));
    expect(screen.getByLabelText('Code folder').value).toBe('C:\\code\\new shop');
    expect(await screen.findByText('Main language: go')).toBeTruthy();
  });

  it('can be on another disk', async () => {
    show();
    await add();
    fireEvent.click(screen.getByRole('button', { name: 'Choose from the folders' }));
    for (const wait of ['new shop', 'code']) { await screen.findByRole('button', { name: wait }); fireEvent.click(screen.getByRole('button', { name: 'Up' })); }
    expect(await screen.findByRole('button', { name: 'D:\\' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Up' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Use this folder' }).disabled).toBe(true); // a list of disks is not a folder
  });

  it('that is not there says so, and leaves a way out', async () => {
    setLocale('it');
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Nuovo progetto' }));
    fireEvent.click(screen.getByRole('radio', { name: /^Un software che esiste già/ }));
    fireEvent.change(screen.getByLabelText('Cartella del codice'), { target: { value: 'C:\\gone' } });
    fireEvent.click(screen.getByRole('button', { name: 'Scegli tra le cartelle' }));
    expect(await screen.findByText('Questa cartella non esiste.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Su' }));
    expect(await screen.findByRole('button', { name: 'C:\\' })).toBeTruthy();
  });

  it('is not refused because of what was typed before', async () => {
    api.validatePath.mockResolvedValue({ exists: false });
    show();
    await add();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'x' } });
    const field = screen.getByLabelText('Code folder');
    fireEvent.change(field, { target: { value: '/wrong' } });
    fireEvent.blur(field);
    expect(await screen.findByText('This folder does not exist.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add the project' }).disabled).toBe(true);
    fireEvent.change(field, { target: { value: '/right' } });
    expect(screen.queryByText('This folder does not exist.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Add the project' }).disabled).toBe(false);
  });

  it('is written the way the project writes it', () => {
    expect(inside('C:\\code\\shop', 'apps/web')).toBe('C:\\code\\shop\\apps\\web');
    expect(inside('/srv/shop/', 'apps')).toBe('/srv/shop/apps');
    expect(inside('/srv/shop', '')).toBe('/srv/shop');
    expect(inside('C:\\', 'code')).toBe('C:\\code');
    expect(inside('/', 'srv')).toBe('/srv');
    expect(['C:\\code\\shop', 'C:\\shop', 'C:\\', '/srv/shop/', '/srv', '/', undefined].map(above)).toEqual(['C:\\code\\', 'C:\\', '', '/srv/', '/', '', '']);
  });
});

describe('a new project', () => {
  it('that does not exist yet gets a folder of its own and its answers, and they wait if the page is left', async () => {
    api.validatePath.mockResolvedValue({ fresh: true });
    api.createProject.mockResolvedValue({ id: 'flowers', name: 'Flower shop', kind: 'new', git: { files: 2, leftOut: [] } });
    api.researchDesk = vi.fn(async () => ({ ...structuredClone(API_SHAPES.researchDesk), closed: null, notes: [] }));
    const { container, unmount } = show();
    fireEvent.click(await screen.findByRole('button', { name: 'New project' }));
    expect(screen.queryByLabelText('Name')).toBeNull(); // first which of the two it is
    fireEvent.click(screen.getByRole('radio', { name: /^A new software/ }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Flòwer shop' } });
    fireEvent.click(screen.getByRole('button', { name: 'Choose from the folders' }));
    await screen.findByRole('button', { name: 'new shop' });
    fireEvent.click(screen.getByRole('button', { name: 'Make it in here' }));
    expect(screen.getByLabelText('Folder to make').value).toBe('C:\\code\\flower-shop');
    expect(await screen.findByText('This place is free: ISL makes the folder here.')).toBeTruthy();
    expect(api.validatePath).toHaveBeenCalledWith('C:\\code\\flower-shop', true);
    fireEvent.change(await screen.findByLabelText(/^What does this software have to do/), { target: { value: 'People order flowers' } });
    expect(await axe(container, { rules: { 'color-contrast': { enabled: false } } })).toHaveNoViolations();
    unmount();
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'New project' }));
    expect((await screen.findByLabelText(/^What does this software have to do/)).value).toBe('People order flowers');
    fireEvent.click(screen.getByLabelText(/^Have the four online researchers/));
    fireEvent.click(screen.getByRole('button', { name: 'Add the project' }));
    await waitFor(() => expect(api.createProject).toHaveBeenCalledWith({
      name: 'Flòwer shop', codePath: 'C:\\code\\flower-shop', baseBranch: null, kind: 'new', brief: { answers: { what: 'People order flowers' }, look: true }, startGit: false, from: 'here', remote: null,
    }));
    expect(await screen.findByText('Get Flower shop going')).toBeTruthy();
  });

  it('that is not under git is not added before saying so', async () => {
    api.validatePath.mockResolvedValue({ exists: true, isDirectory: true, productDirs: ['.'], services: [], history: 'none' });
    show();
    await add();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Old shop' } });
    fireEvent.change(screen.getByLabelText('Code folder'), { target: { value: '/srv/old' } });
    fireEvent.change(await screen.findByLabelText(/^What do you want to improve/), { target: { value: 'It is slow' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add the project' }));
    const start = await screen.findByLabelText(/^Start git in this folder/);
    expect(start.checked).toBe(true);
    expect(api.createProject).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Add the project' }));
    await waitFor(() => expect(api.createProject).toHaveBeenCalledWith(expect.objectContaining({ kind: 'existing', startGit: true, brief: { answers: { better: 'It is slow' }, look: false } })));
  });

  it('whose code is online is copied from there, and what goes wrong stays on the page', async () => {
    api.validatePath.mockResolvedValue({ fresh: true });
    api.createProject.mockRejectedValueOnce(new Error('the token was refused: make a new one'));
    const { container, unmount } = show();
    await add();
    fireEvent.click(screen.getByRole('radio', { name: /^In a repository online/ }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Old shop' } });
    fireEvent.change(screen.getByLabelText('Folder to make'), { target: { value: '/srv/old' } });
    fireEvent.change(screen.getByLabelText(/^Project/), { target: { value: ' acme/shop ' } });
    fireEvent.change(await screen.findByLabelText(/^What do you want to improve/), { target: { value: 'It is slow' } });
    expect(screen.queryByLabelText(/^Send the changes there/)).toBeNull(); // nothing can be sent without a token
    fireEvent.change(screen.getByLabelText(/^Token/), { target: { value: 'a-token' } });
    expect(await axe(container, { rules: { 'color-contrast': { enabled: false } } })).toHaveNoViolations();
    fireEvent.click(screen.getByRole('button', { name: 'Add the project' }));
    expect((await screen.findByRole('alert')).textContent).toContain('the token was refused');
    expect(api.createProject).toHaveBeenCalledWith(expect.objectContaining({ kind: 'existing', from: 'online', startGit: false, remote: { kind: 'github', place: 'acme/shop', token: 'a-token', requests: true } }));
    unmount();
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'New project' }));
    expect(screen.getByLabelText(/^Project/).value).toBe(' acme/shop ');
    expect(screen.getByLabelText(/^Token/).value).toBe(''); // it is not kept
  });

  it('that is new can have its repository made', async () => {
    api.validatePath.mockResolvedValue({ fresh: true });
    show();
    await add('A new software');
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Flowers' } });
    fireEvent.change(screen.getByLabelText('Folder to make'), { target: { value: '/srv/flowers' } });
    fireEvent.change(await screen.findByLabelText(/^What does this software have to do/), { target: { value: 'People order flowers' } });
    fireEvent.change(screen.getByLabelText('Repository online (optional)'), { target: { value: 'gitlab' } });
    fireEvent.change(screen.getByLabelText(/^Address, only if/), { target: { value: 'https://git.example.test' } });
    fireEvent.change(screen.getByLabelText(/^Project/), { target: { value: 'team/flowers' } });
    fireEvent.change(screen.getByLabelText(/^Token/), { target: { value: 'a-token' } });
    fireEvent.click(screen.getByLabelText(/^Send the changes there/));
    fireEvent.click(screen.getByRole('button', { name: 'Add the project' }));
    await waitFor(() => expect(api.createProject).toHaveBeenCalledWith(expect.objectContaining({ kind: 'new', from: 'here', remote: { kind: 'gitlab', site: 'https://git.example.test', place: 'team/flowers', token: 'a-token', make: true, requests: false } })));
  });

  it('in a place that is taken cannot be added, and says why in the language of the page', async () => {
    setLocale('it');
    api.validatePath.mockResolvedValue({ error: 'This place is inside a git repository already. A new software needs a folder of its own, outside of it.' });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Nuovo progetto' }));
    fireEvent.click(screen.getByRole('radio', { name: /^Un software nuovo/ }));
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'x' } });
    const field = screen.getByLabelText('Cartella da creare');
    fireEvent.change(field, { target: { value: '/srv/shop/x' } });
    fireEvent.blur(field);
    expect(await screen.findByText(/si trova già dentro un repository git/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Aggiungi il progetto' }).disabled).toBe(true);
  });
});

describe('where others can add projects', () => {
  it('is a list an administrator keeps', async () => {
    api.projectFolders = vi.fn().mockResolvedValue({ folders: ['C:\\code'] });
    api.saveProjectFolders = vi.fn().mockResolvedValue({ folders: [] });
    show();
    const box = (await screen.findByText('Where others can add projects')).closest('details');
    expect(api.projectFolders).not.toHaveBeenCalled();
    box.open = true;
    fireEvent(box, new Event('toggle'));
    fireEvent.change(await within(box).findByLabelText('Another folder'), { target: { value: 'D:\\work' } });
    fireEvent.click(within(box).getByRole('button', { name: 'Add this folder' }));
    await waitFor(() => expect(api.saveProjectFolders).toHaveBeenCalledWith(['C:\\code', 'D:\\work']));
    fireEvent.click(within(box).getByRole('button', { name: 'Remove: C:\\code' }));
    await waitFor(() => expect(api.saveProjectFolders).toHaveBeenCalledWith([]));
    expect(await axe(box)).toHaveNoViolations();
  });
});

describe('archiving', () => {
  it('happens at once, and can be undone', async () => {
    show();
    expect((await others('shop')).getAllByRole('button').map((b) => b.textContent)).toEqual(['What was changed', 'Edit']); // the open one
    await choose('blog', 'Archive');
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Project archived', { type: 'success', undo: expect.any(Function) }));
    expect(api.archiveProject).toHaveBeenCalledWith('blog');
    await toast.mock.calls[0][1].undo();
    expect(api.updateProject).toHaveBeenCalledWith('blog', { archived: false });
    fireEvent.click(await screen.findByRole('button', { name: 'Bring back: old' }));
    await waitFor(() => expect(api.updateProject).toHaveBeenCalledWith('old', { archived: false }));
  });

  it('shows why a request was refused', async () => {
    onSwitch.mockRejectedValue(new Error('your role does not allow it'));
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Open: blog' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('your role does not allow it', { type: 'error' }));
  });
});

it('has no blockers for a keyboard or a screen reader', async () => {
  const { container } = show();
  await edit('shop');
  fireEvent.click(screen.getByRole('button', { name: 'Choose from the folders' }));
  await screen.findByRole('button', { name: 'apps' });
  expect(await axe(container, { rules: { 'color-contrast': { enabled: false } } })).toHaveNoViolations();
});
