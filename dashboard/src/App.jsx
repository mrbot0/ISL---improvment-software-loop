import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDashboardStore } from './store.js';
import { useHashRoute, useKeyboard, useTheme, useLook, useDensity, useAuth, useLocalStorage, usePreferences, useResource, invalidateResource } from './hooks.js';
import { SAFETY_NET_MS, keysForEvent } from './liveKeys.js';
import { api } from './api.js';
import { linksAreAbout, useLinkProject } from './links.js';
import { useOpened } from './opened.js';
import { useZone } from './dates.js';
import { isSilent } from './quiet.js';
import { onPushLink, turnOffPush } from './push.js';
import { showTeam, shownTeam } from './team.js';
import { usePref } from './prefs.js';
import { useCompanyLook, wear } from './companyLook.js';
import { leaving } from './unsaved.js';
import { Arriving } from './components/Skeletons.jsx';
import { Spinner } from './components/ui.jsx';
import { useToast } from './components/Toast.jsx';
import { useConfirm } from './components/ConfirmDialog.jsx';
import { startRun } from './runEstimate.jsx';
import CommandPalette from './components/CommandPalette.jsx';
import ActivitySpotlight from './components/ActivitySpotlight.jsx';
import LiveAnnouncer from './components/LiveAnnouncer.jsx';
import Chat from './components/Chat.jsx';
import AskAccess from './components/AskAccess.jsx';
import OtherProject from './components/OtherProject.jsx';
import ProposalDetail from './components/ProposalDetail.jsx';
import Login from './components/Login.jsx';
import ComingBack from './components/ComingBack.jsx';
import ConnectEditor, { useAskedByAnEditor } from './components/ConnectEditor.jsx';
import MustChange from './components/MustChange.jsx';
import { MustEnrol } from './components/SecondFactor.jsx';
import TabbedView from './components/TabbedView.jsx';
import Sidebar from './components/shell/Sidebar.jsx';
import Topbar from './components/shell/Topbar.jsx';
import BottomBar from './components/shell/BottomBar.jsx';
import { ClosedToYou, Shortcuts, ShutdownScreen, Splash } from './components/shell/Screens.jsx';
import PasswordAgain from './components/PasswordAgain.jsx';
import SignInAgain from './components/SignInAgain.jsx';
import Asks from './components/Asks.jsx';
import Banners from './components/Banners.jsx';
import { ErrorBoundary } from './components/ErrorBoundary.jsx';
import { opened, start as startReports } from './browserReports.js';
import { applyDashboardConfig } from './nav.js';
import { pageOf } from './pages.js';
import { placesOf, usePlace } from './places.js';
import { recentOf, visited } from './recent.js';
import { useNews } from './whatsNew.js';
import { lazyView } from './lazyView.js';
import { settingsFor } from './settingsIndex.js';
import { usePageKeys } from './pageKeys.js';
import { useArrival } from './arrive.js';
import { t as tr, useLocale } from './i18n.js';
import { resolveRoute, routeFor } from './merged.js';
import { SHAPES, TAB_VIEWS } from './tabViews.jsx';
import { anyRight, hasRight, roleName } from './rights.js';
import { backWhereOneWas, forgetTheWord, signInWord } from './signInWord.js';

/**
 * The frame of the application: who is signed in, where they are, and the live state every page reads.
 * What the pages are is in `pages.js`, how each tab is drawn in `tabViews.jsx`.
 */
export default function App() {
  const auth = useAuth();
  const theming = useTheme(); // from here, and not inside: the page to sign in on has a theme too
  // Back from the sign-in of the company: with a word, when there is something to say about it.
  const [word, setWord] = useState(() => { const w = signInWord(); if (!w) backWhereOneWas(); return w; });
  const [asked, notNow] = useAskedByAnEditor();
  if (!auth.ready) return <Splash>{tr('starting ISL…')}</Splash>;
  if (!auth.user) return <Login onLogin={auth.login} onEntered={() => { setWord(null); return auth.refresh(); }} />;
  // Signed in already: this is the small window where somebody showed again that it is them.
  if (word && word !== 'code') return <ComingBack word={word} onGoOn={() => { forgetTheWord(); backWhereOneWas(); setWord(null); }} />;
  if (auth.user.mustEnrol) return <MustEnrol user={auth.user} onDone={auth.refresh} onLogout={auth.logout} />;
  if (auth.user.mustChangePassword) return <MustChange user={auth.user} onDone={auth.refresh} onLogout={auth.logout} />;
  return (
    <>
      {asked ? <ConnectEditor asked={asked} user={auth.user} onNo={notNow} /> : <Dashboard user={auth.user} theming={theming} endsAt={auth.endsAt} onLook={auth.lookAgain} onLogout={() => leaving(auth.logout)} onUnauthorized={() => auth.setUser(null)} />}
      <PasswordAgain user={auth.user} />
      <SignInAgain user={auth.user} onEnter={auth.enter} onLeave={() => auth.setUser(null)} />
      <Asks />
    </>
  );
}

// Read by few, and not often: they come when somebody asks for them.
const PageHelp = lazyView(() => import('./components/shell/PageHelp.jsx'));
const WhatsNew = lazyView(() => import('./components/shell/WhatsNew.jsx'));
const NO_PROJECTS = { list: [], active: null, access: null };

function Dashboard({ user, theming, endsAt, onLook, onLogout, onUnauthorized }) {
  const toast = useToast();
  /*
   * Called once for each event as it arrives. It says what the event made stale (`liveKeys.js`), so
   * every mounted view that uses that data refetches at once, and whether the operator should be told.
   * Reading the event list instead re-announced old runs at every page load, and then stopped
   * announcing anything: stored events are numbered and the others are not, and the two were compared.
   */
  const quiet = useRef(null);
  quiet.current = usePref('quiet', null)[0];
  const store = useDashboardStore({
    onUnauthorized,
    onEvent: (e) => {
      for (const key of keysForEvent(e)) invalidateResource(key);
      const message = toastFor(e);
      if (message && !isSilent(quiet.current)) toast(message.text, { type: message.type, title: message.title });
    },
  });
  const { control, proposals, managers, events, wsStatus, iteration, notifications, repo, ready, error, activeRun } = store;
  const [view, setView] = useHashRoute('overview');
  const { theme, shown: shownTheme, toggle: toggleTheme, setTheme } = theming;
  useLook();
  const [density, toggleDensity, setDensity] = useDensity();
  const [locale, setLocale] = useLocale(); // re-render on language change
  useZone(); // and when the hours are read in another place
  const [collapsed, setCollapsed] = useLocalStorage('isl.sidebar', false);
  const [openId, setOpenId] = useOpened('proposal');
  const [chatOpen, setChatOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [aside, setAside] = useState(null); // 'help' | 'news'
  const [busy, setBusy] = useState(false);
  const [confirm, confirmUI] = useConfirm();
  const actions = { ...store.actions, runIteration: () => startRun({ run: store.actions.runIteration, confirm }) };
  const mayAdminister = anyRight(user);

  const loaded = useResource('projects', api.projects, { interval: SAFETY_NET_MS });
  const lastProjects = useRef(NO_PROJECTS);
  if (loaded.data) lastProjects.current = loaded.data; // the switcher keeps its list while it is asked again
  const projects = lastProjects.current;
  // Until the server has said it, nothing is hidden: it refuses what is not allowed, and says why.
  const allowed = projects.access?.capabilities;
  const can = useCallback((capability) => !allowed || allowed.includes(capability), [allowed?.join()]); // eslint-disable-line react-hooks/exhaustive-deps

  // A link says which project it is about: under the same number, another one has another run.
  const [linked, forgetLink] = useLinkProject();
  const active = projects.active?.id;
  useEffect(() => { linksAreAbout(active); if (linked && linked === active) forgetLink(); }, [active, linked, forgetLink]);
  const elsewhere = linked && active && linked !== active ? projects.list.find((p) => p.id === linked) ?? { id: linked } : null;

  // Server-persisted preferences. Local values apply instantly (no theme flash on load); the server
  // corrects them once, and every subsequent change is written through so a second machine agrees.
  const savePrefs = usePreferences(user, { setTheme, setDensity, setLocale });
  useEffect(() => { savePrefs({ theme }); }, [theme]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { savePrefs({ density }); }, [density]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { savePrefs({ locale }); }, [locale]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ── the menu, as the administrator shaped it ── */

  const [config, setConfig] = useState(null);
  const reloadConfig = useCallback(() => api.dashboardConfig().then(setConfig).catch(() => setConfig({ hidden: [], labels: {}, defaultView: 'overview' })), []);
  useEffect(() => { reloadConfig(); }, [reloadConfig]);

  const groups = useMemo(() => applyDashboardConfig(mayAdminister, config || {}, can), [mayAdminister, config, can]);
  const pages = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  const { page: pageId, tab: tabId } = resolveRoute(view);
  const page = pages.find((p) => p.id === pageId);
  // The page's own first tab may be the one that was hidden, so "default" means the first visible.
  const wanted = view.includes('/') || view !== pageId ? tabId : page?.tabs.find((t) => t.id === tabId)?.id ?? page?.tabs[0]?.id;
  const needs = pageOf(tabId)?.tabs.find((t) => t.id === tabId)?.needs ?? 'project.read';
  const closedFor = !pageOf(tabId) ? null : tabId === 'admin' ? (mayAdminister ? null : 'admin') : can(needs) ? null : needs; // what it takes to open it
  const hidden = !!pageOf(tabId) && (!page || !page.tabs.some((t) => t.id === wanted));

  const go = useCallback((to) => {
    // Anything `pages.js` knows is a place, under its old name or its new one. Only a stray id falls back.
    setView(pageOf(resolveRoute(to.split('?')[0]).tab) ? to : 'overview');
    setDrawerOpen(false);
  }, [setView]);

  // The notifications of the system: a press on one opens its page, and a browser that rang for somebody else stops.
  useEffect(() => onPushLink(go), [go]);
  // What breaks or keeps somebody waiting here, for who looks after ISL.
  useEffect(() => startReports(api.tellReports), [user.id]);
  useEffect(() => { if (wanted) opened(wanted); }, [wanted, user.id]);
  useEffect(() => { turnOffPush({ keepMine: true }).catch(() => { /* it is tried again the next time */ }); }, [user.id]);

  // The administrator's landing page, only for someone who arrived without a link to somewhere else.
  const landed = useRef(false);
  useEffect(() => {
    if (!config || landed.current) return;
    landed.current = true;
    if (!location.hash.replace(/^#\/?/, '') && config.defaultView && config.defaultView !== 'overview') go(config.defaultView);
  }, [config, go]);

  const canOpen = useCallback((id) => pages.some((p) => p.tabs.some((t) => t.id === id)), [pages]);
  const news = useNews(user, canOpen);
  const openNews = () => { setAside('news'); news.read(); };
  const helpTab = page?.tabs.find((t) => t.id === wanted);
  const openHelp = () => { if (helpTab) setAside('help'); };

  const title = page ? tr(page.label) : '';
  const place = usePlace() || 'overview';
  const places = useMemo(() => (page ? placesOf(place, (tab) => pages.find((p) => p.tabs.some((t) => t.id === tab))) : []), [place, page, pages]);
  useEffect(() => { if (page && !hidden) visited(user.id, place); }, [user.id, place, page, hidden]);
  const settings = useMemo(() => settingsFor({ user, can, hasRight }), [user, can]);
  useArrival();
  usePageKeys(usePref('keys', true)[0]);

  // Whatever happened while the socket was down was never announced: nothing cached can be trusted.
  const wasOnline = useRef(false);
  useEffect(() => {
    if (wsStatus !== 'online') return;
    if (wasOnline.current) invalidateResource('*');
    wasOnline.current = true;
  }, [wsStatus]);

  /* ── doing things ── */

  // What the assistant is told is open, so that "this run" needs no number.
  const runOnPage = Number(/^iterations\/(\d+)/.exec(view)?.[1]) || (wanted === 'flow' ? activeRun?.id : null);
  const onPage = { page: wanted || pageId, ...(runOnPage && { run: runOnPage }), ...(openId && { proposal: Number(openId) }) };
  const openCard = ({ kind, id }) => {
    if (kind === 'proposal') setOpenId(id); else go(`iterations/${id}`);
    setChatOpen(false); // it covers what was just opened, and is as it was when it opens again
  };

  const guard = async (fn, successMsg) => {
    setBusy(true);
    try {
      const done = await fn();
      if (successMsg && done !== false) toast(successMsg, { type: 'success' });
    } catch (e) {
      toast(e.message, { type: 'error', title: tr('Action failed') });
    } finally {
      setBusy(false);
    }
  };

  const teamName = shownTeam() && projects.active?.name;
  const look = useCompanyLook();
  const which = look.place && `[${look.place.name}]`; // production, test: also in the row of tabs of the browser
  useEffect(() => { document.title = [[which, title].filter(Boolean).join(' '), teamName, look.name || 'ISL'].filter(Boolean).join(' · '); }, [title, teamName, look.name, which]);
  // Somebody changed what everybody sees: it is put on here too, without loading the page again.
  const { data: newLook } = useResource('look', api.look);
  useEffect(() => { if (newLook) wear(newLook); }, [newLook]);
  // A project with a team at work is shown, in this page only. Any other one is opened: the main team moves there, for everybody.
  const switchProject = async (id) => {
    const now = await api.projects(); // a team that has just arrived is not in the list this page has: opening would move everybody
    const own = now.teams?.some((t) => t.id === id);
    if (own || (id === now.open && shownTeam())) { showTeam(own ? id : null); return; }
    await api.switchProject(id);
    if (shownTeam()) { showTeam(null); return; }
    invalidateResource('*');
    await actions.refetch();
  };

  const exportReport = () => guard(async () => {
    const blob = new Blob([JSON.stringify(await api.report(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    Object.assign(document.createElement('a'), { href: url, download: `isl-report-${new Date().toISOString().slice(0, 19).replace(/:/g, '')}.json` }).click();
    URL.revokeObjectURL(url);
  }, tr('Report downloaded'));

  const [shuttingDown, setShuttingDown] = useState(false);
  const [shutdownDone, setShutdownDone] = useState(null);
  const requestShutdown = async () => {
    const sure = await confirm({
      typed: 'ISL',
      title: tr('Shut down ISL completely?'),
      message: tr('The loop stops and stays stopped at the next start. A run in progress is interrupted, and its work stays in the checkpoint. The server closes and is not restarted: turning it on again needs a terminal on this machine.'),
      confirmLabel: tr('Shut down'),
    });
    if (!sure) return;
    setShuttingDown(true);
    try {
      setShutdownDone((await actions.shutdown()) || {});
    } catch (e) {
      // The server can close before its answer arrives, and then the request fails although the shutdown
      // worked. Whether it still answers is what tells the two apart.
      if (await api.control().then(() => true, () => false)) {
        setShuttingDown(false);
        toast(e.message, { type: 'error', title: tr('Shutdown failed') });
      } else setShutdownDone({});
    }
  };

  useKeyboard(
    {
      'mod+k': () => setPaletteOpen((o) => !o),
      'mod+b': () => setCollapsed((c) => !c),
      c: () => { if (can('chat.use')) setChatOpen((o) => !o); },
      t: toggleTheme,
      '?': () => setShortcutsOpen(true),
      h: openHelp,
      escape: () => { setPaletteOpen(false); setOpenId(null); setChatOpen(false); setDrawerOpen(false); },
      ...Object.fromEntries(pages.slice(0, 9).map((n, i) => [String(i + 1), () => go(n.id)])),
    },
    [toggleTheme, pages, go, can, helpTab],
  );

  /* ── what waits for attention, by tab ── */

  const { data: inbox } = useResource('inbox', api.inbox, { interval: SAFETY_NET_MS });
  const waiting = inbox ? inbox.counts.urgent + inbox.counts.soon + inbox.counts.whenever : 0; // without what this person put off
  const badges = useMemo(() => {
    const stats = (name) => (managers.briefs || []).find((b) => b.name === name)?.stats || {};
    const on = (n, tone) => (n > 0 ? { n, tone } : null);
    return {
      inbox: on(waiting, inbox?.counts.urgent ? 'alert' : 'warn'),
      proposals: on(proposals.filter((p) => ['verified', 'failed', 'verifying', 'idea'].includes(p.status)).length, 'info'),
      notifications: on(notifications.unread, 'info'),
      runs: on(control?.restartable?.length, 'warn'),
      managers: on((managers.briefs || []).filter((b) => b.status === 'alert').length, 'alert'),
      context: on(stats('Context').pendingQuestions, 'warn'),
      reliability: on(stats('Reliability').openAnomalies, 'alert'),
      compliance: on(stats('Compliance').openViolations, 'warn'),
      cloud: on(stats('Deployment').openTerraformFindings, 'warn'),
    };
  }, [inbox, waiting, managers, proposals, notifications, control]);
  const pageBadges = useMemo(() => Object.fromEntries(pages.map((p) => {
    // The inbox already counts what its sibling tabs hold; adding them up would count things twice.
    const own = p.id === 'inbox' ? [badges.inbox] : p.tabs.map((t) => badges[t.id]);
    const some = own.filter(Boolean);
    if (!some.length) return [p.id, null];
    return [p.id, { n: some.reduce((s, b) => s + b.n, 0), tone: ['alert', 'warn', 'info'].find((x) => some.some((b) => b.tone === x)) }];
  })), [pages, badges]);

  if (shutdownDone) return <ShutdownScreen result={shutdownDone} />;
  if (projects.access && !projects.access.role) {
    const others = (projects.teams || []).map((team) => projects.list.find((p) => p.id === team.id)).filter(Boolean);
    return (
      <ClosedToYou projects={others} onShow={showTeam} onLogout={onLogout}>
        {mayAdminister && <Suspense fallback={null}>{TAB_VIEWS.admin({ user, toast, go, reloadConfig })}</Suspense>}
      </ClosedToYou>
    );
  }
  if (!ready) return <Splash>{error || tr('connecting to the control plane…')}</Splash>;

  const context = {
    // `iterations/206`: the part after the tab names one thing inside it.
    item: /^\d+$/.test(view.split('/')[1] || '') ? Number(view.split('/')[1]) : null,
    ...store, user, theme, setTheme, toast, go, switchProject, reloadConfig,
    activeProject: projects.active, can, openProposal: setOpenId, openProposalId: openId && Number(openId),
  };

  return (
    <div className="flex h-dvh overflow-hidden">
      <a href="#main" className="skip-link" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>{tr('Skip to content')}</a>

      <Sidebar
        groups={groups}
        page={pageId}
        badges={pageBadges}
        onGo={go}
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        collapsed={collapsed}
        onToggleCollapsed={() => setCollapsed((c) => !c)}
        onChat={can('chat.use') ? () => { setDrawerOpen(false); setChatOpen((o) => !o); } : null}
        chatOpen={chatOpen}
        switcher={{ projects: projects.list, active: projects.active, atWork: [projects.open, ...(projects.teams || []).map((t) => t.id)], busy, onSwitch: (id) => leaving(() => guard(() => switchProject(id), tr('Project switched'))), onManage: () => go('projects') }}
        account={{ user, role: projects.access && roleName(projects.access.role, projects.access.roleName), theme, setTheme, density, setDensity, locale, setLocale, wsStatus, news: news.fresh, onHelp: helpTab && openHelp, onNews: openNews, onShortcuts: () => setShortcutsOpen(true), onLogout, onShutdown: hasRight(user, 'platform.settings') ? requestShutdown : null, shuttingDown }}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <Banners user={user} endsAt={endsAt} onLook={onLook} />
        <Topbar
          places={places}
          project={projects.active?.name}
          access={projects.access}
          wsStatus={wsStatus}
          repo={repo}
          onMenu={() => setDrawerOpen(true)}
          onSearch={() => setPaletteOpen(true)}
          onNavigate={go}
          notifications={notifications}
          onRead={() => guard(actions.readNotifications)}
          help={{ page, tab: helpTab, news: news.fresh, onPage: openHelp, onNews: openNews, onShortcuts: () => setShortcutsOpen(true), onChat: can('chat.use') ? () => setChatOpen(true) : null }}
          pipeline={{ control, busy, guard, actions, onExport: exportReport }}
        />

        {wsStatus !== 'online' && (
          <div role="status" className="flex items-center gap-2 border-b border-warn bg-warn-soft px-5 py-1.5 text-body text-warn">
            <Spinner /> {tr('Connection lost. Reconnecting…')}
          </div>
        )}
        {error && (
          <div role="alert" className="flex items-center gap-2 border-b border-bad bg-bad-soft px-5 py-1.5 text-body text-bad">
            {error}
            <button type="button" onClick={actions.refetch} className="underline hover:text-white">{tr('Retry')}</button>
          </div>
        )}

        {/* The announcer says for a screen reader what the strip below shows. Always mounted: a live
            region added together with its text is not reliably announced. */}
        <LiveAnnouncer activeRun={activeRun} events={events} />
        <ActivitySpotlight activeRun={activeRun} iteration={iteration} onOpen={() => go('flow')} />

        <main id="main" tabIndex={-1} className="min-h-0 flex-1 overflow-hidden">
          {/* Keyed by page: a tab change must not unmount the tab bar and drop the focus on it. Each
              panel has its own boundary inside TabbedView, so a crash is still contained. */}
          <ErrorBoundary key={pageId}>
            {elsewhere ? (
              <OtherProject
                project={elsewhere} here={projects.active.name} busy={busy}
                team={elsewhere.id === projects.open || !!projects.teams?.some((t) => t.id === elsewhere.id)}
                onOpen={() => guard(() => switchProject(elsewhere.id), tr('Project switched'))}
                onStay={() => { forgetLink(); location.hash = `/${wanted || pageId}`; }}
              />
            ) : linked ? null : hidden || !page ? (
              <div className="p-8 text-center text-lead text-slate-500">
                <p>{!pageOf(tabId) ? tr('There is no page at this address.') : tabId === 'admin' ? tr('This page is for who looks after ISL.') : closedFor ? tr('Your role in this project does not open this page.') : tr('This page is hidden by your administrator.')}</p>
                {closedFor && <AskAccess page={tabId} need={closedFor} />}
                {pages[0] && <button type="button" className="btn-ghost mt-3" onClick={() => go(pages[0].id)}>{tr('Go to {page}', { page: tr(pages[0].label) })}</button>}
              </div>
            ) : page.tabs.length > 1 ? (
              <TabbedView
                label={title}
                active={wanted}
                onTabChange={(id) => go(routeFor(page.id, id))}
                tabs={page.tabs.map((t) => ({ ...t, label: tr(t.label), hint: tr(t.hint), badge: badges[t.id], shape: SHAPES[t.id], render: () => TAB_VIEWS[t.id](context) }))}
              />
            ) : (
              <div key={page.id} className="h-full animate-fadeIn overflow-auto p-4 sm:p-5">
                <Arriving shape={SHAPES[page.tabs[0].id]}>{TAB_VIEWS[page.tabs[0].id](context)}</Arriving>
              </div>
            )}
          </ErrorBoundary>
        </main>
        <BottomBar pages={pages} page={pageId} badges={pageBadges} onGo={go} onMenu={() => setDrawerOpen(true)} />
      </div>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        nav={pages}
        tabs={Object.fromEntries(pages.flatMap((p) => p.tabs.filter((t) => t.id !== p.id).map((t) => [t.id, t.label])))}
        actions={paletteActions({ can, control, actions, guard, theme: shownTheme, toggleTheme, density, toggleDensity, exportReport, onLogout, openShortcuts: () => setShortcutsOpen(true), openHelp: helpTab && openHelp, openNews })}
        data={{ proposals, iterations: iteration?.recent }}
        recent={paletteOpen ? recentOf(user.id).filter((to) => to !== place) : undefined}
        settings={settings}
        onNavigate={go}
        onOpenProposal={(id) => { go('proposals'); setOpenId(id); }}
      />

      {chatOpen && <div className="fixed inset-0 z-30 bg-black/40" onClick={() => setChatOpen(false)} aria-hidden="true" />}
      {/* Kept mounted so a conversation in progress survives closing the panel, but out of reach while closed. */}
      <div className={`fixed inset-y-0 right-0 z-40 flex w-[420px] max-w-full flex-col border-l border-ink-800 bg-ink-950 transition-transform duration-slow ${chatOpen ? 'translate-x-0' : 'invisible translate-x-full'}`} style={{ boxShadow: chatOpen ? 'var(--elev-3)' : 'none' }}>
        <Chat key={store.project} onStateChange={actions.refetch} onClose={() => setChatOpen(false)} view={onPage} onOpen={openCard} />
      </div>

      {openId && !linked && <ProposalDetail id={Number(openId)} onClose={() => setOpenId(null)} onChanged={actions.refetch} />}
      {shortcutsOpen && <Shortcuts onClose={() => setShortcutsOpen(false)} />}
      <Suspense fallback={null}>
        {aside === 'help' && helpTab && <PageHelp tab={helpTab} canOpen={canOpen} onChat={can('chat.use') ? () => setChatOpen(true) : null} onShortcuts={() => setShortcutsOpen(true)} onClose={() => setAside(null)} />}
        {aside === 'news' && <WhatsNew list={news.list} onClose={() => setAside(null)} />}
      </Suspense>
      {confirmUI}
    </div>
  );
}

/** The events worth interrupting someone for, and what to say. Everything else stays in the feed. */
export function toastFor(e) {
  if (e.type === 'iteration.finished') {
    const type = { committed: 'success', rolled_back: 'warn', error: 'error' }[e.status] || 'info';
    const outcome = (e.status || '').replace('_', ' ');
    return { type, title: tr('Run finished'), text: `#${e.iterationId} ${tr(outcome)}${e.total != null ? ` · ${e.total}` : ''}` };
  }
  if (e.type === 'deploy.promoted') return { type: 'success', title: tr('Released'), text: `${e.count} → ${e.to}` };
  if (e.type === 'proposal.created') return { type: 'info', title: tr('New proposal'), text: `${e.agentId}: ${e.title}` };
  if (e.type === 'context.built') {
    return { type: e.ready ? 'success' : 'warn', title: tr('Context'), text: e.ready ? tr('Context ready') : tr('{n} questions need you', { n: e.pending }) };
  }
  if (e.type === 'project.activated') return { type: 'info', title: tr('Project'), text: e.name };
  if (e.type === 'manager.message' && ['critical', 'error'].includes(e.severity)) return { type: 'error', title: `${e.from} → ${e.to}`, text: e.title || tr('Needs attention') };
  return null;
}

function paletteActions({ can, control, actions, guard, theme, toggleTheme, density, toggleDensity, exportReport, onLogout, openShortcuts, openHelp, openNews }) {
  const act = (label, hint, fn, done, needs = 'loop.run') => can(needs) && { label: tr(label), hint: tr(hint), run: () => guard(fn, done && tr(done)) };
  return [
    act(control?.looping ? 'Stop the pipeline' : 'Start the pipeline', 'pipeline', control?.looping ? actions.stopLoop : actions.startLoop),
    act('Restart the loop (recover if stuck)', 'pipeline', actions.restartLoop, 'Loop restarted'),
    act('Run once now', 'pipeline', actions.runIteration, 'Run started'),
    ...(can('loop.run') && control?.restartable || []).slice(0, 3).map((r) => ({
      label: tr('Restart run #{id}', { id: r.id }), hint: tr('pipeline'), run: () => guard(() => actions.restartIteration(r.id), tr('Run started')),
    })),
    act('Build project context', 'project', () => api.contextBuild(true), 'Started', 'context.write'),
    act('Build knowledge embeddings', 'project', api.buildEmbeddings, 'Started', 'context.write'),
    act('Research improvements online', 'backlog', api.research, 'Started', 'research.run'),
    act('Seed coverage tests for critical files', 'backlog', () => api.seedCoverage(5), 'Added to the backlog', 'backlog.write'),
    act('Seed structural refactors', 'backlog', () => api.seedStructural(5), 'Added to the backlog', 'backlog.write'),
    act('Seed accessibility / i18n fixes', 'backlog', () => api.seedFrontendAudit(5), 'Added to the backlog', 'backlog.write'),
    act('De-duplicate the backlog', 'backlog', api.dedupBacklog, 'Done', 'backlog.write'),
    act('Scan dependencies for CVEs', 'quality', api.scanDependencies, 'Started'),
    act('Compute safe dependency upgrades', 'quality', () => api.startRemediation(), 'Started'),
    act('Take a health snapshot', 'quality', api.healthSnapshot, 'Done'),
    act('Detect available models', 'models', api.detectModels, 'Done', 'models.write'),
    act('Promote to main', 'release', actions.promote, 'Released', 'deploy.promote'),
    { label: tr('Export a report'), hint: tr('JSON, everything on this project'), run: exportReport },
    { label: tr(theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'), hint: tr('Theme'), run: toggleTheme },
    { label: tr(density === 'compact' ? 'Switch to comfortable density' : 'Switch to compact density'), hint: tr('Density'), run: toggleDensity },
    openHelp && { label: tr('Help with this page'), hint: 'H', run: openHelp },
    { label: tr('What is new'), hint: tr('Help'), run: openNews },
    { label: tr('Keyboard shortcuts'), hint: '?', run: openShortcuts },
    { label: tr('Sign out'), hint: tr('Your account'), run: onLogout },
  ].filter(Boolean);
}
