import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { API_SHAPES, mockApi } from '../test/fixtures.js';
import { invalidateResource } from '../hooks.js';
import { linksAreAbout } from '../links.js';
import { othersAre, talkOver } from '../looking.js';
import { targetOf } from './runs/noticeTarget.js';
import AlsoHere from './AlsoHere.jsx';
import AskAccess from './AskAccess.jsx';
import ChangeHistory from './ChangeHistory.jsx';
import Comments, { inParts } from './Comments.jsx';
import CopyLink from './CopyLink.jsx';
import OtherProject from './OtherProject.jsx';
import SavedViews from './shell/SavedViews.jsx';
import { ToastProvider } from './Toast.jsx';
import Inbox from '../views/Inbox.jsx';
import Notifications from '../views/Notifications.jsx';
import BacklogEntries from './fleet/BacklogEntries.jsx';
import { daysToMonday, morningIn } from './inbox/when.js';
import { placeOf } from './inbox/place.js';

const api = vi.hoisted(() => ({}));
vi.mock('../api.js', () => ({ api: new Proxy({}, { get: (_t, name) => api[name] }) }));

const now = Date.now();
const fresh = (over = {}) => {
  const all = mockApi();
  for (const k of Object.keys(api)) delete api[k];
  for (const k of Object.keys(API_SHAPES)) api[k] = all[k];
  api.savePreferences = vi.fn(async () => ({}));
  Object.assign(api, over);
  invalidateResource('*');
};
const page = (el) => render(<ToastProvider>{el}</ToastProvider>);
const usable = async () => expect(await axe(document.body, { rules: { region: { enabled: false }, 'heading-order': { enabled: false } } })).toHaveNoViolations();
const goTo = (hash) => history.replaceState(null, '', `#/${hash}`); // without the event, which jsdom sends late: it would close a menu just opened
beforeEach(() => { goTo(''); fresh(); });
afterEach(() => { cleanup(); linksAreAbout(null); talkOver(null); });

const ANN = { id: 'u1', name: 'Ann' }; const ANNA = { id: 'u2', name: 'Anna Rossi' };
const comment = (o) => ({ id: 1, by: ANN, at: now, mine: false, removed: false, text: 'Look at this', named: [], changedAt: null, mayRemove: false, ...o });

describe('comments', () => {
  it('are folded when nobody has written, and one can be written', async () => {
    fresh({ comments: vi.fn(async () => ({ list: [], people: [ANN, ANNA] })), addComment: vi.fn(async () => ({})) });
    page(<Comments about="run:9" />);
    const open = await screen.findByRole('button', { name: /Comments/ });
    expect(open).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(open);
    const box = await screen.findByRole('textbox', { name: 'Write a comment' });
    fireEvent.change(box, { target: { value: 'Ask @an', selectionStart: 7 } });
    const names = await screen.findByRole('listbox', { name: 'People' });
    expect(within(names).getAllByRole('option').map((o) => o.textContent)).toEqual(['Ann', 'Anna Rossi']);
    await usable();
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(box.value).toBe('Ask @Anna Rossi ');
    expect(screen.queryByRole('listbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(api.addComment).toHaveBeenCalledWith({ about: 'run:9', text: 'Ask @Anna Rossi', named: ['u2'] }));
    await waitFor(() => expect(box.value).toBe(''));
  });

  it('Escape closes the list of names and not the panel it is in', async () => {
    fresh({ comments: vi.fn(async () => ({ list: [comment()], people: [ANN] })) });
    const outside = vi.fn();
    page(<div onKeyDown={outside}><Comments about="run:10" /></div>); // eslint-disable-line jsx-a11y/no-static-element-interactions
    const box = await screen.findByRole('textbox', { name: 'Write a comment' });
    fireEvent.change(box, { target: { value: '@', selectionStart: 1 } });
    await screen.findByRole('listbox');
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(outside).not.toHaveBeenCalled();
  });

  it('what was being written is still there after looking at something else', async () => {
    fresh({ comments: vi.fn(async () => ({ list: [comment()], people: [] })) });
    const first = page(<Comments about="run:11" />);
    fireEvent.change(await screen.findByRole('textbox', { name: 'Write a comment' }), { target: { value: 'half a thought' } });
    first.unmount();
    page(<Comments about="run:11" />);
    expect((await screen.findByRole('textbox', { name: 'Write a comment' })).value).toBe('half a thought');
  });

  it('one is changed by who wrote it, and taken away after a question', async () => {
    fresh({
      comments: vi.fn(async () => ({ list: [comment({ mine: true, mayRemove: true }), comment({ id: 2, removed: true, text: null }), comment({ id: 3, by: ANNA })], people: [ANN] })),
      changeComment: vi.fn(async () => ({})), removeComment: vi.fn(async () => ({})),
    });
    page(<Comments about="run:12" />);
    expect(await screen.findByText('Comment deleted')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Change this comment' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Change this comment' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Change this comment' }), { target: { value: 'Better words' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.changeComment).toHaveBeenCalledWith(1, { text: 'Better words', named: [] }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete the comment of Ann' }));
    expect(api.removeComment).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.removeComment).toHaveBeenCalledWith(1));
  });

  it('names and addresses stand out, and what is written is never read as a page', () => {
    render(<p>{inParts('@Anna Rossi see https://example.org/a?b=1. <b>no</b> @Ann', ['Ann', 'Anna Rossi'])}</p>);
    expect([...document.querySelectorAll('strong')].map((e) => e.textContent)).toEqual(['@Anna Rossi', '@Ann']);
    const link = screen.getByRole('link');
    expect(link).toHaveAttribute('href', 'https://example.org/a?b=1');
    expect(link).toHaveAttribute('rel', 'noreferrer noopener');
    expect(document.querySelector('b')).toBeNull();
  });
});

describe('who else is looking', () => {
  it('is said when the server says it, about what is open and nothing else', () => {
    const said = [];
    talkOver({ readyState: 1, send: (m) => said.push(JSON.parse(m).looking) });
    const { unmount } = render(<AlsoHere about="review:4" />);
    expect(said).toEqual(['review:4']);
    act(() => othersAre({ about: 'review:5', people: [ANN] }));
    expect(screen.getByRole('status')).toHaveTextContent('');
    act(() => othersAre({ about: 'review:4', people: [ANN] }));
    expect(screen.getByRole('status')).toHaveTextContent('Ann is looking at this too');
    act(() => othersAre({ about: 'review:4', people: [ANN, ANNA, { id: 'u3', name: 'Bo' }] }));
    expect(screen.getByRole('status')).toHaveTextContent('Ann, Anna Rossi and 1 more are looking at this too');
    act(() => othersAre(null));
    expect(screen.getByRole('status')).toHaveTextContent('');
    unmount();
    expect(said).toEqual(['review:4', null]);
  });

  it('a panel over the page counts while it is there, and a new connection is told again', () => {
    const said = [];
    const line = { readyState: 1, send: (m) => said.push(JSON.parse(m).looking) };
    talkOver(line);
    render(<AlsoHere about="run:1" />);
    const panel = render(<AlsoHere about="agent:docs" />);
    talkOver(line);
    panel.unmount();
    expect(said).toEqual(['run:1', 'agent:docs', 'agent:docs', 'run:1']);
  });
});

describe('the address of one thing', () => {
  it('says which project it is about, and is copied', async () => {
    const written = [];
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText: async (t) => { written.push(t); } } }));
    linksAreAbout('shop');
    page(<CopyLink to="fleet?agent=docs" />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy the link' }));
    expect(await screen.findByText('Link copied')).toBeInTheDocument();
    expect(written).toEqual([`${location.origin}/#/fleet?agent=docs&in=shop`]);
    vi.unstubAllGlobals();
  });

  it('is shown when the browser does not let it be copied', async () => {
    page(<CopyLink to="iterations/206" />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy the link' }));
    expect(await screen.findByText(`${location.origin}/#/iterations/206`)).toBeInTheDocument();
  });

  it('a notice about one thing opens that thing', () => {
    expect(targetOf({ kind: 'comment', link: 'backlog?entry=12' })).toBe('backlog?entry=12');
    expect(targetOf({ kind: 'comment', link: 'iteration:206' })).toBe('iterations/206');
    expect(targetOf({ kind: 'comment', link: 'nowhere?x=1' })).toBe('inbox');
    expect(targetOf({ kind: 'access', link: 'deploy' })).toBe('deploy');
  });

  it('is where a notice about a comment leads, from the page of the notices too', () => {
    const go = vi.fn();
    page(<Notifications notifications={{ unread: 0, list: [{ id: 1, ts: now, kind: 'comment', severity: 'info', title: 'Ann named you in a comment', body: 'Look', link: 'backlog?entry=12', read: true }] }} actions={{}} onNavigate={go} />);
    fireEvent.click(screen.getByRole('button', { name: /^Go to: / }));
    expect(go).toHaveBeenCalledWith('backlog?entry=12');
  });

  it('of an entry of the backlog opens it where it is, whatever the list was showing', async () => {
    goTo('backlog?entry=2');
    const entry = (o) => ({ description: '', priority: 50, area: null, source: 'operator', failures: 0, ...o });
    page(<BacklogEntries features={{ all: [entry({ id: 1, title: 'To do', status: 'pending' }), entry({ id: 2, title: 'Set apart', status: 'deferred' })], counts: { pending: 1, deferred: 1 } }} />);
    expect(await screen.findByText('Set apart')).toBeInTheDocument();
    expect(await screen.findByRole('textbox', { name: 'Write a comment' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Comments on Set apart' }));
    expect(location.hash).not.toContain('entry');
  });

  it('about another project asks before showing something else under the same number', async () => {
    const [open, stay] = [vi.fn(), vi.fn()];
    const { rerender } = render(<OtherProject project={{ id: 'b', name: 'Blog' }} here="Shop" onOpen={open} onStay={stay} />);
    expect(screen.getByText(/moves the main team there, for everybody/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open Blog' }));
    expect(open).toHaveBeenCalled();
    await usable();
    rerender(<OtherProject project={{ id: 'b' }} here="Shop" onOpen={open} onStay={stay} />);
    expect(screen.queryByRole('button', { name: /^Open/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Stay in Shop' }));
    expect(stay).toHaveBeenCalled();
  });
});

describe('what waits for a person', () => {
  const item = (o) => ({ id: 'question:7', kind: 'question', level: 'soon', title: 'Which browsers?', detail: null, at: now, to: 'context', givenBy: null, note: null, later: null, mayGive: true, ...o });
  const inbox = (items) => ({ inbox: vi.fn(async () => ({ items, counts: { urgent: 0, soon: items.length, whenever: 0 }, unavailable: [] })) });
  const menuOf = async (title) => { fireEvent.click(await screen.findByRole('button', { name: `Other actions: ${title}` })); };

  it('is put off until a morning, and the way back is there', async () => {
    fresh({ ...inbox([item()]), putOff: vi.fn(async () => ({})) });
    page(<Inbox user={{ id: 'me' }} toast={vi.fn()} onNavigate={() => {}} />);
    await menuOf('Which browsers?');
    fireEvent.click(screen.getByRole('button', { name: 'Put it off until tomorrow' }));
    await waitFor(() => expect(api.putOff).toHaveBeenCalledWith('question:7', morningIn(1)));
    await menuOf('Which browsers?');
    fireEvent.click(screen.getByRole('button', { name: 'Until another day…' }));
    const day = await screen.findByLabelText('It comes back on the morning of');
    fireEvent.change(day, { target: { value: day.min } });
    fireEvent.click(screen.getByRole('button', { name: 'Put it off' }));
    await waitFor(() => expect(api.putOff).toHaveBeenLastCalledWith('question:7', morningIn(1)));
  });

  it('what was put off is apart, and can come back', async () => {
    fresh({ ...inbox([item({ later: morningIn(3) })]), putOff: vi.fn(async () => ({})) });
    page(<Inbox user={{ id: 'me' }} toast={vi.fn()} onNavigate={() => {}} />);
    expect(await screen.findByText('Nothing else is waiting for you')).toBeInTheDocument();
    fireEvent.click(screen.getByText('1 thing you put off'));
    await menuOf('Which browsers?');
    fireEvent.click(screen.getByRole('button', { name: 'Bring it back now' }));
    await waitFor(() => expect(api.putOff).toHaveBeenCalledWith('question:7', null));
  });

  it('is given to a person with a word, only by who may', async () => {
    fresh({ ...inbox([item(), item({ id: 'budget', kind: 'budget', title: 'Money', mayGive: false })]), inboxPeople: vi.fn(async () => ({ people: [ANN] })), giveItem: vi.fn(async () => ({})) });
    page(<Inbox user={{ id: 'me' }} toast={vi.fn()} onNavigate={() => {}} />);
    await menuOf('Money');
    expect(screen.queryByRole('button', { name: 'Give it to somebody' })).toBeNull();
    fireEvent.pointerDown(document.body);
    await menuOf('Which browsers?');
    fireEvent.click(screen.getByRole('button', { name: 'Give it to somebody' }));
    fireEvent.change(await screen.findByLabelText('Person'), { target: { value: 'u1' } });
    fireEvent.change(screen.getByLabelText('A word for them (optional)'), { target: { value: 'You know them' } });
    await usable();
    fireEvent.click(screen.getByRole('button', { name: 'Give it' }));
    await waitFor(() => expect(api.giveItem).toHaveBeenCalledWith('question:7', { to: 'u1', note: 'You know them' }));
  });

  it('shows what is mine, whose the rest is, and what was said', async () => {
    fresh(inbox([item({ forUser: 'me', forName: 'Me', givenBy: 'Ann', note: 'Before Friday' }), item({ id: 'question:8', title: 'Another' })]));
    page(<Inbox user={{ id: 'me' }} toast={vi.fn()} onNavigate={() => {}} />);
    expect(await screen.findByText('Before Friday')).toBeInTheDocument();
    expect(screen.getByText('given by Ann')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Only what is yours/ }));
    expect(screen.queryByText('Another')).toBeNull();
  });

  it('a request to open a page is answered with a role, and none is chosen beforehand', async () => {
    const request = { id: 5, page: 'telemetry', need: 'budget.write', person: ANN, roles: [{ id: 'owner', name: 'Owner', builtIn: true, loses: 0 }, { id: 'r9', name: 'Accounts', builtIn: false, loses: 3 }] };
    fresh({ ...inbox([item({ id: 'access:5', kind: 'access', key: '{name} asks to open a page', vars: { name: 'Ann' }, title: 'Ann asks to open a page', detail: 'I watch the costs', to: 'inbox', mayGive: false, request })]), answerAccess: vi.fn(async () => ({ answered: true })) });
    page(<Inbox user={{ id: 'me' }} toast={vi.fn()} onNavigate={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Answer it: Ann asks to open a page' }));
    const box = await screen.findByRole('dialog');
    expect(within(box).getByText('It takes away 3 things they can do now')).toBeInTheDocument();
    expect(within(box).getByRole('button', { name: 'Give this role' })).toBeDisabled();
    await usable();
    fireEvent.click(within(box).getByRole('radio', { name: /Accounts/ }));
    fireEvent.click(within(box).getByRole('button', { name: 'Give this role' }));
    await waitFor(() => expect(api.answerAccess).toHaveBeenCalledWith(5, { answer: '', role: 'r9' }));
  });

  it('opens the very thing where there is an address for it', () => {
    expect(['review:4', 'run:206', 'manager:Quality', 'budget', 'anomaly:slow'].map((id) => placeOf({ id, to: 'elsewhere' }))).toEqual(['review?change=4', 'iterations/206', 'managers?manager=Quality', 'elsewhere', 'elsewhere']);
  });

  it('Monday is always one to come', () => {
    const at = (d) => new Date(2026, 11, d, 23).getTime(); // the 28th is a Monday
    expect([28, 29, 30, 31].map((d) => daysToMonday(at(d)))).toEqual([7, 6, 5, 4]);
    expect(daysToMonday(new Date(2027, 0, 3, 1).getTime())).toBe(1);
    expect(new Date(morningIn(1, at(31))).toString()).toContain('Jan 01 2027 08:00');
  });
});

describe('views shared with the team', () => {
  const view = (o) => ({ id: 'v1', name: 'Late ones', to: 'backlog?status=pending', mine: false, owner: 'Ann', mayChange: false, shared: { everyone: true, roles: [], groups: [] }, ...o });
  const who = { roles: [{ id: 'viewer', name: 'Viewer', builtIn: true }], groups: [{ id: 'g1', name: 'Shop team' }] };

  it('are listed with who shares them, and one becomes mine', async () => {
    fresh({ teamViews: vi.fn(async () => ({ views: [view(), view({ id: 'v2', name: 'Mine', mine: true, owner: null, mayChange: true })], mayShareWith: who })), removeTeamView: vi.fn(async () => ({ removed: true })) });
    page(<SavedViews title="Backlog" />);
    fireEvent.click(screen.getByRole('button', { name: 'Saved views' }));
    const team = await screen.findByRole('region', { name: 'Of the team' });
    expect(within(team).getByRole('link', { name: /Late ones/ })).toHaveAttribute('href', '#/backlog?status=pending');
    expect(within(team).queryByRole('button', { name: 'Stop sharing Late ones' })).toBeNull();
    fireEvent.click(within(team).getByRole('button', { name: 'Keep Late ones among mine' }));
    expect(await screen.findByRole('button', { name: 'Share Late ones' })).toBeInTheDocument();
    fireEvent.click(within(team).getByRole('button', { name: 'Stop sharing Mine' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Stop sharing' }));
    await waitFor(() => expect(api.removeTeamView).toHaveBeenCalledWith('v2'));
  });

  it('one of mine is shared with who I choose', async () => {
    fresh({ teamViews: vi.fn(async () => ({ views: [], mayShareWith: who })), shareView: vi.fn(async () => ({})) });
    goTo('backlog?status=done');
    page(<SavedViews title="Backlog" />);
    fireEvent.click(screen.getByRole('button', { name: 'Saved views' }));
    fireEvent.change(await screen.findByLabelText('Keep this page as'), { target: { value: 'Finished' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Share Finished' }));
    const box = await screen.findByRole('dialog');
    fireEvent.click(await within(box).findByLabelText('Shop team'));
    await usable();
    fireEvent.click(within(box).getByRole('button', { name: 'Share' }));
    await waitFor(() => expect(api.shareView).toHaveBeenCalledWith({ name: 'Finished', to: 'backlog?status=done', shared: { everyone: false, roles: [], groups: ['g1'] } }));
  });
});

describe('what was changed', () => {
  const change = (o) => ({ id: 9, at: now, about: 'rules:checks', by: 'Ann', what: 'changed', changes: [{ what: 'gates.minScore', from: '70', to: '40' }], ...o });

  it('says who, and what it was before', async () => {
    fresh({ history: vi.fn(async () => ({ list: [change(), change({ id: 8, about: 'rules:budget', what: 'changed', changes: [{ what: 'instructions', from: null, to: null, hidden: true }] })], more: false })) });
    page(<ChangeHistory about="rules" parts title="Rules" onClose={() => {}} />);
    expect(await screen.findByText('gates.minScore')).toBeInTheDocument();
    expect(screen.getByText('− 70')).toBeInTheDocument();
    expect(screen.getByText('+ 40')).toBeInTheDocument();
    expect(screen.getByText('It was changed. Your role does not read these words.')).toBeInTheDocument();
    await usable();
    fireEvent.change(screen.getByLabelText('Which part'), { target: { value: 'checks' } });
    await waitFor(() => expect(api.history).toHaveBeenCalledWith('rules:checks', undefined));
  });

  it('goes further back from where it ended', async () => {
    fresh({ history: vi.fn(async (about, before) => (before ? { list: [change({ id: 3, by: 'Bo' })], more: false } : { list: [change()], more: true })) });
    page(<ChangeHistory about="project:shop" title="Shop" onClose={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Show the older ones' }));
    expect(await screen.findByText(/Changed by Bo/)).toBeInTheDocument();
    expect(api.history).toHaveBeenLastCalledWith('project:shop', 9);
    expect(screen.queryByRole('button', { name: 'Show the older ones' })).toBeNull();
  });
});

describe('a page that one’s role does not open', () => {
  it('can be asked for, and the page says that the request is waiting', async () => {
    const mine = [];
    fresh({ accessRequests: vi.fn(async () => ({ mine: [...mine] })), askForAccess: vi.fn(async (b) => { mine.push({ id: 1, page: b.page, need: b.need, at: now, status: 'waiting', answer: null, decidedAt: null }); return mine[0]; }) });
    page(<AskAccess page="telemetry" need="budget.write" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ask to open it' }));
    fireEvent.change(screen.getByLabelText('Why do you need it? (optional)'), { target: { value: 'I watch the costs' } });
    await usable();
    fireEvent.click(screen.getByRole('button', { name: 'Send the request' }));
    expect(await screen.findByText(/Whoever can say yes has your request/)).toBeInTheDocument();
    expect(api.askForAccess).toHaveBeenCalledWith({ page: 'telemetry', need: 'budget.write', why: 'I watch the costs' });
  });

  it('says why it was refused, and lets one ask again', async () => {
    fresh({ accessRequests: vi.fn(async () => ({ mine: [{ id: 1, page: 'telemetry', need: 'budget.write', at: now, status: 'refused', answer: 'Ask Bo', decidedAt: now }] })) });
    page(<AskAccess page="telemetry" need="budget.write" />);
    expect(await screen.findByText(/refused.*Ask Bo/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ask again' })).toBeInTheDocument();
  });
});
