import { useEffect, useRef, useState } from 'react';
import AgentCard from '../src/components/AgentCard.jsx';
import AlsoHere from '../src/components/AlsoHere.jsx';
import AskAccess from '../src/components/AskAccess.jsx';
import Asks from '../src/components/Asks.jsx';
import Banners, { NoticeStrip, PlaceLabel } from '../src/components/Banners.jsx';
import ChangeHistory, { HistoryButton, HistoryList } from '../src/components/ChangeHistory.jsx';
import Comments, { Thread } from '../src/components/Comments.jsx';
import CopyLink from '../src/components/CopyLink.jsx';
import Dialog from '../src/components/Dialog.jsx';
import { CopyCode, Remedy } from '../src/components/Failure.jsx';
import DiffViewer from '../src/components/DiffViewer.jsx';
import Edits, { TheirChanges } from '../src/components/Edits.jsx';
import Icon, { ICON_NAMES } from '../src/components/Icon.jsx';
import Keys from '../src/components/Keys.jsx';
import Menu, { MenuItem, MenuLine, MenuTitle, Segmented } from '../src/components/Menu.jsx';
import Older from '../src/components/Older.jsx';
import OnceOnly from '../src/components/OnceOnly.jsx';
import OtherProject from '../src/components/OtherProject.jsx';
import Period from '../src/components/Period.jsx';
import Pick from '../src/components/Pick.jsx';
import Commented from '../src/components/Said.jsx';
import Sections from '../src/components/Sections.jsx';
import ShareWith, { NOBODY_ELSE } from '../src/components/ShareWith.jsx';
import SignInAgain, { SessionEnding } from '../src/components/SignInAgain.jsx';
import Steps from '../src/components/Steps.jsx';
import TabbedView from '../src/components/TabbedView.jsx';
import Crumbs from '../src/components/shell/Crumbs.jsx';
import { useConfirm } from '../src/components/ConfirmDialog.jsx';
import { ErrorBoundary } from '../src/components/ErrorBoundary.jsx';
import { GatePills, GateRecord } from '../src/components/GateRecord.jsx';
import { Logo, LogoMark } from '../src/components/Logo.jsx';
import { Resource } from '../src/components/Resource.jsx';
import { ToastProvider, useToast } from '../src/components/Toast.jsx';
import { AreaChart, BarChart, Change, Donut, Figures, Kpi, Sparkline } from '../src/components/charts.jsx';
import Overlay from '../src/components/fleet/Overlay.jsx';
import Switch from '../src/components/fleet/Switch.jsx';
import { Panel as MetricPanel } from '../src/components/metrics/parts.jsx';
import { Check, Choices, Field, Kept, Note, Panel, SaveButton, State } from '../src/components/rules/parts.jsx';
import Chips from '../src/components/runs/Chips.jsx';
import FailureCard from '../src/components/runs/FailureCard.jsx';
import PhaseStrip from '../src/components/runs/PhaseStrip.jsx';
import { Scores } from '../src/components/runs/ScoreRing.jsx';
import TaskTimeline from '../src/components/runs/TaskTimeline.jsx';
import Table from '../src/components/table/Table.jsx';
import { PROPOSAL_STATUS, REVIEW_STATUS, RISK, RunStatus, SEVERITY, Score, TRUST, Tag } from '../src/components/runs/pills.jsx';
import More from '../src/components/More.jsx';
import Skeleton from '../src/components/Skeletons.jsx';
import { Ago, CardHead, Churn, Count, Empty, ITER_STATUS, PageHeader, Pill, SeverityPill, Spinner, When } from '../src/components/ui.jsx';
import Differences from '../src/components/rules/Differences.jsx';
import { othersAre } from '../src/looking.js';
import { saveAllTheSame } from '../src/meanwhile.js';
import { ADMIN_PARTS } from '../src/sections.js';
import { signInAgain } from '../src/signInAgain.js';
import { leaving } from '../src/unsaved.js';
import { tell } from '../src/fieldErrors.js';

/**
 * Every shared piece of the interface, in every state it can be in.
 *
 * `{ id, title, from, states: { name: () => element } }`. A state opened over the page (a dialog, a menu, a message)
 * has `over: true` on the piece and is shown in a frame of its own. What is written here is an example, not a text of
 * the product: it stays in English. A piece that is added to one of the shared files has to be added here:
 * `src/catalog.test.jsx` says which are missing.
 */
export const NOW = Date.UTC(2026, 0, 15, 12, 0, 0); // the clock of the catalogue stands still, or no two pictures would be the same
/** What the pieces that ask the server are told. */
export const ANSWERS = {
  '/api/auth/keys': { keys: [
    { id: 1, name: 'Nightly build', endsWith: 'aB3d', scope: 'work', project: 'Shop', expiresAt: NOW + 60 * 864e5, expired: false, usedAt: NOW - 3 * 3600e3 },
    { id: 2, name: 'Status page', endsWith: 'x9Qe', scope: 'read', project: null, expiresAt: NOW - 2 * 864e5, expired: true, usedAt: null },
  ] },
  '/api/comments': {
    people: [{ id: 'u1', name: 'Ann' }, { id: 'u2', name: 'Bo Larsen' }],
    list: [
      { id: 1, by: { id: 'u1', name: 'Ann' }, at: NOW - 5 * 3600e3, mine: false, removed: false, text: 'The discount is taken twice here. @Bo Larsen can you look? https://example.org/rules', named: ['Bo Larsen'], changedAt: null, mayRemove: false },
      { id: 2, by: { id: 'u3', name: 'Cleo' }, at: NOW - 4 * 3600e3, mine: false, removed: true, text: null, named: [], changedAt: null, mayRemove: false },
      { id: 3, by: { id: 'u2', name: 'Bo Larsen' }, at: NOW - 3 * 3600e3, mine: true, removed: false, text: 'It is.\nI sent it back with the test that shows it.', named: [], changedAt: NOW - 2 * 3600e3, mayRemove: true },
    ],
  },
  '/api/company-notices': { changesIn: null, list: [{ id: 'n1', text: 'On Saturday ISL is off from eight to ten, to update the servers.', tone: 'warn', link: 'https://example.org/when', until: NOW + 864e5 }] },
  '/api/access-requests': { mine: [
    { id: 1, page: 'costs', need: 'budget.write', at: NOW - 3600e3, status: 'waiting', answer: null, decidedAt: null },
    { id: 2, page: 'governance', need: 'governance.write', at: NOW - 48 * 3600e3, status: 'refused', answer: 'Ask me on Monday', decidedAt: NOW - 3600e3 },
  ] },
  '/api/history': { more: false, list: [
    { id: 2, at: NOW - 3600e3, about: 'rules:checks', by: 'Ann', what: 'changed', changes: [{ what: 'gates.minScore', from: '70', to: '80' }, { what: 'gates.coverage', from: null, to: 'enforce' }] },
    { id: 1, at: NOW - 30 * 3600e3, about: 'rules:goal', by: 'Bo Larsen', what: 'changed', changes: [{ what: 'text', from: null, to: null, hidden: true }] },
  ] },
};
const none = () => {};
function Looking() {
  useEffect(() => { othersAre({ about: 'review:4', people: [{ id: 'u1', name: 'Ann' }, { id: 'u2', name: 'Bo Larsen' }] }); return () => othersAre(null); }, []);
  return <AlsoHere about="review:4" />;
}
const row = (...items) => <div className="flex flex-wrap items-center gap-3">{items.map((x, i) => <span key={i}>{x}</span>)}</div>;
const LONG = 'Read the list of orders one page at a time instead of loading all of them, which takes nine seconds for the largest customers';

/** Keeps what is chosen, so that a control in the catalogue can be tried. */
function Held({ start, children }) {
  const [v, set] = useState(start);
  return children(v, set);
}
/** Fields with what is wrong written under them: alone, in a row with something else, one of our lists. */
function Wrong() {
  const box = useRef(null);
  const [day, setDay] = useState('30');
  useEffect(() => { ['This cannot be empty.', 'Not more than 365.', 'Choose one.'].forEach((why, i) => tell(box.current.querySelectorAll('input')[i], why)); }, []);
  return (
    <form ref={box} className="max-w-sm space-y-3">
      <Field label="Name"><input className="input" /></Field>
      <Field label="How long it lasts" hint="Then it stops by itself."><span className="flex items-center gap-2"><input className="input w-24" value={day} onChange={(e) => setDay(e.target.value)} /> days</span></Field>
      <Field label="Agent"><Pick value="" onChange={none} placeholder="Choose an agent" options={MANY} /></Field>
    </form>
  );
}
/** Presses the first button inside, once: some states exist only after somebody has done something. */
function Pressed({ children, find = 'button' }) {
  const box = useRef(null);
  useEffect(() => { box.current.querySelector(find)?.click(); }, [find]);
  return <div ref={box}>{children}</div>;
}
function Ask(props) {
  const [confirm, ui] = useConfirm();
  useEffect(() => { confirm(props); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return ui;
}
/** A form that somebody has already changed. `then` happens after that. */
function Changed({ then }) {
  const saved = { least: '70', hosts: 'a.example\nb.example', test: false };
  const [v, set] = useState(saved);
  useEffect(() => { set({ least: '80', hosts: 'b.example\nc.example', test: true }); const t = then && setTimeout(then, 50); return () => clearTimeout(t); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <form className="card space-y-3 p-4">
      <Field label="Minimum score"><input className="input w-28" value={v.least} onChange={(e) => set({ ...v, least: e.target.value })} /></Field>
      <Field label="Approved servers"><textarea className="input" rows={2} value={v.hosts} onChange={(e) => set({ ...v, hosts: e.target.value })} /></Field>
      <Check label="Ask for a test" checked={v.test} onChange={(test) => set({ ...v, test })} />
      <div className="flex flex-wrap gap-2"><button type="button" className="btn-primary">Save</button><Edits dirty={JSON.stringify(v) !== JSON.stringify(saved)} onUndo={() => set(saved)} /></div>
    </form>
  );
}
/** What the application asks by itself, asked once. */
function Asked({ about, children }) {
  useEffect(() => { about(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return children;
}
const ANN = { id: 'u1', email: 'ann@example.com', name: 'Ann' };
function Said({ messages }) {
  const toast = useToast();
  useEffect(() => { messages.forEach(([text, o]) => toast(text, { ttl: 0, ...o })); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
const Broken = ({ message }) => { throw new Error(message); };

const HISTORY = Array.from({ length: 24 }, (_, i) => ({ id: i + 1, score: 60 + ((i * 7) % 35), files: 2 + (i % 6) }));
const PEOPLE = Array.from({ length: 40 }, (_, i) => ({ id: i + 1, name: i % 9 ? `Entry ${i + 1}` : LONG, runs: (i * 37) % 100, last: i % 5 ? `${i} h ago` : null }));
const COLUMNS = [{ key: 'name', label: 'Name', main: true }, { key: 'runs', label: 'Runs', num: true, total: 'sum' }, { key: 'last', label: 'Last time' }];
const DIFF = `diff --git a/src/basket.js b/src/basket.js
--- a/src/basket.js
+++ b/src/basket.js
@@ -1,5 +1,6 @@
 export function total(list) {
-  return list.reduce((n, x) => n + x.price, 0);
+  // An item without a price counts for nothing.
+  return list.reduce((n, x) => n + (x.price ?? 0), 0);
 }
 
 export const empty = [];
diff --git a/test/basket.test.js b/test/basket.test.js
new file mode 100644
--- /dev/null
+++ b/test/basket.test.js
@@ -0,0 +1,2 @@
+import { total } from '../src/basket.js';
+test('no price', () => assert.equal(total([{}]), 0));
`;
const PHASES = ['research', 'plan', 'implement', 'review', 'security', 'regression', 'test', 'workbench'];
const phases = (last, status) => PHASES.slice(0, last).map((phase, i) => ({ id: i, phase, status: i === last - 1 ? status : 'ok', score: i > 2 ? 80 + i : null, summary: 'done' }));
const SCORES = { review: 88, security: 90, regression: 58, test: 85, workbench: null, total: 74 };
const RULE = { weights: { review: 20, security: 20, regression: 30, test: 15, workbench: 15 }, floors: { review: 70 }, bar: 60 };
const MANY = [['security', 'Security Auditor'], ['tests', 'Test Writer'], ['ux', 'UX Reviewer'], ['backend', 'Backend Reviewer'], ['data', 'Data Keeper'], ['docs', 'Documentation Writer'], ['speed', 'Performance Reviewer'], ['release', 'Release Manager'], ['access', 'Accessibility Reviewer'], ['long', LONG]]
  .map(([value, label], i) => ({ value, label, hint: `${value}-agent`, group: i < 5 ? 'Reviewers' : 'Others', disabled: value === 'data' }));
const AGENT = { id: 'security', name: 'Security Auditor', description: 'Finds secrets, missing checks and unsafe calls.', enabled: true };
const card = (props) => <div className="max-w-sm"><AgentCard agent={AGENT} onOpen={none} onRun={none} onToggle={none} {...props} /></div>;
const failure = (kind, title) => ({ id: 7, resumable: kind !== 'infrastructure', restarts: 1, filesChanged: 3, additions: 40, deletions: 10, failure: { kind, title, explanation: 'Two tests that passed before this change do not pass any more.', remedy: 'Read the output of the tests, then restart.', resumeFrom: 'implement' } });
const task = (id, agent, from, to, status = 'done') => ({ id, title: id === 2 ? LONG : `Task ${id}`, agent, status, startedAt: NOW - from * 60e3, finishedAt: to == null ? null : NOW - to * 60e3 });

export const PIECES = [
  { id: 'buttons', title: 'Buttons', from: 'src/index.css', states: {
    ready: () => row(...['btn-primary', 'btn-secondary', 'btn-ghost', 'btn-success', 'btn-danger'].map((c) => <button type="button" className={c}>{c.slice(4)}</button>)),
    'with an icon': () => row(<button type="button" className="btn-primary"><Icon name="play" /> Start</button>, <button type="button" className="btn-ghost" aria-label="More"><Icon name="more" /></button>),
    busy: () => row(<button type="button" className="btn-primary" disabled><Spinner /> Saving</button>),
    disabled: () => row(...['btn-primary', 'btn-ghost', 'btn-danger'].map((c) => <button type="button" className={c} disabled>{c.slice(4)}</button>)),
  } },
  { id: 'fields', title: 'Fields', from: 'src/index.css', states: {
    empty: () => <div className="max-w-sm"><input className="input" aria-label="Name" placeholder="A name" /></div>,
    filled: () => <div className="max-w-sm space-y-2"><input className="input" aria-label="Name" defaultValue="Shop" /><select className="input" aria-label="Role" defaultValue="b"><option value="a">Viewer</option><option value="b">Owner</option></select><textarea className="input" rows={2} aria-label="Notes" defaultValue="Two lines of notes" /></div>,
    disabled: () => <div className="max-w-sm"><input className="input" aria-label="Name" defaultValue="Shop" disabled /></div>,
  } },
  { id: 'table', title: 'Table', from: 'src/components/table/Table.jsx', states: {
    filled: () => <Table id="catalogue-filled" name="Entries" rows={PEOPLE} columns={COLUMNS} maxHeight="20rem" step={20} onOpen={none} />,
    'some rows ticked': () => <Pressed find="tbody input"><Table id="catalogue-ticked" name="Entries" rows={PEOPLE.slice(0, 4)} columns={COLUMNS} actions={[{ label: 'Delete', icon: 'trash', run: none }]} /></Pressed>,
    'with the filters': () => <Pressed find="button[aria-expanded]"><Table id="catalogue-filters" name="Entries" rows={PEOPLE.slice(0, 5)} columns={COLUMNS} /></Pressed>,
    'without tools': () => <Table plain name="Entries" rows={PEOPLE.slice(0, 3)} columns={COLUMNS} />,
    empty: () => <Table id="catalogue-empty" name="Entries" rows={[]} columns={COLUMNS} />,
  } },
  { id: 'when', title: 'How long ago', from: 'src/components/ui.jsx', states: { known: () => <When ts={NOW - 3 * 3600e3} />, never: () => <When ts={null} />, 'in a sentence': () => <p className="text-body">Read <Ago ts={NOW - 26 * 3600e3} /> by Ann</p> } },
  { id: 'icons', title: 'Icons', from: 'src/components/Icon.jsx', states: {
    all: () => <ul className="grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-2">{ICON_NAMES.map((n) => <li key={n} className="flex items-center gap-2 text-note text-slate-400"><span className="text-title text-slate-200"><Icon name={n} /></span>{n}</li>)}</ul>,
  } },
  { id: 'logo', title: 'Logo', from: 'src/components/Logo.jsx', states: { whole: () => <Logo />, alone: () => row(<LogoMark />, <LogoMark size={48} tone="cream" />) } },
  { id: 'words', title: 'Words that say a state', from: 'src/components/runs/pills.jsx', states: {
    'how a run ended': () => row(...Object.keys(ITER_STATUS).map((s) => <RunStatus status={s} />)),
    'where a proposal is': () => row(...Object.values(PROPOSAL_STATUS).map((o) => <Tag of={{ x: o }} is="x" />)),
    'how serious': () => row(...Object.keys(SEVERITY).map((s) => <SeverityPill severity={s} />), ...Object.keys(RISK).map((s) => <Tag of={RISK} is={s} />)),
    'how trusted': () => row(...Object.keys(TRUST).map((s) => <Tag of={TRUST} is={s} />), ...Object.keys(REVIEW_STATUS).map((s) => <Tag of={REVIEW_STATUS} is={s} />)),
    marks: () => row(<Score value={92} />, <Score value={65} />, <Score value={31} />, <Churn additions={40} deletions={10} />, <State ok>On</State>, <State>Off</State>),
    'the five meanings': () => row(...['good', 'warn', 'bad', 'info', 'quiet'].map((tone) => <Pill tone={tone}>{tone}</Pill>), <Pill icon="lock">closed</Pill>, <Pill asIs>gpt-oss</Pill>),
    counts: () => row(<Count n={3} tone="alert" />, <Count n={12} tone="warn" />, <Count n={250} />),
  } },
  { id: 'headings', title: 'Headings', from: 'src/components/ui.jsx', states: {
    page: () => <PageHeader title="Backlog" subtitle="What the agents will work on next."><button type="button" className="btn-primary">Add an entry</button></PageHeader>,
    card: () => <section className="card"><CardHead title="Run by run"><span className="text-note text-slate-500">the last 20</span></CardHead><p className="p-3 text-body">What the card holds.</p></section>,
  } },
  { id: 'waiting', title: 'Nothing yet, waiting, broken', from: 'src/components/Resource.jsx', states: {
    waiting: () => <Resource loading />,
    empty: () => <Resource data={[]} emptyIcon="inbox" emptyTitle="Nothing here" emptyHint="It fills up when the first run ends." />,
    broken: () => <Resource error={new Error('The server did not answer')} refetch={none} />,
    'broken, with what can be done': () => <Resource error={Object.assign(new Error('Your role in this project does not allow this.'), { status: 403 })} refetch={none} />,
    'broken by a fault of ISL': () => <Resource error={Object.assign(new Error('Something went wrong inside ISL. The log says what.'), { status: 500, code: 'K7PM-2XQD' })} refetch={none} />,
    'what can be done, by itself': () => <p className="text-body text-bad">ISL does not answer<Remedy error={Object.assign(new Error('ISL does not answer'), { unreachable: true })} /></p>,
    'a code to copy': () => <CopyCode text="K7PM-2XQD" label="Copy the code K7PM-2XQD" />,
    ready: () => <Resource data={['one']}>{(d) => <p className="text-body">{d[0]}</p>}</Resource>,
    ...Object.fromEntries(['lines', 'list', 'table', 'cards', 'figures', 'form'].map((shape) => [`waiting: ${shape}`, () => <Skeleton shape={shape} rows={3} />])),
    'other actions': () => <More of="Shop" actions={[{ label: 'Correct', icon: 'edit', onClick: none }, { label: 'Switch off', icon: 'power', onClick: none, hint: 'It stays here, and is not used' }, { label: 'Remove', icon: 'trash', onClick: none, danger: true }]} />,
    'empty with a text': () => <Empty>Choose a run on the left.</Empty>,
    'a page that crashed': () => <ErrorBoundary><Broken message="Cannot read the runs of null" /></ErrorBoundary>,
  } },
  { id: 'notes', title: 'Notes', from: 'src/components/rules/parts.jsx', states: Object.fromEntries([
    ...['info', 'good', 'warn', 'bad'].map((t) => [t, () => <Note tone={t}><p>{LONG}</p></Note>]),
    ['sealed', () => <Kept seal={{ archived: 1200, file: '/data/archive/audit-2026-01.jsonl' }} />],
  ]) },
  { id: 'forms', title: 'Forms', from: 'src/components/rules/parts.jsx', states: {
    panel: () => <Panel title="Tests on new code" subtitle="How much of the code a change adds must be run by a test." state={<State ok>On</State>} action={<SaveButton dirty label="Save" />}><Field label="Minimum covered, in %" hint="The suggested value is 50%."><input className="input" defaultValue="50" /></Field></Panel>,
    choices: () => <Held start="b">{(v, set) => <Choices legend="Mode" value={v} onChange={set} options={[{ value: 'a', label: 'Off', hint: 'Nothing is measured.' }, { value: 'b', label: 'Report only', hint: 'Nothing is stopped.' }]} />}</Held>,
    'choices, disabled': () => <Choices legend="Mode" value="a" disabled onChange={none} options={[{ value: 'a', label: 'Off' }, { value: 'b', label: 'On' }]} />,
    checks: () => <Held start>{(v, set) => <div className="space-y-2"><Check label="Repair by itself" hint="Three times at most." checked={v} onChange={set} /><Check label="Not now" checked={false} disabled onChange={none} /></div>}</Held>,
    switches: () => <Held start>{(v, set) => row(<Switch checked={v} onChange={set} label="Turn off" />, <Switch checked={false} onChange={none} label="Turn on" />, <Switch checked disabled onChange={none} label="Cannot change" />)}</Held>,
    'not right': () => <Wrong />,
    'one out of many': () => <Held start="security">{(v, set) => <div className="max-w-sm"><Field label="Agent"><Pick value={v} onChange={set} options={MANY} /></Field></div>}</Held>,
    'one out of a few': () => <Held start="">{(v, set) => <div className="max-w-sm"><Field label="Agent"><Pick value={v} onChange={set} placeholder="Choose an agent" options={MANY.slice(0, 4)} /></Field></div>}</Held>,
    saving: () => row(<SaveButton dirty />, <SaveButton dirty busy />, <SaveButton />),
    'shown once': () => <div className="max-w-sm"><OnceOnly label="Codes" lines={['AAAA-1111', 'BBBB-2222', 'CCCC-3333', 'DDDD-4444']} /></div>,
  } },
  { id: 'choosing', title: 'Choosing what to see', from: 'src/components/runs/Chips.jsx', states: {
    chips: () => <Held start="all">{(v, set) => <Chips label="Filter" value={v} onChange={set} options={[{ id: 'all', label: 'All', count: 26 }, { id: 'kept', label: 'Landed', count: 19 }, { id: 'none', label: 'No changes', count: 0 }]} />}</Held>,
    period: () => row(<Period />, <Period today onToday={none} />),
    segmented: () => <div className="max-w-sm"><Held start="dark">{(v, set) => <Segmented label="Theme" value={v} onChange={set} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />}</Held></div>,
    tabs: () => <div className="h-40"><TabbedView label="Example" active="a" tabs={[{ id: 'a', label: 'Right now', icon: 'pulse', badge: { n: 3, tone: 'warn' }, render: () => <p className="text-body">The first page</p> }, { id: 'b', label: 'Today', icon: 'calendar', render: () => <p className="text-body">The second page</p> }]} /></div>,
    older: () => <><Older onMore={none} /><Older loading onMore={none} /></>,
  } },
  { id: 'moving', title: 'Moving around', from: 'src/components', states: {
    'where one is': () => <Crumbs project="Shop" places={[{ label: 'Runs', to: 'runs' }, { label: 'All runs', to: 'iterations' }, { label: '#206', to: 'iterations/206' }]} />,
    'from one to the next': () => <Held start={2}>{(v, set) => <Steps ids={[1, 2, 3]} current={v} onGo={set} />}</Held>,
    'a page of many parts': () => <Held start="users">{(v, set) => <Sections label="Section" groups={ADMIN_PARTS} current={v} onGo={set}><Panel title="People">{LONG}</Panel></Sections>}</Held>,
  } },
  { id: 'charts', title: 'Charts', from: 'src/components/charts.jsx', states: {
    lines: () => <AreaChart data={HISTORY} series={[{ key: 'score', accent: 'info', label: 'Score' }]} max={100} label="Score, run by run" at={(_, i) => `#${i + 1}`} goal={{ value: 60, label: 'Lowest to be kept' }} />,
    'no figures': () => <AreaChart data={[]} series={[]} label="Score" />,
    bars: () => <BarChart label="Average of each check" max={100} rows={[{ label: 'Review', value: 77, accent: 'info' }, { label: 'Security', value: 90, accent: 'good' }, { label: 'Tests', value: 42, accent: 'bad' }]} />,
    donut: () => <Donut label="How the runs ended" centerValue="26" centerLabel="runs" segments={[{ label: 'committed', value: 19, accent: 'good' }, { label: 'rolled back', value: 4, accent: 'warn' }, { label: 'error', value: 3, accent: 'bad' }]} />,
    figure: () => <Figures><Kpi about="kept-share" label="Runs that kept their changes" value={73} unit="%" sub="19 of 26" accent="good" icon="check" change={{ now: 73, before: 61, better: 'up', points: true }} /><Kpi label="Average score" value="—" /><Kpi label="Health" value={78} unit="/ 100" spark={HISTORY.map((h) => h.score)} accent="info" /></Figures>,
    'against before': () => row(<Change now={78} before={71} better="up" points />, <Change now={42} before={30} better="down" />, <Change now={9} before={9} />, <Change now={1200} before={900} />),
    'small line': () => <Sparkline label="Score" data={HISTORY.map((h) => h.score)} accent="good" />,
    panel: () => <MetricPanel title="Health over time" note="the last 30 days" onOpen={none} openLabel="Codebase health"><p className="text-body">What the panel holds.</p></MetricPanel>,
  } },
  { id: 'run', title: 'A run', from: 'src/components/runs', states: {
    marks: () => <Scores scores={SCORES} rule={RULE} phases={phases(8, 'ok')} />,
    'where the mark comes from': () => <Pressed><Scores scores={SCORES} rule={RULE} phases={phases(8, 'ok')} /></Pressed>,
    'steps, going on': () => <PhaseStrip phases={phases(3, 'running')} live />,
    'steps, cut short': () => <PhaseStrip phases={phases(4, 'running')} />,
    'steps, failed': () => <PhaseStrip phases={phases(7, 'error')} />,
    'the change is wrong': () => <FailureCard it={failure('implementation', 'The tests failed')} onRestart={none} />,
    'the machine got in the way': () => <FailureCard it={failure('infrastructure', 'The model did not answer')} onRestart={none} />,
    'who worked when': () => <TaskTimeline savedMs={90_000} waves={[{ wave: 1, tasks: [0, 1], waits: [] }, { wave: 2, tasks: [2], waits: [{ index: 2, why: 'file', for: 0, file: 'src/basket.js' }] }]} tasks={[task(1, 'security', 30, 20), task(2, 'ux', 30, 12), task(3, 'tests', 12, 4, 'failed')]} />,
  } },
  { id: 'checks', title: 'What the checks found', from: 'src/components/GateRecord.jsx', states: {
    good: () => row(<GatePills gates={{ coverage: { applicable: true, pass: true, pct: 92, mode: 'enforce' }, behaviour: { checked: true, summary: 'same' }, mutation: { checked: true, noticed: 3, tried: 3 } }} />),
    bad: () => row(<GatePills gates={{ coverage: { applicable: true, pass: false, pct: 12, mode: 'enforce' }, behaviour: { veto: true, summary: 'one test fails' }, mutation: { checked: true, noticed: 1, tried: 3 } }} />),
    'in full': () => <GateRecord gates={{}} detail={{ coverage: { applicable: true, pass: false, pct: 40, executable: 20, floor: 50, mode: 'advisory', files: [{ file: 'src/basket.js', pct: 40, missedTotal: 12, missedLines: [3, 4] }] }, mutation: { checked: true, noticed: 1, tried: 2, mode: 'advisory', missed: [{ file: 'src/basket.js', line: 4, what: '>' }] }, behaviour: { checked: true, summary: 'No test changed its result.' } }} />,
  } },
  { id: 'diff', title: 'A difference', from: 'src/components/DiffViewer.jsx', states: {
    'two files': () => <div className="h-96"><DiffViewer diff={DIFF} showBlast={false} /></div>,
    empty: () => <div className="h-24"><DiffViewer diff="" showBlast={false} /></div>,
  } },
  { id: 'agent', title: 'An agent', from: 'src/components/AgentCard.jsx', states: {
    ready: () => card({ model: 'qwen3-coder:30b', record: { attempts: 9, landed: 7 }, lastRun: { startedAt: NOW - 3 * 3600e3 }, toReview: 2 }),
    working: () => card({ isRunning: true, liveThought: 'Reading src/basket.js: the price is used before it is checked.' }),
    'in the queue': () => card({ isQueued: true }),
    off: () => card({ agent: { ...AGENT, enabled: false } }),
    'only judges': () => card({ agent: { ...AGENT, custom: { theme: 'security', role: 'reviews', called: { times: 12, points: 5, at: NOW } } } }),
  } },
  { id: 'dialog', title: 'Dialogs', from: 'src/components/Dialog.jsx', over: true, states: {
    plain: () => <Dialog title="Rename the project" message="Nothing else changes." onClose={none}><input className="input mt-3" aria-label="Name" defaultValue="Shop" /></Dialog>,
    question: () => <Ask title="Delete this entry?" message="It can be brought back for a few minutes." confirmLabel="Delete" />,
    'question with a word': () => <Ask title="Delete the project?" message={LONG} typed="SHOP" confirmLabel="Delete" />,
    window: () => <Overlay label="Add an entry" onClose={none}><h2 className="page-title">Add an entry</h2><p className="page-sub">What should the agents do?</p></Overlay>,
    side: () => <Overlay label="Security Auditor" side onClose={none}><div className="p-4"><h2 className="page-title">Security Auditor</h2></div></Overlay>,
    keys: () => <Keys onClose={none} />,
  } },
  { id: 'together', title: 'More than one person at the same work', from: 'src/components/Comments.jsx', states: {
    comments: () => <Thread about="run:206" />,
    'comments, folded in a panel': () => <Comments about="run:206" />,
    'how many': () => row(<Commented n={1} />, <Commented n={12} />),
    'nobody else is looking': () => <AlsoHere about="run:206" />,
    'two others are looking': () => <Looking />,
    'the address of a thing': () => <CopyLink to="iterations/206" />,
    'about another project': () => <OtherProject project={{ id: 'blog', name: 'Blog' }} here="Shop" onOpen={none} onStay={none} />,
    'a page to ask for': () => <AskAccess page="telemetry" need="project.read" />,
    'a page asked for': () => <AskAccess page="costs" need="budget.write" />,
    'a page refused': () => <AskAccess page="governance" need="governance.write" />,
    'who else sees it': () => <ShareWith shared={{ ...NOBODY_ELSE, roles: ['viewer'] }} mayShareWith={{ roles: [{ id: 'viewer', name: 'Viewer', builtIn: true }, { id: 'r9', name: 'Accounts', builtIn: false }], groups: [{ id: 'g1', name: 'Shop team' }] }} onChange={none} hint="Others see the page, and in it what their role shows." />,
    'before and after': () => <Differences changes={[{ what: 'gates.minScore', from: '70', to: '80' }, { what: 'notes', from: null, to: 'Never on a Friday' }, { what: 'text', from: null, to: null, hidden: true }]} />,
    'who changed what': () => <><HistoryButton about="rules" title="What was changed" /><HistoryList about="rules" /></>,
  } },
  { id: 'history', title: 'What was changed', from: 'src/components/ChangeHistory.jsx', over: true, states: {
    panel: () => <ChangeHistory about="rules" parts title="What was changed in the rules" onClose={none} />,
  } },
  { id: 'safe', title: 'Before something is saved', from: 'src/components/Edits.jsx', states: {
    'what changes': () => <Changed />,
    'what somebody else did meanwhile': () => <TheirChanges list={ANSWERS['/api/history'].list.slice(0, 1)} />,
  } },
  { id: 'asks', title: 'Asked before it is lost', from: 'src/components/Asks.jsx', over: true, states: {
    leaving: () => <><Asks /><Changed then={() => leaving(none)} /></>,
    'over somebody else': () => <Asked about={() => saveAllTheSame(ANSWERS['/api/history'].list.slice(0, 1))}><Asks /></Asked>,
    'the session has ended': () => <Asked about={() => signInAgain()}><SignInAgain user={ANN} onEnter={none} onLeave={none} /></Asked>,
    'the session is about to end': () => <Asked about={() => signInAgain({ soon: true })}><SignInAgain user={{ ...ANN, company: { name: 'Acme' } }} onEnter={none} onLeave={none} /></Asked>,
  } },
  { id: 'top', title: 'At the top of every page', from: 'src/components/Banners.jsx', states: {
    'a message of the company': () => <div className="space-y-2">{['info', 'warn', 'bad'].map((tone) => <NoticeStrip key={tone} tone={tone} text="On Saturday ISL is off from eight to ten." link="https://example.org/when" onClose={none} />)}</div>,
    'the session is about to end': () => <SessionEnding endsAt={NOW + 4 * 60e3} onLook={none} />,
    'as another role, and all together': () => <Banners user={{ ...ANN, asRole: { id: 'viewer', name: 'viewer', builtIn: true } }} endsAt={NOW + 60e3} onLook={none} />,
    'which ISL this is': () => row(...[['Production', 'bad'], ['Test', 'warn'], ['Training', 'info'], ['Copy of Monday', 'good']].map(([name, tone]) => <PlaceLabel key={name} place={{ name, tone }} />)),
  } },
  { id: 'menu', title: 'Menu', from: 'src/components/Menu.jsx', over: true, states: {
    open: () => <Pressed><Menu trigger="Actions" label="Actions">{() => <><MenuTitle>This run</MenuTitle><MenuItem icon="restart" label="Restart" hint="From the last step that went well" /><MenuItem icon="pin" label="Keep it at the top" active /><MenuLine /><MenuItem icon="trash" label="Delete" tone="danger" /><MenuItem icon="lock" label="Not allowed" disabled /></>}</Menu></Pressed>,
  } },
  { id: 'messages', title: 'Messages', from: 'src/components/Toast.jsx', over: true, states: {
    all: () => <ToastProvider><Said messages={[['Saved', { type: 'success' }], ['The entry was deleted', { type: 'info', undo: none }], [LONG, { type: 'warn', title: 'Careful' }], ['The server did not answer', { type: 'error' }]]} /></ToastProvider>,
  } },
];
