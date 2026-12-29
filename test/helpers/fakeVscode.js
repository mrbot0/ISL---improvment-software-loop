import Module, { createRequire } from 'node:module';

/** As much of Visual Studio Code as the extension uses: what it shows is kept, and what a person would answer is decided by the test. */
class Emitter {
  constructor() { this.all = new Set(); this.event = (fn) => { this.all.add(fn); return { dispose: () => this.all.delete(fn) }; }; }
  async fire(e) { for (const fn of this.all) await fn(e); }
  dispose() { this.all.clear(); }
}
class Uri {
  constructor(o) { Object.assign(this, { scheme: '', authority: '', path: '', query: '', fragment: '' }, o); }
  static from(o) { return new Uri(o); }
  static file(p) { const at = p.replace(/\\/g, '/'); return new Uri({ scheme: 'file', path: at.startsWith('/') ? at : `/${at}`, fsPath: p }); }
  static joinPath(u, ...parts) { const path = new URL(`x:${[u.path, ...parts].join('/').replace(/\/{2,}/g, '/')}`).pathname; return new Uri({ ...u, path: path.length > 1 ? path.replace(/\/$/, '') : '/' }); }
  toString() { return `${this.scheme}:${this.path}?${this.query}`; }
}
class Range { constructor(a, b, c, d) { this.start = { line: a, character: b }; this.end = { line: c, character: d }; } get isEmpty() { return this.start.line === this.end.line && this.start.character === this.end.character; } }
class MarkdownString { constructor(value = '') { this.value = value; } appendText(s) { this.value += String(s).replace(/[\\`*_{}[\]()#+\-!~<>]/g, '\\$&'); return this; } appendMarkdown(s) { this.value += s; return this; } }
class TreeItem { constructor(label, collapsibleState = 0) { Object.assign(this, { label, collapsibleState }); } }

export function fakeVscode({ language = 'en', words = {}, folders = [] } = {}) {
  const commands = new Map();
  const secrets = new Map();
  const state = { context: {}, trees: {}, said: [], ran: [], opened: [], bar: null, controller: null, provider: null, answers: { input: [], message: [], pick: [] }, clipboard: '', stop: null };
  const next = (kind, ...asked) => { const a = state.answers[kind].shift(); return typeof a === 'function' ? a(...asked) : a; };
  const memento = () => { const m = new Map(); return { get: (k, d) => m.get(k) ?? d, update: async (k, v) => { m.set(k, v); } }; };
  const message = (kind) => async (text, ...more) => { state.said.push({ kind, text, detail: more[0]?.detail }); return next('message', text, ...more); };
  const secretsChanged = new Emitter();
  const vscode = {
    Uri, Range, MarkdownString, TreeItem, EventEmitter: Emitter,
    TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 }, StatusBarAlignment: { Left: 1, Right: 2 }, ProgressLocation: { Notification: 15 }, CommentMode: { Editing: 0, Preview: 1 },
    ThemeIcon: Object.assign(class { constructor(id, color) { Object.assign(this, { id, color }); } }, { File: 'file' }), ThemeColor: class { constructor(id) { this.id = id; } },
    l10n: { t: (s, ...args) => String(words[s] ?? s).replace(/\{(\d+)\}/g, (_, n) => args[n]) },
    env: { language, clipboard: { readText: async () => state.clipboard }, openExternal: async (url) => { state.opened.push(String(url)); return state.browser ? state.browser(String(url)) : true; } },
    commands: {
      registerCommand: (id, fn) => { commands.set(id, fn); return { dispose: () => commands.delete(id) }; },
      executeCommand: async (id, ...args) => { if (id === 'setContext') { state.context[args[0]] = args[1]; return undefined; } if (commands.has(id)) return commands.get(id)(...args); state.ran.push([id, ...args]); return undefined; },
    },
    window: {
      state: { focused: true }, activeTextEditor: null, tabGroups: { activeTabGroup: { activeTab: null }, onDidChangeTabs: new Emitter().event, onDidChangeTabGroups: new Emitter().event }, onDidChangeWindowState: new Emitter().event,
      createTreeView: (id, { treeDataProvider }) => (state.trees[id] = { provider: treeDataProvider, dispose() {} }),
      createStatusBarItem: () => (state.bar = { shown: false, show() { this.shown = true; }, hide() { this.shown = false; }, dispose() {} }),
      showInputBox: async (o) => { const v = await next('input', o); if (v !== undefined && o.validateInput?.(v)) throw new Error(`refused: ${v}`); return v; },
      showQuickPick: async (items) => next('pick', items),
      showInformationMessage: message('info'), showWarningMessage: message('warn'), showErrorMessage: message('error'),
      withProgress: async (_o, fn) => fn({ report: (r) => state.said.push({ kind: 'progress', text: r.message }) }, { onCancellationRequested: (f) => { state.stop = f; } }),
    },
    workspace: {
      workspaceFolders: folders.map((f) => ({ uri: Uri.file(f), name: f })), textDocuments: [], getConfiguration: () => ({ get: (_k, d) => d }),
      registerTextDocumentContentProvider: (_s, p) => { state.provider = p; return { dispose() {} }; },
      getWorkspaceFolder: (uri) => vscode.workspace.workspaceFolders.find((f) => uri.path.startsWith(`${f.uri.path}/`)),
      fs: { stat: async (uri) => { if (!state.git?.(uri.path)) throw new Error('not there'); return {}; } },
    },
    comments: { createCommentController: () => (state.controller = { dispose() {} }) },
  };
  const context = {
    subscriptions: [], globalState: memento(), workspaceState: memento(),
    secrets: { get: async (k) => secrets.get(k), store: async (k, v) => { secrets.set(k, v); await secretsChanged.fire({ key: k }); }, delete: async (k) => { secrets.delete(k); await secretsChanged.fire({ key: k }); }, onDidChange: secretsChanged.event },
  };
  const { _load } = Module;
  /** The extension, read again from its files as an editor that starts would. */
  const start = async (main) => {
    const load = createRequire(main);
    delete load.cache[load.resolve(main)];
    Module._load = function withVscode(id, ...rest) { return id === 'vscode' ? vscode : _load.call(this, id, ...rest); };
    try { await load(main).activate(context).ready; } finally { Module._load = _load; }
  };
  const stop = () => { for (const s of context.subscriptions.splice(0)) s.dispose(); };
  const items = async (id = 'isl.reviews', of) => { const { provider } = state.trees[id]; return (await provider.getChildren(of)).map((el) => ({ el, item: provider.getTreeItem(el) })); };
  return { vscode, state, secrets, context, start, stop, items, run: (id, ...args) => vscode.commands.executeCommand(`isl.${id}`, ...args), commands };
}
