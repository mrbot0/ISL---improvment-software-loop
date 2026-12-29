import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';

const { api } = vi.hoisted(() => ({ api: {} }));
vi.mock('../../api.js', () => ({ api }));

import Deploy from '../../views/Deploy.jsx';
import { invalidateResource } from '../../hooks.js';
import { setLocale } from '../../i18n.js';

const FILES = ['lib/a.py', 'lib/b.py'];
const PARKED = { branch: 'agents/auto-improve-2026-01-02', parkedAt: '2026-01-02T10:00:00Z', sha: 'fff1111', ahead: 3, unlandedFiles: 1, auto: false };
const state = { ok: true, baseBranch: 'trunk', workBranch: 'agents/auto-improve', ahead: 2, files: FILES, stat: '', identical: false, summary: '', parked: [PARKED] };
const deploy = { baseBranch: 'trunk', workBranch: 'agents/auto-improve', ahead: 2, canPromote: true, commits: ['abc1234 Second', 'def5678 First'], blockedReason: null };
const dora = { windowDays: 30, deployments: 0, isl: {}, human: {}, comparison: null, recent: [], bakeWindowMinutes: 60, autoRevert: 'off' };

const page = (d = {}) => {
  const actions = { refetch: vi.fn() };
  return { actions, ...render(<Deploy deploy={{ ...deploy, ...d }} actions={actions} />) };
};
const inDialog = () => within(screen.getByRole('dialog'));

beforeEach(() => {
  setLocale('en');
  Object.assign(api, {
    unlanded: vi.fn().mockResolvedValue(state),
    recoveryPatch: vi.fn().mockResolvedValue({ ok: true, branch: PARKED.branch, files: ['lib/a.py'], truncated: false, diff: 'diff --git a/lib/a.py b/lib/a.py\n--- a/lib/a.py\n+++ b/lib/a.py\n@@ -1 +1 @@\n-old\n+new', summary: '' }),
    parkBranch: vi.fn(async (o) => (o.dryRun
      ? { ok: true, dryRun: true, wouldPark: 'agents/auto-improve', commits: 2, unlanded: FILES, blocked: false, summary: '' }
      : { ok: true, parked: 'agents/auto-improve-2026-02-03', restartedFrom: 'trunk', commits: 2 })),
    request: vi.fn().mockResolvedValue({ connected: null }),
    autoPromote: vi.fn().mockResolvedValue({ enabled: false, ahead: 0, promotable: 0, commits: [], autonomy: null }),
    dora: vi.fn().mockResolvedValue(dora),
    setDoraBakeWindow: vi.fn().mockResolvedValue({ minutes: 120 }),
    setDoraAutoRevert: vi.fn().mockResolvedValue({ mode: 'branch' }), undoRelease: vi.fn().mockResolvedValue({ sha: 'aaaa1111', commits: 3 }),
    promote: vi.fn().mockResolvedValue({ promoted: 2, branch: 'trunk', to: 'abc1234' }),
  });
  invalidateResource('*');
});

describe('work that never reached the release branch', () => {
  it('says what would happen before it does anything, and asks', async () => {
    const { actions } = page();
    fireEvent.click(await screen.findByRole('button', { name: /Start again from trunk…/ }));
    await screen.findByText('2 commits are set aside on a branch with today’s date.');
    expect(api.parkBranch.mock.calls).toEqual([[{ dryRun: true }]]);

    fireEvent.click(screen.getByRole('button', { name: 'Start again' }));
    expect(inDialog().getByText(/2 files are not on trunk yet/)).toBeTruthy();
    fireEvent.click(inDialog().getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.parkBranch).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Start again' }));
    fireEvent.click(inDialog().getByRole('button', { name: 'Start again' }));
    await waitFor(() => expect(api.parkBranch).toHaveBeenLastCalledWith({ force: true }));
    await waitFor(() => expect(actions.refetch).toHaveBeenCalled());
  });

  it('opens the patch of a branch that was set aside', async () => {
    page();
    fireEvent.click(await screen.findByRole('button', { name: `See the patch of ${PARKED.branch}` }));
    expect(await screen.findByRole('button', { name: /Download the patch/ })).toBeTruthy();
    expect(api.recoveryPatch).toHaveBeenCalledWith(PARKED.branch);
  });

  it('does not offer a patch that is not whole, and says how to have it', async () => {
    const command = 'git diff --binary --output=recovery.patch "trunk...agents/auto-improve"';
    for (const [why, words] of [['size', /too long to show in full/], ['encoding', /not written in UTF-8/]]) {
      invalidateResource('*');
      api.recoveryPatch.mockResolvedValue({ ok: true, branch: PARKED.branch, files: ['lib/a.py'], truncated: true, why, command, diff: 'diff --git a/lib/a.py b/lib/a.py\n', summary: '' });
      const view = page();
      fireEvent.click(await screen.findByRole('button', { name: `See the patch of ${PARKED.branch}` }));
      expect(await screen.findByText(words)).toBeTruthy();
      expect(screen.getByText(command)).toBeTruthy();
      expect(screen.queryByRole('button', { name: /Download the patch/ })).toBeNull();
      view.unmount();
    }
  });

  it('shows why nothing can be moved while a run is in progress', async () => {
    api.parkBranch.mockResolvedValue({ ok: false, busy: true, error: 'a run is in progress' });
    page();
    fireEvent.click(await screen.findByRole('button', { name: /Start again from trunk…/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('a run is in progress');
    expect(screen.queryByRole('button', { name: 'Start again' })).toBeNull();
  });

  it('does not break before the first run, when there is no work branch', async () => {
    api.unlanded.mockResolvedValue({ ok: false, reason: 'no work branch', parked: [] });
    page({ ahead: 0, commits: [], canPromote: false });
    expect(await screen.findByText('There is no work branch yet: the first run creates it.')).toBeTruthy();
  });
});

describe('promoting', () => {
  it('really sets the edits aside when asked to', async () => {
    page({ canPromote: false, blockedReason: 'your edits are in the way', blockingFiles: ['lib/a.py'], dirtyCount: 1 });
    fireEvent.click(screen.getByRole('button', { name: /Set my edits aside and promote/ }));
    fireEvent.click(inDialog().getByRole('button', { name: 'Set aside and promote' }));
    await waitFor(() => expect(api.promote).toHaveBeenCalledWith(null, { stash: true }));
  });

  it('gives the right way out when the edits clash', async () => {
    api.promote.mockResolvedValue({ promoted: 2, branch: 'trunk', to: 'abc1234', stashed: { files: ['lib/a.py'], restored: false, conflictedFiles: ['lib/a.py'] } });
    page();
    fireEvent.click(screen.getByRole('button', { name: /Promote to trunk/ }));
    expect(await screen.findByText('git stash drop')).toBeTruthy();
    expect(document.body.textContent).not.toContain('git stash pop');
  });
});

describe('watching a release', () => {
  it('changes for how long', async () => {
    page();
    fireEvent.change(await screen.findByLabelText('Watch each release for'), { target: { value: '120' } });
    await waitFor(() => expect(api.setDoraBakeWindow).toHaveBeenCalledWith(120));
  });

  it('asks before it undoes releases by itself', async () => {
    page();
    fireEvent.change(await screen.findByLabelText('If one goes wrong'), { target: { value: 'release' } });
    expect(api.setDoraAutoRevert).not.toHaveBeenCalled();
    expect(inDialog().getByText(/undoes all of it on the main branch, without asking/)).toBeTruthy();
    fireEvent.click(inDialog().getByRole('button', { name: 'Turn on' }));
    await waitFor(() => expect(api.setDoraAutoRevert).toHaveBeenCalledWith('release'));
  });

  it('shows what production said of a release, and undoes it whole when asked', async () => {
    const one = { ts: Date.now(), to: 'abc1234', branch: 'trunk', commits: 3, islCommits: 2, agents: [], resolvedAt: null, revertedSha: null };
    api.dora = vi.fn().mockResolvedValue({ ...dora, deployments: 2, recent: [
      { ...one, id: 8, bakeStatus: 'breached', breachReason: '180 errors an hour in production since the release, and 3 before it', evidence: { production: { read: [{ name: 'Sentry acme/shop', perHour: 180, before: 3, news: [{ title: 'TypeError: total', url: 'https://sentry.example/9', times: 12 }] }], unread: [] } } },
      { ...one, id: 7, bakeStatus: 'unobserved', evidence: { production: { read: [], unread: [{ name: 'Datadog shop', why: 'HTTP 500' }] } } },
    ] });
    page();
    expect(await screen.findByRole('link', { name: 'TypeError: total' })).toHaveAttribute('href', 'https://sentry.example/9');
    expect(screen.getByText(/Datadog shop did not say: HTTP 500/)).toBeTruthy();
    const buttons = screen.getAllByRole('button', { name: 'Undo the release' });
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0]);
    expect(inDialog().getByText(/undone on trunk with new commits/)).toBeTruthy();
    fireEvent.click(inDialog().getByRole('button', { name: 'Undo the release' }));
    await waitFor(() => expect(api.undoRelease).toHaveBeenCalledWith(8));
  });
});

it('holds back only what the rules hold back, and forgets a check when the choice changes', async () => {
  api.verifyCommit = vi.fn().mockResolvedValue({ sha: 'abc1234', ok: true, summary: 'verified at abc1234: boots clean' });
  page({ overrideNeeded: ['abc12345 is denied by the rule no-src'] });
  const release = () => screen.getByRole('button', { name: 'Promote to trunk' });
  expect(release().disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Check it first' }));
  await screen.findByText(/verified at abc1234/);

  fireEvent.click(screen.getByRole('button', { name: /First/ }));
  expect(screen.queryByText(/verified at abc1234/)).toBeNull();
  expect(screen.queryByText(/The rules of this project hold back/)).toBeNull();
  fireEvent.click(release());
  await waitFor(() => expect(api.promote).toHaveBeenCalledWith('def5678', {}));
});

describe('the change request of a release', () => {
  const request = { number: 'CHG0030012', url: 'https://acme.example/chg', state: 'approved', note: null, askedBy: 'ann@example.test', askedAt: Date.now() - 60_000 };
  const release = () => screen.getByRole('button', { name: 'Promote to trunk' });

  it('is not there where no register is connected', async () => {
    page();
    await screen.findByRole('button', { name: 'Promote to trunk' });
    expect(screen.queryByRole('region', { name: 'Change request' })).toBeNull();
  });

  it('lets out only the commits it was asked for, and asks for the others', async () => {
    api.askForChange = vi.fn().mockResolvedValue({ number: 'CHG0030013' });
    const { actions, container } = page({ changeRequest: { waits: true, hold: null, covered: 'def5678', request } });
    expect(release().disabled).toBe(true);
    expect(screen.getByText(/the change request CHG0030012 does not cover the last commits/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'CHG0030012' })).toHaveAttribute('href', 'https://acme.example/chg');
    expect(screen.getByText(/the last commit is not in it/)).toBeTruthy();
    expect(await axe(container, { rules: { 'color-contrast': { enabled: false } } })).toHaveNoViolations();
    fireEvent.click(screen.getByRole('button', { name: 'Ask for these commits' }));
    await waitFor(() => expect(api.askForChange).toHaveBeenCalledWith('abc1234'));
    await waitFor(() => expect(actions.refetch).toHaveBeenCalled());

    fireEvent.click(screen.getByRole('button', { name: /First/ }));
    expect(release().disabled).toBe(false);
    expect(screen.queryByRole('button', { name: /^Ask for/ })).toBeNull();
  });

  it('says why nothing goes out, and nothing at all where it does not wait', async () => {
    const { unmount } = page({ changeRequest: { waits: true, hold: 'the change request CHG0030012 is not approved yet', covered: 'abc1234', request: { ...request, state: 'asked' } } });
    expect(release().disabled).toBe(true);
    expect(screen.getByText('waiting for approval')).toBeTruthy();
    unmount();
    page({ changeRequest: { waits: false, hold: null, covered: null, request: null } });
    expect(release().disabled).toBe(false);
    expect(screen.getByText(/ISL opens one in ServiceNow for every release/)).toBeTruthy();
  });
});

it('has no blockers for a keyboard or a screen reader', async () => {
  const { container } = page();
  await screen.findByRole('button', { name: `See the patch of ${PARKED.branch}` });
  expect(await axe(container, { rules: { 'color-contrast': { enabled: false } } })).toHaveNoViolations();
});
