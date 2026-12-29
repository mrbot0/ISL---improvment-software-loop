'use strict';
const os = require('node:os');
const path = require('node:path');
const vscode = require('vscode');
const { Isl, addressOf, inTheClear } = require('./lib/isl.js');
const { connect } = require('./lib/connect.js');
const { asEntry, asInstructions, asRequest, inOrder, mayDecide, projectFor } = require('./lib/words.js');

/** A notification turns [words](address) into a link, that can also run a command: what others wrote must not become one. */
const plain = (s) => (typeof s === 'string' ? s.replace(/\]\(/g, '] (') : s);
const t = (words, ...what) => vscode.l10n.t(words, ...what.map(plain));
const SCHEME = 'isl-change';
const EVERY = 30_000;
const NOTHING = { ready: false, items: [], runs: [], control: null, project: null, open: null, shown: [] };

exports.activate = (context) => {
  let isl = null; // the server, once connected
  let me = null;
  let now = NOTHING;
  let seen = null; // the changes given to me that were already there
  const files = new Map(); // change → its files, that never change
  const opened = new Map(); // the name of a page with all the files → the change it is about
  const tell = (e) => vscode.window.showErrorMessage(whatWentWrong(e, isl?.address));
  const changed = { reviews: new vscode.EventEmitter(), runs: new vscode.EventEmitter() };

  /* ------------------------------ what is shown ------------------------------ */

  const reviews = vscode.window.createTreeView('isl.reviews', { treeDataProvider: {
    onDidChangeTreeData: changed.reviews.event,
    getChildren: async (el) => (!el ? now.items : el.id === undefined ? [] : filesOf(el)),
    getTreeItem: (el) => (el.id === undefined ? fileItem(el) : changeItem(el, me)),
  } });
  const runs = vscode.window.createTreeView('isl.runs', { treeDataProvider: {
    onDidChangeTreeData: changed.runs.event, getChildren: (el) => (el ? [] : now.runs), getTreeItem: runItem,
  } });
  const bar = vscode.window.createStatusBarItem('isl', vscode.StatusBarAlignment.Left, 5);
  bar.name = 'ISL';
  bar.command = 'isl.reviews.focus';

  function show(next) {
    now = next;
    vscode.commands.executeCommand('setContext', 'isl.connected', !!isl);
    vscode.commands.executeCommand('setContext', 'isl.ready', now.ready);
    const mine = now.items.filter((i) => mayDecide(i, me)).length;
    reviews.badge = mine ? { value: mine, tooltip: mine === 1 ? t('One change waits for you') : t('{0} changes wait for you', mine) } : undefined;
    reviews.description = now.project?.name;
    reviews.message = isl ? now.why : undefined;
    runs.message = now.control && !now.control.running ? (now.control.looping ? t('ISL is on. No run is going on now.') : t('ISL is stopped.')) : undefined;
    bar.text = `${now.why ? '$(debug-disconnect)' : now.control?.running ? '$(sync~spin)' : '$(checklist)'} ISL${mine ? ` ${mine}` : ''}`;
    bar.tooltip = now.why ?? [now.project?.name, mine ? (mine === 1 ? t('One change waits for you') : t('{0} changes wait for you', mine)) : t('No change waits for you')].filter(Boolean).join(' · ');
    if (isl) bar.show(); else bar.hide();
    changed.reviews.fire();
    changed.runs.fire();
    readingNow();
  }

  async function filesOf(item) {
    const key = `${item.project}:${item.id}`;
    if (!files.has(key)) files.set(key, isl.get(`/api/editor/changes/${item.id}`, item.project).catch((e) => { files.delete(key); throw e; }));
    try {
      const found = await files.get(key);
      return found.joined ? [{ note: t('It joins two branches: read it in ISL.') }] : found.files.map((f) => ({ ...f, change: item, project: item.project }));
    } catch (e) { return [{ note: whatWentWrong(e, isl?.address) }]; }
  }

  /* ------------------------------- asking ISL ------------------------------- */

  let asking = null;
  /** One question at a time: a second one, asked meanwhile, waits for the same answer. */
  const refresh = () => (asking ??= look().finally(() => { asking = null; }));
  async function look() {
    const asked = isl;
    if (!asked) return;
    try {
      const all = await asked.get('/api/projects');
      const folders = (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath);
      const { project, shown } = projectFor(all, { chosen: context.workspaceState.get('project'), folders, windows: process.platform === 'win32' });
      if (!project) { if (isl === asked) show({ ...NOTHING, why: t('No project you can see is open in ISL.') }); return; }
      const [queue, recent, control] = await Promise.all(['/api/review-queue?status=pending', '/api/iterations?limit=15', '/api/control'].map((p) => asked.get(p, project.id)));
      if (isl !== asked) return; // disconnected meanwhile
      show({ ready: true, project, open: all.open, shown, control, items: inOrder(queue.items, me.id).map((i) => ({ ...i, project: project.id })), runs: recent.map((r) => ({ ...r, run: true, project: project.id })) });
      sayWhatIsNew();
    } catch (e) {
      if (isl !== asked) return;
      if (e.status === 401) { await forget(); offerAgain(); return; }
      show({ ...now, ready: false, why: whatWentWrong(e, asked.address) }); // what was there stays, and says that it is old
    }
  }

  function sayWhatIsNew() {
    const given = now.items.filter((i) => i.assignedTo === me.id);
    const fresh = seen ? given.filter((i) => !seen.has(`${i.project}:${i.id}`)) : [];
    seen = new Set([...(seen ?? []), ...given.map((i) => `${i.project}:${i.id}`)]);
    if (!fresh.length || !vscode.workspace.getConfiguration('isl').get('tellMe', true)) return;
    const read = t('Read it');
    const words = fresh.length === 1 ? t('A change was given to you: {0}', fresh[0].title) : t('{0} changes were given to you', fresh.length);
    vscode.window.showInformationMessage(words, ...(fresh.length === 1 ? [read] : [])).then((a) => { if (a === read) openChange(fresh[0]); });
  }

  /* -------------------------------- connecting -------------------------------- */

  async function connectNow() {
    const typed = await vscode.window.showInputBox({
      title: t('Connect to ISL'), prompt: t('The address where you open ISL in the browser'), value: context.globalState.get('address') ?? 'http://localhost:7878', ignoreFocusOut: true,
      validateInput: (v) => (addressOf(v) ? null : t('Write an address, like https://isl.example.com')),
    });
    const address = typed && addressOf(typed);
    if (!address) return;
    if (inTheClear(address)) {
      const goOn = t('Connect anyway');
      if (await vscode.window.showWarningMessage(t('This connection is not encrypted'), { modal: true, detail: t('Whoever is on the same network could read what the editor sends to {0}, and use your account. Ask for an address that begins with https.', address) }, goOn) !== goOn) return;
    }
    const there = new Isl(address);
    try {
      await there.get('/api/health');
      const done = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, cancellable: true, title: t('Connecting to ISL') }, (progress, stop) => connect({
        isl: there,
        name: os.hostname(),
        words: { done: t('The editor is connected. You can close this page and go back to it.') },
        onStop: (give) => stop.onCancellationRequested(give),
        open: (url, letters) => {
          progress.report({ message: t('say yes in the browser. The page shows {0}', letters) });
          return vscode.env.openExternal(url); // as it is: made into a Uri first, some versions write its end in another way
        },
      }));
      if (!done) return;
      const before = isl;
      await enter(address, done.token);
      await context.secrets.store('isl', JSON.stringify({ address, token: done.token }));
      await context.globalState.update('address', address);
      before?.post('/api/auth/logout').catch(() => { /* it ends there by itself */ });
      vscode.window.showInformationMessage(t('Connected to ISL as {0}', done.user.name || done.user.email));
    } catch (e) { vscode.window.showErrorMessage(whatWentWrong(e, address)); }
  }

  async function enter(address, token) {
    const there = new Isl(address, token);
    const { user } = await there.get('/api/auth/me');
    files.clear();
    seen = null;
    isl = there;
    me = user;
    await refresh();
  }

  async function forget() {
    const mine = isl?.token;
    leave();
    if ((await inHand())?.token === mine) await context.secrets.delete('isl'); // another window may have connected again meanwhile
  }
  function leave() {
    isl = null;
    me = null;
    files.clear();
    opened.clear();
    for (const thread of [...threads]) drop(thread);
    show(NOTHING);
  }
  /** What all the windows share. */
  const inHand = async () => { const kept = await context.secrets.get('isl'); return kept ? JSON.parse(kept) : null; };
  const offerAgain = () => {
    const again = t('Connect');
    vscode.window.showWarningMessage(t('The editor is not connected to ISL any more.'), again).then((a) => { if (a === again) connectNow(); });
  };

  async function disconnect() {
    const there = isl;
    await forget();
    await there?.post('/api/auth/logout').catch(() => { /* it ends there by itself, and it can be closed from the page */ });
  }

  /** At the start, and when it could not answer then. */
  async function comeBack() {
    const kept = await inHand();
    if (!kept) { leave(); return; }
    const { address, token } = kept;
    try { await enter(address, token); } catch (e) {
      if (e.status === 401) { isl = new Isl(address, token); await forget(); offerAgain(); return; }
      isl = null;
      show({ ...NOTHING, why: whatWentWrong(e, address) });
      again = true;
    }
  }
  let again = false;
  const tick = () => {
    if (!vscode.window.state.focused) return;
    if (again) { again = false; comeBack().catch(() => {}); } else refresh();
  };

  /* ------------------------------ reading a change ------------------------------ */

  const uriOf = (file, side) => vscode.Uri.from({ scheme: SCHEME, path: `/${side === 'before' ? file.was : file.path}`, query: JSON.stringify({ id: file.change.id, path: file.path, side, project: file.project }) });
  const about = (uri) => (uri?.scheme === SCHEME ? JSON.parse(uri.query) : null);
  const pages = { provideTextDocumentContent: async (uri) => {
    const { id, path: file, side, project } = about(uri);
    if (!isl) return t('Connect to ISL to read it.');
    const { content, note } = await isl.get(`/api/editor/changes/${id}/file?${new URLSearchParams({ path: file, side })}`, project);
    return note ? NOTES[note] ?? note : content;
  } };

  async function openChange(item) {
    const list = await filesOf(item);
    if (list[0]?.note) {
      const read = t('Open in ISL');
      if (await vscode.window.showInformationMessage(list[0].note, read) === read) openInIsl(item);
      return;
    }
    const name = nameOf(item);
    const other = opened.get(name);
    opened.set(name, other !== undefined && other?.project !== item.project ? null : { id: item.id, project: item.project }); // two with one name: neither is known by it
    await vscode.commands.executeCommand('vscode.changes', name, list.map((f) => [
      uriOf(f, 'after'), f.was === null ? undefined : uriOf(f, 'before'), f.status === 'deleted' ? undefined : uriOf(f, 'after'),
    ]));
  }
  function openFile(f) {
    const name = `${path.posix.basename(f.path)} (${f.change.title})`;
    if (f.was === null) return vscode.commands.executeCommand('vscode.open', uriOf(f, 'after'), undefined, name);
    if (f.status === 'deleted') return vscode.commands.executeCommand('vscode.open', uriOf(f, 'before'), undefined, name);
    return vscode.commands.executeCommand('vscode.diff', uriOf(f, 'before'), uriOf(f, 'after'), name);
  }
  const openInIsl = (el, where = el?.project ?? now.project?.id) => vscode.env.openExternal(`${isl.address}/${where && where !== now.open ? `?project=${encodeURIComponent(where)}` : ''}#${el?.run ? `iterations/${el.id}` : 'review'}`);

  /** By its number and its project: two changes can have the same title, and two projects the same numbers. */
  const changeOf = (one) => (one && now.items.find((i) => i.id === one.id && i.project === one.project)) || null;
  /** The change the page in front is about. */
  const inFront = () => {
    const tab = vscode.window.tabGroups.activeTabGroup?.activeTab;
    // The page with all the files says what it holds only in some versions: in the others it is known by the name it was opened with.
    if (tab && !tab.input) {
      const found = [...opened].filter(([name]) => tab.label === name || tab.label.startsWith(`${name} (`));
      return found.length === 1 ? changeOf(found[0][1]) : null;
    }
    const { modified, uri, textDiffs } = tab?.input ?? {};
    return changeOf(about(modified ?? uri ?? textDiffs?.map((d) => d.modified ?? d.original).find(about)));
  };
  const readingNow = () => { const item = inFront(); vscode.commands.executeCommand('setContext', 'isl.reading', !!item && mayDecide(item, me)); };

  /* ---------------------------- next to the lines ---------------------------- */

  const threads = new Set();
  const comments = vscode.comments.createCommentController('isl', 'ISL');
  comments.options = { prompt: t('What is wrong here'), placeHolder: t('The reason if you reject it, work to do if you approve it') };
  comments.commentingRangeProvider = { provideCommentingRanges: (doc) => {
    const item = changeOf(about(doc.uri));
    return item && mayDecide(item, me) ? [new vscode.Range(0, 0, Math.max(0, doc.lineCount - 1), 0)] : [];
  } };
  function comment({ thread, text }) {
    if (!text.trim()) return;
    thread.comments = [...thread.comments, { body: new vscode.MarkdownString().appendText(text), said: text.trim(), thread, mode: vscode.CommentMode.Preview, author: { name: me?.name || me?.email || 'ISL' } }];
    threads.add(thread);
  }
  const drop = (thread) => { threads.delete(thread); thread.dispose(); };
  function removeComment({ thread, ...one }) {
    thread.comments = thread.comments.filter((c) => c.said !== one.said);
    if (!thread.comments.length) drop(thread);
  }
  const threadsOf = (item) => [...threads].filter((x) => { const a = about(x.uri); return a.id === item.id && a.project === item.project; });
  function notesOf(item) {
    return threadsOf(item).flatMap((x) => {
      const { path: file, side } = about(x.uri);
      const at = x.range?.start.line ?? 0;
      const doc = vscode.workspace.textDocuments.find((d) => d.uri.toString() === x.uri.toString());
      const code = doc && at < doc.lineCount ? doc.lineAt(at).text : '';
      return x.comments.map((c) => ({ path: file, line: at + 1, side, code, text: c.said }));
    });
  }

  /* --------------------------------- deciding --------------------------------- */

  async function decide(verdict, el) {
    const item = el?.id !== undefined && !el.change ? el : inFront();
    if (!item || !isl) return;
    const { project } = item;
    const notes = notesOf(item);
    let note = '';
    if (verdict === 'approve') {
      const yes = t('Approve');
      const detail = [sizeOf(item), ...(item.reasons ?? []), notes.length && (notes.length === 1 ? t('What you wrote next to the lines becomes an entry of the backlog.') : t('The {0} things you wrote next to the lines become an entry of the backlog.', notes.length))].filter(Boolean).join('\n');
      if (await vscode.window.showInformationMessage(t('Approve “{0}”?', nameOf(item)), { modal: true, detail }, yes) !== yes) return;
    } else {
      const why = await vscode.window.showInputBox({ title: t('Reject “{0}”', nameOf(item)), prompt: notes.length ? t('Why? The agent reads it, with what you wrote next to the lines.') : t('Why? The agent reads it before its next work, so say what to do instead.'), placeHolder: t('You can leave it empty'), ignoreFocusOut: true });
      if (why === undefined) return;
      note = [why.trim(), notes.length && asInstructions(notes)].filter(Boolean).join('\n');
    }
    try {
      const answer = await isl.post(`/api/review-queue/${item.id}/decide`, { verdict, ...(note ? { note } : {}) }, project);
      if (verdict === 'approve' && answer.status !== 'pending' && notes.length) await isl.post('/api/backlog/features', asEntry(notes, item.title), project);
      if (answer.status !== 'pending') threadsOf(item).forEach(drop);
      const missing = answer.approvals?.missing;
      vscode.window.showInformationMessage(answer.status === 'pending' ? (missing === 1 ? t('Your approval is recorded. One more person has to approve it.') : t('Your approval is recorded. {0} more people have to approve it.', missing)) : verdict === 'approve' ? t('Change approved') : t('Change rejected'));
    } catch (e) {
      vscode.window.showErrorMessage(e.status === 409 && /already approved/.test(e.message) ? t('You already approved it. The approvals still missing must come from other people.')
        : e.status === 409 && !/project/.test(e.message) ? t('You started this change, so somebody else has to decide it.')
          : e.status === 404 ? t('Somebody already decided this change.') : whatWentWrong(e, isl?.address));
    }
    await refresh();
  }

  /* ------------------------------ asking for a change ------------------------------ */

  async function askForChange() {
    const editor = vscode.window.activeTextEditor;
    if (!editor || !isl || !now.project) return;
    const { document: doc, selection } = editor;
    const project = now.project;
    const where = await pathInProject(doc.uri);
    const last = selection.end.character === 0 && selection.end.line > selection.start.line ? selection.end.line - 1 : selection.end.line;
    const [from, to] = [selection.start.line + 1, last + 1];
    const text = await vscode.window.showInputBox({ title: t('Ask ISL to change {0}', from === to ? t('{0}, line {1}', where, from) : t('{0}, lines {1}-{2}', where, from, to)), prompt: t('It goes in the backlog of {0}, and an agent does it. What has to change?', project.name), ignoreFocusOut: true, validateInput: (v) => (v.trim() ? null : t('Say what has to change')) });
    if (!text?.trim()) return;
    try {
      await isl.post('/api/backlog/features', asRequest({ text, path: where, from, to, code: selection.isEmpty ? '' : doc.getText(selection) }), project.id);
      vscode.window.showInformationMessage(t('It is in the backlog of {0}', project.name));
    } catch (e) { tell(e); }
  }

  async function sendError() {
    const editor = vscode.window.activeTextEditor;
    if (!isl || !now.project) return;
    const project = now.project;
    let error = editor && !editor.selection.isEmpty ? editor.document.getText(editor.selection) : '';
    if (!error) {
      error = (await vscode.env.clipboard.readText()).trim();
      if (!error) { vscode.window.showInformationMessage(t('Select the error, or copy it from the terminal, and do it again.')); return; }
      const yes = t('Send it');
      if (await vscode.window.showInformationMessage(t('Send this error to ISL? It is what you copied last.'), { modal: true, detail: error.slice(0, 600) }, yes) !== yes) return;
    }
    try {
      const made = await isl.post('/api/backlog/from-error', { error }, project.id);
      vscode.window.showInformationMessage(made.known ? t('ISL already has this error in its backlog') : t('It is in the backlog of {0}, for the agent that looks for causes', project.name));
    } catch (e) { tell(e); }
  }

  async function chooseProject() {
    const one = await vscode.window.showQuickPick(now.shown.map((p) => ({ label: p.name, description: p.id === now.project?.id ? t('shown now') : '', detail: p.codePath, id: p.id })), { title: t('The projects that are open in ISL'), placeHolder: t('To open another one, go to ISL') });
    if (!one) return;
    await context.workspaceState.update('project', one.id);
    seen = null;
    await refresh();
  }

  /* ---------------------------------------------------------------------------- */

  const doing = (fn) => async (...args) => { try { await fn(...args); } catch (e) { tell(e); } };
  const every = setInterval(tick, EVERY);
  context.subscriptions.push(
    reviews, runs, bar, comments, changed.reviews, changed.runs, { dispose: () => clearInterval(every) },
    vscode.workspace.registerTextDocumentContentProvider(SCHEME, pages),
    vscode.window.tabGroups.onDidChangeTabs(readingNow), vscode.window.tabGroups.onDidChangeTabGroups(readingNow),
    vscode.window.onDidChangeWindowState((s) => { if (s.focused) tick(); }),
    ...Object.entries({
      connect: connectNow, disconnect, refresh, chooseProject, openChange, openFile, openInIsl, askForChange, sendError, comment, removeComment,
      approve: (el) => decide('approve', el), reject: (el) => decide('reject', el),
    }).map(([name, fn]) => vscode.commands.registerCommand(`isl.${name}`, doing(fn))),
  );
  context.subscriptions.push(context.secrets.onDidChange(async ({ key }) => {
    if (key === 'isl' && (await inHand())?.token !== isl?.token) await comeBack().catch(tell);
  }));
  return { ready: comeBack().catch(tell) }; // the editor does not wait for ISL to start
};
exports.deactivate = () => {};

/* ------------------------------------ in words ------------------------------------ */

/** What the server says is in English and is shown as it is; what has to do with the connection is said here. */
function whatWentWrong(e, address) {
  if (e.status === 0) return e.message === 'not ISL' ? t('At {0} there is something else, and not ISL.', address) : t('ISL does not answer at {0} ({1}).', address, e.message);
  if (e.status === 403) return t('ISL does not allow it: {0}', e.message);
  return plain(e.message);
}
const NOTES = {
  'It can hold secrets, so it is not shown.': t('It can hold secrets, so it is not shown.'),
  'It is too big to be shown.': t('It is too big to be shown.'),
  'It is not a text.': t('It is not a text.'),
};

const RISK = { high: ['charts.red', t('high risk')], medium: ['charts.yellow', t('medium risk')], low: ['charts.green', t('low risk')] };
const nameOf = (item) => `#${item.id} ${item.title ?? ''}`.trim();
const sizeOf = (item) => [RISK[item.risk]?.[1], item.filesChanged === 1 ? t('1 file') : t('{0} files', item.filesChanged ?? 0), `+${item.additions ?? 0} −${item.deletions ?? 0}`].filter(Boolean).join(' · ');
const when = (at) => new Date(at).toLocaleString(vscode.env.language, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function changeItem(item, me) {
  const it = new vscode.TreeItem(item.title || `#${item.id}`, vscode.TreeItemCollapsibleState.Collapsed);
  const mine = item.assignedTo && item.assignedTo === me?.id;
  const late = item.dueAt && item.dueAt <= Date.now();
  it.id = `change-${item.project}-${item.id}`;
  it.description = [mine ? t('for you') : item.assignedName && t('for {0}', item.assignedName), item.dueAt && (late ? t('late') : t('by {0}', when(item.dueAt)))].filter(Boolean).join(' · ') || RISK[item.risk]?.[1];
  it.iconPath = new vscode.ThemeIcon('circle-filled', new vscode.ThemeColor(RISK[item.risk]?.[0] ?? 'foreground'));
  it.contextValue = mayDecide(item, me) ? 'change.decide' : 'change.read';
  // Appended as text: a title is written by an agent, and must not become a link.
  const tip = new vscode.MarkdownString().appendText(nameOf(item)).appendMarkdown('\n\n').appendText(sizeOf(item));
  for (const r of item.reasons ?? []) tip.appendMarkdown('\n\n- ').appendText(r);
  if (item.approvals?.given?.length) tip.appendMarkdown('\n\n').appendText(t('Approved so far by: {0}', item.approvals.given.map((g) => g.by).join(', ')));
  if (it.contextValue === 'change.read') tip.appendMarkdown('\n\n').appendText(t('You cannot decide on it: you started it, you already approved it, or your role does not allow it.'));
  it.tooltip = tip;
  return it;
}

const STATUS = { added: t('new'), deleted: t('deleted'), renamed: t('renamed'), changed: '' };
function fileItem(f) {
  if (f.note) return Object.assign(new vscode.TreeItem(f.note), { contextValue: 'note' });
  const it = new vscode.TreeItem(path.posix.basename(f.path));
  it.id = `file-${f.project}-${f.change.id}-${f.path}`;
  it.description = [path.posix.dirname(f.path) === '.' ? '' : path.posix.dirname(f.path), STATUS[f.status]].filter(Boolean).join(' · ');
  it.tooltip = f.was && f.was !== f.path ? `${f.was} → ${f.path}` : f.path;
  it.resourceUri = vscode.Uri.from({ scheme: SCHEME, path: `/${f.path}` });
  it.iconPath = vscode.ThemeIcon.File;
  it.contextValue = 'file';
  it.command = { command: 'isl.openFile', title: t('Read the file'), arguments: [f] };
  return it;
}

const RUN = {
  running: ['sync~spin', t('in progress')], committed: ['check', t('kept')], promoted: ['rocket', t('released')], rolled_back: ['discard', t('undone')], rejected: ['close', t('rejected')],
  error: ['error', t('error')], interrupted: ['debug-pause', t('interrupted')], empty: ['circle-outline', t('nothing to change')],
};
function runItem(r) {
  const [icon, word] = RUN[r.status] ?? ['circle-outline', String(r.status).replaceAll('_', ' ')];
  const it = new vscode.TreeItem(r.planTitle || t('Run {0}', r.id));
  it.id = `run-${r.project}-${r.id}`;
  it.description = [word, when(r.startedAt)].join(' · ');
  it.tooltip = `#${r.id} ${r.planTitle || ''}`.trim();
  it.iconPath = new vscode.ThemeIcon(icon);
  it.contextValue = 'run';
  it.command = { command: 'isl.openInIsl', title: t('Open in ISL'), arguments: [r] };
  return it;
}

/** Where a file is in its repository. Only its name, for one that is in no folder open here. */
async function pathInProject(uri) {
  const folder = vscode.workspace.getWorkspaceFolder(uri);
  if (!folder) return path.posix.basename(uri.path);
  let root = folder.uri;
  for (let dir = vscode.Uri.joinPath(uri, '..'); ; dir = vscode.Uri.joinPath(dir, '..')) {
    if (await vscode.workspace.fs.stat(vscode.Uri.joinPath(dir, '.git')).then(() => true, () => false)) { root = dir; break; }
    if (dir.path === vscode.Uri.joinPath(dir, '..').path) break;
  }
  return path.posix.relative(root.path, uri.path);
}
