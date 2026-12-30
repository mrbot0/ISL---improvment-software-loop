import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';

/**
 * The tour has exactly two ways to be wrong, and both are worse than not having it:
 * showing up for someone who already finished the setup, and refusing to go away.
 */
const apiMock = {
  preferences: vi.fn(),
  savePreferences: vi.fn(() => Promise.resolve({})),
  projects: vi.fn(),
  context: vi.fn(),
  knowledge: vi.fn(),
  scope: vi.fn(),
  state: vi.fn(),
  users: vi.fn(),
  adminSecurity: vi.fn(),
  backups: vi.fn(),
  look: vi.fn(),
};
vi.mock('../api.js', () => ({ api: apiMock }));

const { default: OnboardingTour, STEPS, stepsFor } = await import('./OnboardingTour.jsx');
const { pageOf } = await import('../pages.js');
const { API_SHAPES } = await import('../test/shapes.js');
const { ROLE_CAPS } = await import('../../../src/platform/capabilities.js');
const { forgetPrefs } = await import('../prefs.js');
const { visited } = await import('../recent.js');

const allDone = () => {
  apiMock.preferences.mockResolvedValue({ prefs: {} });
  // The shapes the server really sends. This file used to invent its own, and three of the five steps
  // were never ticked in the real product while every test here was green.
  apiMock.projects.mockResolvedValue({ list: [{ id: 'p1' }], active: { id: 'p1' } });
  apiMock.context.mockResolvedValue({ profile: { summary: 'a shop' }, questions: [], pending: 0 });
  apiMock.knowledge.mockResolvedValue({ query: 'probe', results: [], stats: { embedded: 500, documents: 500 } });
  apiMock.scope.mockResolvedValue({ chosen: true, themes: {} });
  for (const name of ['users', 'adminSecurity', 'backups', 'look']) apiMock[name].mockResolvedValue(API_SHAPES[name]);
  apiMock.state.mockResolvedValue({ iteration: { controller: { looping: true, todayCount: 3 } } });
};

beforeEach(() => {
  vi.clearAllMocks();
  forgetPrefs();
  allDone();
});

describe('OnboardingTour', () => {
  it('stays hidden when every prerequisite is already satisfied', async () => {
    render(<OnboardingTour />);
    await waitFor(() => expect(apiMock.state).toHaveBeenCalled());
    expect(screen.queryByText(/Getting ISL working/)).toBeNull();
  });

  it('appears when a prerequisite is missing, and names it', async () => {
    apiMock.context.mockResolvedValue({ profile: null, questions: [], pending: 0 });
    render(<OnboardingTour />);
    expect(await screen.findByText(/Getting ISL working/)).toBeTruthy();
    expect(screen.getByText(/Build the context/)).toBeTruthy();
    // The step that is done still shows, ticked — a checklist, not a tutorial.
    expect(screen.getByText(/4 of 5 done/)).toBeTruthy();
  });

  // An optional step alone must not summon the tour.
  it('does not appear for a missing OPTIONAL step', async () => {
    apiMock.knowledge.mockResolvedValue({ results: [], stats: { embedded: 0 } });
    apiMock.scope.mockResolvedValue({ chosen: false, themes: {} });
    render(<OnboardingTour />);
    await waitFor(() => expect(apiMock.state).toHaveBeenCalled());
    expect(screen.queryByText(/Getting ISL working/)).toBeNull();
  });

  it('stays hidden once dismissed, without even running the checks', async () => {
    apiMock.preferences.mockResolvedValue({ prefs: { tourDismissed: true } });
    apiMock.context.mockResolvedValue({ profile: null, questions: [], pending: 0 });
    render(<OnboardingTour />);
    await waitFor(() => expect(apiMock.preferences).toHaveBeenCalled());
    expect(screen.queryByText(/Getting ISL working/)).toBeNull();
    expect(apiMock.state).not.toHaveBeenCalled();
  });

  it('persists the dismissal server-side', async () => {
    apiMock.context.mockResolvedValue({ profile: null, questions: [], pending: 0 });
    render(<OnboardingTour />);
    fireEvent.click(await screen.findByText('Dismiss'));
    expect(apiMock.savePreferences).toHaveBeenCalledWith({ tourDismissed: true });
    expect(screen.queryByText(/Getting ISL working/)).toBeNull();
  });

  // A build whose API lacks an endpoint must not be blocked from onboarding by an exception.
  it('treats a failing check as "not done" rather than erroring', async () => {
    apiMock.context.mockRejectedValue(new Error('404'));
    render(<OnboardingTour />);
    expect(await screen.findByText(/Getting ISL working/)).toBeTruthy();
  });

  it('asks nothing that the role of who looks may not see, and does not show them work that is not theirs', async () => {
    apiMock.projects.mockResolvedValue({ list: [{ id: 'p1' }], access: { capabilities: ['project.read'] } });
    apiMock.context.mockResolvedValue({ profile: null, questions: [], pending: 0 });
    const { container } = render(<OnboardingTour />);
    await waitFor(() => expect(apiMock.projects).toHaveBeenCalled());
    await new Promise((r) => { setTimeout(r, 20); });
    expect(container).toBeEmptyDOMElement();
    for (const asked of ['context', 'knowledge', 'scope']) expect(apiMock[asked]).not.toHaveBeenCalled();
  });

  it('navigates to the view a step needs', async () => {
    const onNavigate = vi.fn();
    apiMock.context.mockResolvedValue({ profile: null, questions: [], pending: 0 });
    render(<OnboardingTour onNavigate={onNavigate} />);
    fireEvent.click(await screen.findByText(/Build the context/));
    expect(onNavigate).toHaveBeenCalledWith('context');
  });

  describe('the first days of each role', () => {
    const NOW = Date.now();
    const who = (role, more = {}) => ({ id: 'u9', role: 'user', rights: [], createdAt: NOW, ...more, caps: ROLE_CAPS[role] });
    const groups = (u) => [...new Set(stepsFor(u, u.caps).map((s) => s.group))];
    const enter = (u) => { apiMock.projects.mockResolvedValue({ list: [{ id: 'p1' }], access: { capabilities: u.caps } }); return render(<OnboardingTour user={u} onNavigate={go} />); };
    const go = vi.fn();

    it('gives each one the steps that are theirs, on pages that exist', () => {
      expect(groups(who('operator'))).toEqual(['project']);
      expect(groups(who('approver'))).toEqual(['project', 'decide']);
      expect([...new Set(stepsFor(who('viewer'), ['project.read', 'code.read', 'review.decide']).map((s) => s.group))]).toEqual(['decide', 'follow']); // a role of the company
      expect(groups(who('viewer'))).toEqual(['follow']);
      expect(groups(who('owner', { role: 'admin' }))).toEqual(['project', 'company']);
      expect(stepsFor(who('viewer', { rights: ['data.manage'] }), ROLE_CAPS.viewer).filter((s) => s.group === 'company').map((s) => s.id)).toEqual(['backups']);
      for (const s of STEPS) expect(pageOf(s.view.split('?')[0]), s.id).toBeTruthy();
    });

    it('who follows is shown where to look, and a page that was opened is done', async () => {
      visited('u9', 'today');
      enter(who('viewer'));
      expect(await screen.findByText('Your first days here')).toBeTruthy();
      expect(screen.getByText('1 of 4 done')).toBeTruthy();
      expect(apiMock.state).not.toHaveBeenCalled();
      fireEvent.click(screen.getByText('Read what was changed'));
      expect(go).toHaveBeenCalledWith('summary');
      expect(apiMock.savePreferences).toHaveBeenCalledWith({ toured: ['summary'] }); // also on another computer
    });

    it('who looks after ISL sees how far the company is', async () => {
      apiMock.users.mockResolvedValue([{ id: 'u9' }]);
      enter(who('owner', { role: 'admin' }));
      expect(await screen.findByText('Invite who works with you')).toBeTruthy();
      expect(screen.getByText('The company')).toBeTruthy();
      expect(screen.getByText('6 of 9 done')).toBeTruthy(); // the project, and the copies
    });

    it('does not call back who has been here for months for what is only useful', async () => {
      const { container } = enter(who('viewer', { createdAt: NOW - 90 * 86_400_000 }));
      await waitFor(() => expect(apiMock.projects).toHaveBeenCalled());
      await new Promise((r) => { setTimeout(r, 20); });
      expect(container).toBeEmptyDOMElement();
    });
  });
});
