import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

const api = vi.hoisted(() => ({ savePreferences: vi.fn(async () => ({})) }));
vi.mock('./api.js', () => ({ api }));

import SavedViews from './components/shell/SavedViews.jsx';
import { useFilter, whereNow } from './filters.js';
import { useHashRoute } from './hooks.js';

function Page() {
  const [status, setStatus] = useFilter('status', 'pending');
  const [level, setLevel] = useFilter('level', 0);
  const [mine, setMine] = useFilter('mine', false);
  return (
    <>
      <p>{JSON.stringify([status, level, mine])}</p>
      <button type="button" onClick={() => { setStatus('done'); setLevel(2); setMine(true); }}>all</button>
      <button type="button" onClick={() => setStatus('pending')}>back</button>
    </>
  );
}
const go = async (hash) => { await act(async () => { location.hash = hash; window.dispatchEvent(new HashChangeEvent('hashchange')); }); };

describe('the filters in the address', () => {
  it('are read from it, keep their type, and only what differs is written', () => {
    history.replaceState(null, '', '#/backlog?status=deferred&level=3');
    render(<Page />);
    expect(screen.getByText('["deferred",3,false]')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'all' }));
    expect(location.hash).toBe('#/backlog?status=done&level=2&mine=1');
    fireEvent.click(screen.getByRole('button', { name: 'back' }));
    expect(whereNow()).toBe('backlog?level=2&mine=1');
  });

  it('follow a link to the same page, and survive opening one of its items', async () => {
    history.replaceState(null, '', '#/iterations');
    render(<Page />);
    await go('/iterations?status=done');
    expect(screen.getByText('["done",0,false]')).toBeTruthy();
    await go('/iterations/206');
    expect(screen.getByText('["done",0,false]')).toBeTruthy();
    expect(location.hash).toBe('#/iterations/206?status=done');
  });

  it('are not part of the page the shell opens', async () => {
    history.replaceState(null, '', '#/backlog?status=done');
    function Shell() { const [view, setView] = useHashRoute('overview'); return <button type="button" onClick={() => setView('logs?find=x')}>{view}</button>; }
    render(<Shell />);
    expect(screen.getByRole('button', { name: 'backlog' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByRole('button', { name: 'logs' })).toBeTruthy();
    expect(location.hash).toBe('#/logs?find=x');
  });
});

it('a view is kept under a name, with its filters, and can be removed', () => {
  history.replaceState(null, '', '#/backlog?status=done');
  render(<SavedViews title="Backlog" />);
  fireEvent.click(screen.getByRole('button', { name: 'Saved views' }));
  fireEvent.change(screen.getByLabelText('Keep this page as'), { target: { value: 'Finished' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(api.savePreferences).toHaveBeenLastCalledWith({ views: [{ name: 'Finished', to: 'backlog?status=done' }] });
  expect(screen.getByRole('link', { name: 'Finished' }).getAttribute('href')).toBe('#/backlog?status=done');
  fireEvent.click(screen.getByRole('button', { name: 'Remove Finished' }));
  expect(screen.queryByRole('link', { name: 'Finished' })).toBeNull();
});
