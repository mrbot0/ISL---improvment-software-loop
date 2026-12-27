import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { useConfirm } from './ConfirmDialog.jsx';
import { ago } from './ui.jsx';
import { RiskNote, RulesNote } from './ship/PromotionNotes.jsx';
import { useResource } from '../hooks.js';
import { setLocale } from '../i18n.js';

afterEach(() => setLocale('en'));

describe('a confirmation', () => {
  let refresh;
  function Page({ onAnswer, onRow }) {
    const [, tick] = useState(0);
    refresh = () => tick((n) => n + 1);
    const [confirm, ui] = useConfirm();
    return (
      // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
      <div onClick={onRow}>
        <button type="button" onClick={async (e) => { e.stopPropagation(); onAnswer(await confirm({ title: 'Delete it?', confirmLabel: 'Delete' })); }}>open</button>
        {ui}
      </div>
    );
  }

  it('keeps the focus on Cancel when the page behind refreshes', async () => {
    const onAnswer = vi.fn();
    render(<Page onAnswer={onAnswer} />);
    fireEvent.click(screen.getByText('open'));
    await waitFor(() => expect(screen.getByText('Delete')).toHaveFocus());
    screen.getByText('Cancel').focus();
    act(() => refresh());
    await new Promise((r) => requestAnimationFrame(() => r()));
    expect(screen.getByText('Cancel')).toHaveFocus();
    fireEvent.click(document.activeElement);
    await waitFor(() => expect(onAnswer).toHaveBeenCalledWith(false));
  });

  it('is not a click on what is behind it', async () => {
    const onRow = vi.fn();
    render(<Page onAnswer={() => {}} onRow={onRow} />);
    fireEvent.click(screen.getByText('open'));
    fireEvent.click(screen.getByText('Cancel'));
    fireEvent.click(screen.getByText('open'));
    fireEvent.click(await screen.findByRole('dialog'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(onRow).not.toHaveBeenCalled();
  });
});

describe('a resource whose key changes', () => {
  it('never shows the previous answer under the new question', async () => {
    const seen = [];
    function One({ id }) {
      const { data } = useResource(`shared-test:${id}`, () => Promise.resolve(`answer ${id}`));
      seen.push([id, data]);
      return <p>{data ?? 'waiting'}</p>;
    }
    const { rerender } = render(<One id={1} />);
    await screen.findByText('answer 1');
    rerender(<One id={2} />);
    await screen.findByText('answer 2');
    expect(seen.filter(([id, data]) => data && data !== `answer ${id}`)).toEqual([]);
  });
});

it('says how long ago in the language of the page', () => {
  setLocale('it');
  expect(ago(Date.now() - 5 * 60_000)).toBe('5 min fa');
  expect(ago(null)).toBe('mai');
  setLocale('en');
  expect(ago(Date.now() - 5 * 60_000)).toBe('5m ago');
});

describe('the note about a promotion', () => {
  const commit = (sha, ...risks) => ({ sha, subject: `change ${sha}`, risks });
  const pending = { code: 'review-pending', blocks: false, label: 'nobody has decided on it yet' };
  const note = (commits) => render(<RiskNote risk={{ commits, safeCount: commits.length, safeUpTo: commits[0].sha, blockedAt: null }} ahead={commits.length} onSelect={() => {}} />);

  it('says that nothing is known against commits only when nothing is', () => {
    note([commit('a'), commit('b')]);
    expect(screen.getByText('2 of 2 commits have no known risk')).toBeTruthy();
  });

  it('names a warning and counts it, even though it stops nothing', () => {
    note([commit('a', pending), commit('b', pending), commit('c')]);
    expect(screen.queryByText(/no known risk/)).toBeNull();
    expect(screen.queryByText(/Every commit passed/)).toBeNull();
    expect(screen.getByText(/waits for a decision \(2\)/)).toBeTruthy();
  });
});

describe('a release the rules hold back', () => {
  const HOLDS = ['abc1234 is denied by policy rule money (needs the finance team)'];
  const open = (stash, answer) => {
    const onRelease = vi.fn();
    const confirm = vi.fn(async () => answer);
    render(<RulesNote holds={HOLDS} stash={stash} base="main" confirm={confirm} onRelease={onRelease} />);
    fireEvent.click(screen.getByRole('button', { name: 'Release anyway' }));
    return { onRelease, confirm };
  };

  it('says which rule, in the language of the page, and asks before it goes on', async () => {
    setLocale('it');
    render(<RulesNote holds={HOLDS} base="main" confirm={async () => false} onRelease={() => {}} />);
    expect(screen.getByText('abc1234 è vietato dalla regola money (needs the finance team)')).toBeTruthy();
  });

  it('goes on only with a yes, and puts the edited files aside when they are in the way', async () => {
    const no = open(false, false);
    await waitFor(() => expect(no.confirm).toHaveBeenCalled());
    expect(no.onRelease).not.toHaveBeenCalled();
    document.body.innerHTML = '';
    const yes = open(true, true);
    await waitFor(() => expect(yes.onRelease).toHaveBeenCalledWith({ override: true, stash: true }));
    expect(yes.confirm.mock.calls[0][0].message).toMatch(/put away/);
  });
});
