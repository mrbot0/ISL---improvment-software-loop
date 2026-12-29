import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { invalidateResource } from '../../hooks.js';
import { setLocale } from '../../i18n.js';
import { API_SHAPES } from '../../test/shapes.js';

const api = vi.hoisted(() => ({}));
vi.mock('../../api.js', () => ({ api }));
import Handbook from '../../views/Handbook.jsx';
import { blocksOf } from './PageText.jsx';

const toast = vi.fn();
const show = (capabilities = null) => {
  if (capabilities) api.roles = vi.fn().mockResolvedValue({ ...API_SHAPES.roles, you: { ...API_SHAPES.roles.you, capabilities } });
  return render(<Handbook toast={toast} />);
};

beforeEach(() => {
  vi.clearAllMocks();
  setLocale('en');
  for (const [name, value] of Object.entries(API_SHAPES)) api[name] = vi.fn().mockResolvedValue(value);
  api.agentsList = vi.fn().mockResolvedValue([{ id: 'tests', name: 'Keeper of the tests' }]);
  act(() => invalidateResource('*'));
});

describe('the handbook', () => {
  it('has a shelf for each kind of page, and one with those about this project', async () => {
    const { container } = show();
    expect(await screen.findByRole('button', { name: 'Python' })).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'The trades' })).getByRole('button', { name: 'Tests' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Used by this project/ }));
    expect(screen.queryByRole('button', { name: 'React' })).toBeNull();
    expect(await screen.findByText(/read 5 times, opened on purpose 1; the last .*: Keeper of the tests, who reviews the changes, Alfred/)).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: /^Security/ }));
    const group = screen.getByRole('region', { name: 'What comes in and is taken for an order' });
    expect(within(group).getByRole('button', { name: 'SQL injection' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'How to look' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^All/ }));
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(4);
  });

  it('begins with those about the project when they are a few', async () => {
    api.handbook = vi.fn().mockResolvedValue({ ...API_SHAPES.handbook, pages: API_SHAPES.handbook.pages.map((p) => ({ ...p, here: p.shelf !== 'craft' })) });
    show();
    expect(await screen.findByRole('region', { name: 'Used by this project' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Tests' })).toBeNull();
  });

  it('shows a page as text: lists, code and where it was checked', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Python' }));
    const page = await screen.findByRole('dialog', { name: 'Python' });
    expect(await within(page).findByRole('heading', { name: 'asyncio' })).toBeTruthy();
    expect(within(page).getAllByRole('listitem').map((l) => l.textContent)).toEqual(['Use asyncio.timeout. It cancels.', 'Keep the task.']);
    expect(within(page).getByText('await x')).toBeTruthy();
    expect(within(page).getByText(/Versions: 3\.10 to 3\.14 · Checked in 2026-12/)).toBeTruthy();
    expect((await axe(page)).violations).toEqual([]);
  });

  it('is searched as the agents search it, and opens where the words are', async () => {
    show();
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Look in the handbook' }), { target: { value: 'cancel a task' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Python: asyncio' }));
    expect(api.searchHandbook).toHaveBeenLastCalledWith('cancel a task');
    expect(await screen.findByRole('dialog', { name: 'Python' })).toBeTruthy();
  });

  it('says so when nothing is found', async () => {
    api.searchHandbook = vi.fn().mockResolvedValue({ found: [] });
    show();
    fireEvent.change(await screen.findByRole('searchbox'), { target: { value: 'nothing like it' } });
    expect(await screen.findByText('The handbook says nothing about this')).toBeTruthy();
  });

  it('lets who looks after the agents say how much of it goes in front of them, and nobody else', async () => {
    const { unmount } = show();
    const choice = await screen.findByRole('combobox', { name: 'What they read before they start' });
    await waitFor(() => expect(choice.disabled).toBe(false));
    fireEvent.change(choice, { target: { value: 'much' } });
    await waitFor(() => expect(api.setHandbook).toHaveBeenCalledWith({ inFront: 'much' }));
    unmount();
    act(() => invalidateResource('*'));
    show(['project.read']);
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'What they read before they start' }).disabled).toBe(true));
  });
});

describe('the text of a page', () => {
  it('is cut in the shapes it is written in, and an open block of code does not swallow the page', () => {
    expect(blocksOf('One\ntwo\n\nthree\n1. a\n2. b\n   c').map((b) => b.text ?? b.items)).toEqual(['One two', 'three', ['a', 'b c']]);
    expect(blocksOf('```js\nx').at(-1)).toEqual({ kind: 'code', text: 'x' });
    expect(blocksOf(undefined)).toEqual([]);
  });
});
