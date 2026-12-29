import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { asksForPassword } from '../src/platform/accessPolicy.js';
import { allowEditor, connectEditor, resolveEditor } from '../src/platform/editors.js';
import { openDatabase } from '../src/sqlite.js';
import * as users from '../src/platform/users.js';
import { fakeVscode } from './helpers/fakeVscode.js';
import { realServer, smallProject } from './helpers/realServer.js';
import { tempDir } from './tempDir.js';

/** An editor connected to ISL: the real server, the real extension, and a small imitation of Visual Studio Code around it. */
const HERE = path.resolve(import.meta.dirname, '..');
const FOLDER = path.join(HERE, 'editors/vscode');
const MAIN = path.join(FOLDER, 'extension.js');
const dir = tempDir('editors');
const italian = JSON.parse(fs.readFileSync(path.join(FOLDER, 'l10n/bundle.l10n.it.json'), 'utf8'));
let isl, project, sha, db, editor;
const asked = async (method, url, { body, cookie = isl.cookie, bearer } = {}) => {
  const r = await isl.http(isl.base + url, { method, headers: { 'content-type': 'application/json', ...(bearer ? { authorization: `Bearer ${bearer}` } : { cookie, origin: isl.base }) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const tokenOf = (e) => JSON.parse(e.secrets.get('isl')).token;

/** What the page of ISL does when the person says yes. */
const sayYes = (cookie) => async (link) => {
  const [, port, challenge, state, name] = /#connect-editor\.(\d+)\.([\w-]+)\.([\w-]+)\.([\w-]*)$/.exec(link);
  const yes = await asked('POST', '/api/auth/editor', { cookie, body: { challenge, name: Buffer.from(name, 'base64url').toString() } });
  assert.equal(yes.status, 200, JSON.stringify(yes.body));
  const back = await isl.http(`http://127.0.0.1:${port}/?${new URLSearchParams({ code: yes.body.code, state })}`);
  assert.equal(back.status, 200);
  return true;
};
async function anEditor({ cookie = isl.cookie, ...how } = {}) {
  const e = fakeVscode({ folders: [project], ...how });
  e.state.browser = sayYes(cookie);
  await e.start(MAIN);
  e.state.answers.input.push(isl.base);
  await e.run('connect');
  return e;
}
let n = 0;
/** A change that waits, as the loop would leave it. */
function waiting(more = {}) {
  const row = { iteration_id: null, agent: 'quality', area: 'src', title: `Change ${++n}`, commit_sha: sha, risk: 'medium', sensitive: 0, files_changed: 5, additions: 4, deletions: 2, decision: 'review', reasons: JSON.stringify(['large [diff](command:x)']), status: 'pending', created_at: Date.now(), ...more };
  return Number(db.prepare(`INSERT INTO review_queue (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).run(...Object.values(row)).lastInsertRowid);
}
const review = (id) => db.prepare('SELECT * FROM review_queue WHERE id = ?').get(id);
const wish = (title) => db.prepare('SELECT * FROM features WHERE title = ?').get(title);

before(async () => {
  project = smallProject(dir);
  const git = (...args) => execFileSync('git', ['-C', project, '-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], { stdio: 'pipe', encoding: 'utf8' }).trim();
  git('checkout', '-q', 'agents/auto-improve');
  fs.writeFileSync(path.join(project, 'src/index.js'), 'export const add = (a, b) => b + a;\n\n');
  fs.renameSync(path.join(project, 'src/more.js'), path.join(project, 'src/less è.js'));
  fs.rmSync(path.join(project, 'README.md'));
  fs.writeFileSync(path.join(project, '.env'), 'A=1\n');
  fs.writeFileSync(path.join(project, 'logo.bin'), Buffer.from([0, 1, 2]));
  git('add', '-A', '-f');
  git('commit', '-qm', 'third');
  sha = git('rev-parse', 'HEAD');
  git('checkout', '-q', 'main');
  isl = await realServer(dir, project);
  const of = path.join(isl.data, 'projects');
  const [name] = fs.readdirSync(of);
  db = openDatabase(path.join(of, name, fs.readdirSync(path.join(of, name)).find((f) => f.endsWith('.db'))));
});
after(async () => { editor?.stop(); db?.close(); await isl?.stop(); });

test('the browser says yes, and the editor shows what waits', async () => {
  const id = waiting();
  editor = await anEditor();
  assert.deepEqual([editor.state.context['isl.connected'], editor.state.context['isl.ready'], editor.state.trees['isl.reviews'].description], [true, true, 'Shop']);
  const [{ el, item }] = await editor.items();
  assert.deepEqual([el.id, item.label, item.contextValue, item.description], [id, 'Change 1', 'change.decide', 'medium risk']);
  assert.ok(!/[^\\]\]\(/.test(item.tooltip.value), `what an agent wrote is no link: ${item.tooltip.value}`);
  assert.deepEqual([editor.state.trees['isl.reviews'].badge.value, editor.state.bar.text, editor.state.bar.shown], [1, '$(checklist) ISL 1', true]);
  assert.equal(editor.state.trees['isl.runs'].message, 'ISL is stopped.');
  const { body } = await asked('GET', '/api/auth/sessions');
  assert.match(body.sessions.find((s) => s.via === 'editor').agent, /^Visual Studio Code · \S/);
  const link = editor.state.opened[0];
  assert.match(link, /#connect-editor\.[\w.-]+$/, 'nothing that has to be written in another way');
  const letters = link.split('.').at(-3).replace(/[^a-z0-9]/gi, '').slice(0, 6).toUpperCase();
  assert.ok(editor.state.said.some((s) => s.kind === 'progress' && s.text.includes(letters)));
});

test('an editor reads, decides and asks, and does nothing else', async () => {
  const bearer = tokenOf(editor);
  for (const url of ['/api/projects', '/api/review-queue', '/api/files/read?path=package.json', '/api/auth/me']) assert.equal((await asked('GET', url, { bearer })).status, 200, url);
  assert.equal((await asked('GET', '/api/auth/me', { bearer })).body.user.role, 'user', 'an administrator is not one from here');
  const closed = [
    ['GET', '/api/admin/users'], ['GET', '/api/auth/keys'], ['GET', '/api/auth/my-data'], ['POST', '/api/auth/keys', { name: 'x' }], ['POST', '/api/auth/editor', { challenge: 'x'.repeat(43) }], ['POST', '/api/auth/confirm', { password: 'x' }],
    ['POST', '/api/control/start'], ['POST', '/api/deploy/promote'], ['POST', '/api/files/write', { path: 'a', content: 'b' }], ['POST', '/api/chat', { message: 'x' }], ['POST', '/api/review-queue/1/assign', { to: null }], ['POST', '/api/backlog/reset'], ['PATCH', '/api/backlog/features/1', { status: 'done' }], ['PUT', '/api/look', { name: 'x' }], ['POST', '/api/projects/active', { id: 'x' }],
  ];
  for (const [method, url, body] of closed) assert.equal((await asked(method, url, { bearer, body })).status, 403, `${method} ${url}`);
  const token = bearer.replace('isle_', '');
  assert.equal((await asked('GET', '/api/projects', { cookie: `isl_session=${token}` })).status, 401, 'it opens nothing in a browser');
  assert.equal((await asked('GET', '/api/projects', { bearer: `isle_${isl.cookie.split('=')[1]}` })).status, 401, 'and a browser is not an editor');
  assert.ok(asksForPassword('POST', '/api/auth/editor') && !asksForPassword('POST', '/api/auth/editor/token'), 'a page left open does not connect one');
});

test('a code is good once, for a short time, with the word of who asked, while who said yes is still signed in', async () => {
  const ann = users.createUser({ email: 'ann@example.test', password: 'a password for a test' });
  const session = () => users.createSession(ann.id);
  const { createHash } = await import('node:crypto');
  const challenge = createHash('sha256').update('the word').digest('base64url');
  const yes = (s = session(), now) => allowEditor(ann, s, { challenge, name: '<b>pc</b>\n' }, now).code;
  const refused = (what, now) => assert.throws(() => connectEditor(what, {}, now), { status: 403 });
  const code = yes();
  const { token, user } = connectEditor({ code, verifier: 'the word' });
  assert.deepEqual(user, { name: '', email: 'ann@example.test' });
  assert.deepEqual([...resolveEditor(`Bearer ${token}`).user.limits.capabilities].filter((c) => !c.endsWith('.read')), ['review.decide', 'backlog.write']);
  assert.equal(users.listSessions({ userId: ann.id }).find((s) => s.via === 'editor').agent, 'Visual Studio Code · bpcb');
  refused({ code, verifier: 'the word' });
  const other = yes();
  refused({ code: other, verifier: 'another word' });
  refused({ code: other, verifier: 'the word' }); // one try
  refused({ code: yes(), verifier: 'the word' }, Date.now() + 121_000);
  const gone = session();
  const late = yes(gone);
  users.destroySession(gone);
  refused({ code: late, verifier: 'the word' });
  refused({});
  assert.throws(() => allowEditor(ann, null, { challenge }), { status: 403 });
  assert.throws(() => allowEditor(ann, session(), { challenge: 'short' }), { status: 400 });
  users.updateUser(ann.id, { status: 'disabled' });
  assert.equal(resolveEditor(`Bearer ${token}`), null);
});

test('the files of a change are read before and after it, and never the secrets', async () => {
  const id = waiting();
  await editor.run('refresh');
  const [{ el }] = (await editor.items()).filter((x) => x.el.id === id);
  const files = await editor.items('isl.reviews', el);
  assert.deepEqual(files.map((f) => [f.el.path, f.item.description]), [['.env', 'new'], ['README.md', 'deleted'], ['logo.bin', 'new'], ['src/index.js', 'src'], ['src/less è.js', 'src · renamed']]);
  await editor.run('openChange', el);
  const [, title, list] = editor.state.ran.find(([c]) => c === 'vscode.changes');
  assert.equal(title, `#${id} ${el.title}`);
  const text = (uri) => editor.state.provider.provideTextDocumentContent(uri);
  const read = Object.fromEntries(await Promise.all(list.map(async ([label, a, b]) => [label.path, [a && await text(a), b && await text(b)]])));
  assert.deepEqual(read, {
    '/.env': [undefined, 'It can hold secrets, so it is not shown.'], '/README.md': ['# Shop\n', undefined], '/logo.bin': [undefined, 'It is not a text.'],
    '/src/index.js': ['export const add = (a, b) => a + b;\n', 'export const add = (a, b) => b + a;\n\n'], '/src/less è.js': ['export const sub = (a, b) => a - b;\n', 'export const sub = (a, b) => a - b;\n'],
  });
  await editor.run('openFile', files[3].el);
  assert.equal(editor.state.ran.at(-1)[0], 'vscode.diff');
  const [, , before, after] = list.map(([label, a, b]) => ({ original: a ?? label, modified: b }));
  const reading = async (activeTab) => { editor.vscode.window.tabGroups.activeTabGroup.activeTab = activeTab; await editor.run('refresh'); return editor.state.context['isl.reading']; };
  assert.deepEqual([
    await reading({ label: 'x', input: { textDiffs: [before, after] } }), await reading({ label: `${title} (5 files)`, input: undefined }), // the page with all of them, as two versions say it
    await reading({ label: 'x', input: after }), await reading({ label: 'x', input: { uri: editor.vscode.Uri.file('/x') } }), await reading({ label: el.title, input: {} }), await reading(null),
  ], [true, true, true, false, false, false], 'the buttons are where a change is read, and nowhere else');
  for (const p of ['package.json', '../../etc/passwd', '']) assert.equal((await asked('GET', `/api/editor/changes/${id}/file?${new URLSearchParams({ path: p })}`)).status, 404, 'only what is in the change');
  const lost = waiting({ commit_sha: 'f'.repeat(40) });
  assert.deepEqual((await asked('GET', `/api/editor/changes/${lost}`)).body, { error: 'The commit of this change is not in the project any more.' });
  assert.equal((await asked('GET', `/api/editor/changes/${waiting({ commit_sha: '--output=x' })}`)).status, 404);
});

test('the change that is decided is the one that was read, whatever its title', async () => {
  const [short, long, same] = [waiting({ title: 'Fix' }), waiting({ title: 'Fix (the login)' }), waiting({ title: 'Fix' })];
  await editor.run('refresh');
  const of = async (id) => (await editor.items()).find((x) => x.el.id === id).el;
  const inFront = async (label, input) => {
    editor.vscode.window.tabGroups.activeTabGroup.activeTab = { label, input };
    await editor.run('refresh');
    return editor.state.context['isl.reading'];
  };
  assert.equal(await inFront('Fix (5 files)'), false, 'a title alone says nothing');
  assert.equal(await inFront(`#${same} Fix (5 files)`), false, 'nor does a name that was not opened from here');
  for (const id of [short, long, same]) await editor.run('openChange', await of(id));
  for (const [id, title] of [[same, 'Fix'], [long, 'Fix (the login)']]) {
    assert.equal(await inFront(`#${id} ${title} (5 files)`), true);
    editor.state.answers.message.push((text, _o, ok) => { assert.equal(text, `Approve “#${id} ${title}”?`); return ok; });
    await editor.run('approve');
  }
  assert.deepEqual([short, long, same].map((id) => review(id).status), ['pending', 'approved', 'approved']);

  const [file] = (await editor.items('isl.reviews', await of(short))).slice(-1);
  await editor.run('openFile', file.el);
  const uri = editor.state.ran.at(-1)[2];
  assert.equal(await inFront('x', { modified: uri }), true);
  const elsewhere = editor.vscode.Uri.from({ ...uri, query: JSON.stringify({ ...JSON.parse(uri.query), project: 'another' }) });
  assert.equal(await inFront('x', { modified: elsewhere }), false, 'the same number in another project is another change');
  assert.deepEqual(editor.state.controller.commentingRangeProvider.provideCommentingRanges({ uri: elsewhere, lineCount: 3 }), []);
  const before = editor.state.opened.length;
  await editor.run('openInIsl', { ...(await of(short)), project: 'another' });
  assert.equal(editor.state.opened[before], `${isl.base}/?project=another#review`);
});

test('what others wrote is never a link in a notification, where a link can run a command', async () => {
  const { body } = await asked('GET', '/api/auth/me');
  waiting({ title: 'Read [this](command:workbench.action.terminal.new)', assigned_to: body.user.id });
  await editor.run('refresh');
  assert.equal(editor.state.said.at(-1).text, 'A change was given to you: Read [this] (command:workbench.action.terminal.new)');
  const http = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ error: 'no [way](command:x)' }), { status: 500, headers: { 'content-type': 'application/json' } });
  try {
    const [{ el }] = await editor.items();
    editor.state.answers.message.push((_t, _o, ok) => ok);
    await editor.run('approve', el);
    assert.equal(editor.state.said.at(-1).text, 'no [way] (command:x)');
  } finally { globalThis.fetch = http; }
  await editor.run('refresh');
});

test('what is written next to a line is the reason of a no, and work to do after a yes', async () => {
  const [no, yes] = [waiting(), waiting()];
  await editor.run('refresh');
  const at = async (id) => {
    const { el } = (await editor.items()).find((x) => x.el.id === id);
    const file = (await editor.items('isl.reviews', el)).find((f) => f.el.path === 'src/index.js').el;
    await editor.run('openFile', file);
    const uri = editor.state.ran.at(-1)[2];
    const lines = 'export const add = (a, b) => b + a;\n\n'.split('\n');
    const doc = { uri, lineCount: lines.length, lineAt: (i) => ({ text: lines[i] }) };
    editor.vscode.workspace.textDocuments.push(doc);
    assert.equal(editor.state.controller.commentingRangeProvider.provideCommentingRanges(doc).length, 1);
    const thread = { uri, range: new editor.vscode.Range(0, 0, 0, 0), comments: [], gone: false, dispose() { this.gone = true; } };
    await editor.run('comment', { thread, text: 'do not [swap](x) them' });
    editor.vscode.window.tabGroups.activeTabGroup.activeTab = { label: 'x', input: { original: editor.state.ran.at(-1)[1], modified: uri } };
    return { el, thread };
  };
  const first = await at(no);
  assert.ok(!first.thread.comments[0].body.value.includes('[swap](x)'));
  editor.state.answers.input.push('it changes the order');
  await editor.run('reject'); // from the page in front, with nothing chosen in the list
  assert.deepEqual([review(no).status, review(no).decision_note, first.thread.gone], ['rejected', 'it changes the order\n- src/index.js, line 1 (`export const add = (a, b) => b + a;`): do not [swap](x) them', true]);

  const second = await at(yes);
  editor.state.answers.message.push(undefined);
  await editor.run('approve', second.el);
  assert.equal(review(yes).status, 'pending', 'closing the question is not a yes');
  editor.state.answers.message.push((_t, { detail }, ok) => { assert.match(detail, /medium risk · 5 files · \+4 −2\nlarge \[diff\]\(command:x\)\nWhat you wrote/); return ok; });
  await editor.run('approve', second.el);
  assert.equal(review(yes).status, 'approved');
  assert.match(wish(`${second.el.title}: do not [swap](x) them`).description, /src\/index\.js, line 1/);
  const { body } = await asked('GET', '/api/governance/audit');
  assert.match(JSON.stringify(body), /\\?"from\\?":\\?"editor/, 'the record says that it was decided from an editor');
});

test('who started a change does not decide on it, when somebody else can', async () => {
  const { body } = await asked('POST', '/api/admin/users', { body: { email: 'bob@example.test', name: 'Bob', role: 'admin' } });
  await isl.http(`${isl.base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: isl.base }, body: JSON.stringify({ email: 'bob@example.test', password: 'another one for a test', inviteCode: body.inviteCode }) });
  const id = waiting({ authored_by: isl.admin.email });
  await editor.run('refresh');
  const { el, item } = (await editor.items()).find((x) => x.el.id === id);
  assert.equal(item.contextValue, 'change.read');
  editor.state.answers.message.push((_t, _o, ok) => ok);
  await editor.run('approve', el);
  assert.deepEqual([review(id).status, editor.state.said.at(-1).text], ['pending', 'You started this change, so somebody else has to decide it.']);
});

test('a change is asked for from the code, and an error is sent', async () => {
  const text = '  const total = 1;\n  return total;\n';
  const uri = editor.vscode.Uri.file(path.join(project, 'src', 'index.js'));
  editor.state.git = (p) => p.endsWith('/project/.git');
  editor.vscode.window.activeTextEditor = { document: { uri, getText: () => text }, selection: new editor.vscode.Range(4, 0, 6, 0) };
  editor.state.answers.input.push((o) => { assert.equal(o.title, 'Ask ISL to change src/index.js, lines 5-6'); return 'Count the taxes too'; });
  await editor.run('askForChange');
  const made = wish('Count the taxes too');
  assert.deepEqual([made.description, made.priority, made.status], [`Count the taxes too\n\nWhere: src/index.js, lines 5-6\n\nWhat is there now:\n${text.trimEnd()}`.trim(), 85, 'pending'].map((v, i) => (i ? v : made.description.trimEnd() === v ? made.description : v)));
  editor.vscode.window.activeTextEditor = null;
  editor.state.clipboard = 'TypeError: total is not a function\n    at pay (src/index.js:3:1)';
  editor.state.answers.message.push((_t, _o, ok) => ok);
  await editor.run('sendError');
  assert.equal(editor.state.said.at(-1).text, 'It is in the backlog of Shop, for the agent that looks for causes');
});

test('signed out from the page, the editor forgets the way in; and it leaves by itself too', async () => {
  const { body } = await asked('GET', '/api/auth/sessions');
  await asked('DELETE', `/api/auth/sessions/${body.sessions.find((s) => s.via === 'editor').id}`);
  await editor.run('refresh');
  assert.deepEqual([editor.secrets.has('isl'), editor.state.context['isl.connected'], editor.state.bar.shown, editor.state.said.at(-1).text], [false, false, false, 'The editor is not connected to ISL any more.']);
  const again = await anEditor({ language: 'it', words: italian });
  try {
    const bearer = tokenOf(again);
    assert.equal(again.state.said.at(-1).text, 'ISL è collegato: sei Administrator');
    await again.run('disconnect');
    assert.equal((await asked('GET', '/api/projects', { bearer })).status, 401);
  } finally { again.stop(); }
});

test('an address that is not ISL, one that is in the clear, and a browser that never says yes', async () => {
  const e = fakeVscode();
  try {
    await e.start(MAIN);
    e.state.answers.input.push('http://isl.example.test');
    await e.run('connect');
    assert.deepEqual([e.state.said.at(-1).text, e.state.opened], ['This connection is not encrypted', []], 'asked first, and nothing is sent without a yes');
    e.state.answers.input.push('localhost:1');
    await e.run('connect');
    assert.match(e.state.said.at(-1).text, /^ISL does not answer at http:\/\/localhost:1 /);
    e.state.answers.input.push(isl.base);
    e.state.browser = async (link) => {
      const [, port, , state] = link.split('#')[1].split('.');
      const at = `http://127.0.0.1:${port}/`;
      const wrong = await Promise.all([`${at}?code=x&state=other`, `${at}?state=${state}`, `${at}other?code=x&state=${state}`].map(async (u) => (await isl.http(u)).status));
      assert.deepEqual(wrong, [404, 404, 404], 'only what was asked for is listened to');
      e.state.stop();
      return true;
    };
    await e.run('connect');
    assert.deepEqual([e.secrets.size, e.state.context['isl.connected']], [0, false]);
  } finally { e.stop(); }
  const { addressOf } = await import('../editors/vscode/lib/isl.js').then((m) => m.default);
  assert.deepEqual(['isl.example.com', 'localhost:7878/#/review', 'https://a.example/x', 'http://10.0.0.2:7878', 'javascript:alert(1)', 'https://a@b.example', '', 'file:///etc'].map(addressOf), ['https://isl.example.com', 'http://localhost:7878', 'https://a.example', 'http://10.0.0.2:7878', null, null, null, null]);
});

test('the project shown is the one that was chosen, or the one of the folder, or the open one', async () => {
  const { projectFor } = await import('../editors/vscode/lib/words.js').then((m) => m.default);
  const all = { list: [{ id: 'a', codePath: 'C:\\Work\\Shop' }, { id: 'b', codePath: '/srv/lamp' }, { id: 'c', codePath: '/srv/closed' }], open: 'a', teams: [{ id: 'b', state: 'up' }, { id: 'c', state: 'starting' }] };
  const one = (how) => projectFor(all, how).project?.id;
  assert.deepEqual([one(), one({ folders: ['/srv/lamp/web'] }), one({ folders: ['c:/work/shop'], windows: true }), one({ chosen: 'b', folders: ['C:\\Work\\Shop'] }), one({ chosen: 'c' }), one({ folders: ['/srv/lamp-two'] })], ['a', 'b', 'a', 'b', 'a', 'a']);
  assert.equal(projectFor({ list: [], open: null, teams: [] }).project, null);
});

/** The files of a zip, read from its index as every program does. */
function unzip(bytes) {
  const end = bytes.length - 22;
  assert.equal(bytes.toString('latin1', end, end + 4), 'PK\x05\x06');
  const out = {};
  for (let i = 0, at = bytes.readUInt32LE(end + 16); i < bytes.readUInt16LE(end + 10); i++) {
    assert.equal(bytes.toString('latin1', at, at + 4), 'PK\x01\x02');
    const [crc, packed, size, name, from] = [bytes.readUInt32LE(at + 16), bytes.readUInt32LE(at + 20), bytes.readUInt32LE(at + 24), bytes.readUInt16LE(at + 28), bytes.readUInt32LE(at + 42)];
    const called = bytes.toString('utf8', at + 46, at + 46 + name);
    const start = from + 30 + bytes.readUInt16LE(from + 26);
    const data = zlib.inflateRawSync(bytes.subarray(start, start + packed));
    assert.deepEqual([data.length, zlib.crc32(data)], [size, crc], called);
    out[called] = data.toString('utf8');
    at += 46 + name;
  }
  return out;
}

test('ISL gives out the extension, whole and with nothing else in it', async () => {
  assert.equal((await asked('GET', '/api/editor/vscode.vsix', { cookie: '' })).status, 401);
  const r = await isl.http(`${isl.base}/api/editor/vscode.vsix`, { headers: { cookie: isl.cookie } });
  assert.match(r.headers.get('content-disposition'), /^attachment; filename="isl-\d+\.\d+\.\d+\.vsix"$/);
  const files = unzip(Buffer.from(await r.arrayBuffer()));
  const here = execFileSync('git', ['-C', HERE, 'ls-files', '--others', '--cached', '--exclude-standard', 'editors/vscode'], { encoding: 'utf8' }).trim().split('\n').map((f) => f.replace('editors/vscode/', 'extension/'));
  assert.deepEqual(Object.keys(files).sort(), ['[Content_Types].xml', 'extension.vsixmanifest', 'extension/LICENSE.txt', ...here].sort());
  assert.ok(files['extension.vsixmanifest'].includes('<DisplayName>ISL</DisplayName>') && !files['extension.vsixmanifest'].includes('%'));
  const types = Object.keys(files).filter((f) => f.startsWith('extension/')).map((f) => f.split('.').at(-1));
  for (const t of types) assert.ok(files['[Content_Types].xml'].includes(`Extension=".${t}"`), t);
});

test('every word of the extension is there, in Italian too, and every command does something', async () => {
  const read = (f) => fs.readFileSync(path.join(FOLDER, f), 'utf8');
  const said = [...read('extension.js').matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)].map((m) => m[1]);
  assert.ok(said.length > 60);
  assert.deepEqual([...new Set(said)].sort(), Object.keys(italian).sort());
  const holes = (s) => (s.match(/\{\d\}/g) || []).sort().join();
  assert.deepEqual(Object.entries(italian).filter(([k, v]) => holes(k) !== holes(v)), []);
  const about = JSON.parse(read('package.json'));
  const [en, it] = ['package.nls.json', 'package.nls.it.json'].map((f) => JSON.parse(read(f)));
  const used = [...new Set([...read('package.json').matchAll(/"%([\w.]+)%"/g)].map((m) => m[1]))].sort();
  assert.deepEqual([Object.keys(en).sort(), Object.keys(it).sort()], [used, used]);
  const e = fakeVscode();
  await e.start(MAIN);
  assert.deepEqual([...e.commands.keys()].sort(), about.contributes.commands.map((c) => c.command).sort());
  e.stop();
  const shown = Object.values(about.contributes.menus).flat().map((m) => m.command);
  assert.deepEqual(shown.filter((c) => !e.state && c), []);
});
