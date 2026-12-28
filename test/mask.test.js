import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

/** People and customers stay here: what a model on another machine is given instead of them, and how they come back. */
const asked = [];
let answer = null;
const server = http.createServer(async (req, res) => {
  let s = ''; for await (const c of req) s += c;
  const body = s ? JSON.parse(s) : null;
  if (req.url === '/api/show') return res.end(JSON.stringify(body.model.startsWith('far') ? { remote_model: 'x', remote_host: 'https://models.example' } : {}));
  asked.push(body);
  return answer(res, body);
});
await new Promise((r) => { server.keepAliveTimeout = 0; server.listen(0, '127.0.0.1', r); });
process.env.OLLAMA_HOST = `http://127.0.0.1:${server.address().port}`;
process.env.OLLAMA_MODEL = 'near:8b';
process.env.ISL_LLM_PROVIDER = 'ollama';

const { tempDir } = await import('./tempDir.js');
await import('../src/db_iteration.js');
const { openProjectDb, closeProjectDb } = await import('../src/db.js');
openProjectDb(`${tempDir('mask-db')}/project.db`);
const { masker, checkedHidden } = await import('../src/core/mask.js');
const { chat } = await import('../src/ollama.js');
const { egressPolicy, setEgressPolicy } = await import('../src/core/egress.js');
const { egressSummary, listAudit, listEgress, verifyEgressChain } = await import('../src/platform/platformDb.js');
const { checkConflictMarkers } = await import('../src/iteration/conflictGate.js');
const { officialPage } = await import('../src/tools/libraryDocs.js');
after(() => { closeProjectDb(); server.closeAllConnections(); server.close(); });

const line = (o) => `${JSON.stringify(o)}\n`;
const NAME = /MASKED_[A-Z]+_[0-9A-F]{6}/;
const hides = (text, also) => { const m = masker(also); const out = m.mask(text); assert.equal(m.restore(out), text, 'it comes back as it was'); return out; };

test('people, cards and accounts are hidden, and what only looks like them is not', () => {
  for (const [kind, text] of [
    ['EMAIL', 'write to anna.rossi@azienda.it today'], ['IBAN', 'IBAN IT60X0542811101000000123456'], ['IBAN', 'IT60 X054 2811 1010 0000 0123 456'], ['CARD', 'card 4111 1111 1111 1111.'],
    ['TAXCODE', 'cf=RSSMRA85T10A562S'], ['SSN', 'ssn 078-05-1120'], ['PHONE', 'call +39 333 123 4567'], ['PHONE', '(212) 555-0142'], ['ADDRESS', 'from 93.184.216.34'],
  ]) assert.match(hides(text), new RegExp(`MASKED_${kind}_`), text);

  // What follows may be another number, and must not make a card or an account look like neither.
  for (const [text, out] of [
    ['4111 1111 1111 1111 12/27 123', /^MASKED_CARD_\w{6} 12\/27 123$/], ['99 4111 1111 1111 1111 12', /^99 MASKED_CARD_\w{6} 12$/], ['1234 5678 4111-1111-1111-1111', /^1234 5678 MASKED_CARD_\w{6}$/],
    ['3782 822463 10005 0129', /^MASKED_CARD_\w{6} 0129$/], ['4111111111111111 5500000000000004', /^MASKED_CARD_\w{6} MASKED_CARD_\w{6}$/],
    ['ES91 2100 0418 4502 0005 1332 EUR 1500', /^MASKED_IBAN_\w{6} EUR 1500$/], ['DE89370400440532013000 PAID 2026', /^MASKED_IBAN_\w{6} PAID 2026$/], ['IT60 X 05428 11101 000000123456 EUR', /^MASKED_IBAN_\w{6} EUR$/],
    ['ES9121000418450200051332 DE89370400440532013000', /^MASKED_IBAN_\w{6} MASKED_IBAN_\w{6}$/], ['+39 333 1234567 1500 EUR', /^MASKED_PHONE_\w{6} 1500 EUR$/],
  ]) assert.match(hides(text), out, text);

  for (const text of [
    'd="M10 20 30 40 50 60 70 80 45 32 12 5 3 9"', 'id-5500000000000004', '0.5500000000000004', '\u{1F600}\u{1F600} caf\u00e9@',
    'user@example.com', 'a@b.test', 'git@github.com:org/repo.git', 'logo@2x.png', '127.0.0.1:3000 and 192.168.1.20', 'const n = 4111111111111112;', '2026-12-27T10:15:30.000Z', 'v1.20.3', '0.0.0.0',
    'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d', 'sha 9f3341bcc18e8f148ada7116bd7d6a035b1fe2a3', '+1234567890\n+987', 'width: 1024px; z-index: 2147483647', 'RSSMRA85T10A562X', 'AB12 CD34',
  ]) assert.equal(hides(text), text, text);
});

test('the same person keeps one name, and two people never share one', () => {
  const m = masker();
  const [a, b, again] = m.mask('a.b@one.it c.d@two.it a.b@one.it').split(' ');
  assert.equal(a, again);
  assert.notEqual(a, b);
  assert.equal(m.count, 3);
  const many = masker();
  const people = Array.from({ length: 9000 }, (_, i) => `p${i}@firm.it`).join(' ');
  const out = many.mask(people);
  assert.equal(new Set(out.split(' ')).size, 9000);
  assert.equal(many.restore(out), people);
  assert.equal(m.restore('MASKED_EMAIL_000000'), 'MASKED_EMAIL_000000', 'a name it never gave stays as it is');
});

test('the company adds its own names and codes, without writing a regular expression', () => {
  const out = hides('Order of Rossi Impianti for CUST-004211, not CUST-42 nor xCUST-004211', ['Rossi Impianti', 'CUST-######']);
  assert.equal((out.match(/MASKED_HIDDEN_/g) || []).length, 2);
  assert.match(out, /not CUST-42 nor xCUST-004211/);
  assert.match(hides('rossi  impianti'.replace('  ', '\n'), ['Rossi Impianti']), NAME, 'over two lines, and in small letters');
  assert.deepEqual(checkedHidden([' Rossi   Impianti ', '', 'Rossi Impianti']), ['Rossi Impianti']);
  for (const no of [['ab'], ['x'.repeat(81)], ['---']]) assert.throws(() => checkedHidden(no), { status: 400 });
  assert.equal(hides('(.*) stays', ['(.*)+a']), '(.*) stays');
});

test('a model outside never sees them, its answer has them again, and the record says how many', async () => {
  setEgressPolicy({ mode: 'any', alsoHide: ['Rossi Impianti'] }, 'boss');
  assert.equal(JSON.parse(listAudit(1)[0].detail).alsoHide, 1, 'the names themselves are not in the record');
  let name;
  const pieces = [];
  answer = (res, body) => {
    name = NAME.exec(body.messages.at(-1).content)[0];
    res.write(line({ message: { content: `Tell ${name.slice(0, 9)}` } }));
    res.write(line({ message: { content: `${name.slice(9)} now. MASK` } }));
    res.end(line({ message: { content: '', tool_calls: [{ function: { name: 'edit', arguments: { new_string: `to = '${name}'` } } }] }, done: true, prompt_eval_count: 5, eval_count: 5 }));
  };
  const earlier = { role: 'assistant', content: '', tool_calls: [{ function: { name: 'write', arguments: { text: 'owner: anna@azienda.it' } } }] };
  const said = await chat({ model: 'far:70b', purpose: 'test', messages: [earlier, { role: 'user', content: 'anna@azienda.it' }], onToken: (t) => pieces.push(t) });
  const sent = JSON.stringify(asked.at(-1).messages);
  assert.equal(sent.includes('anna@'), false, 'not even in the arguments of an earlier tool');
  assert.equal(said.content, 'Tell anna@azienda.it now. MASK');
  assert.equal(pieces.join(''), said.content, 'and so while it is written');
  assert.equal(said.toolCalls[0].function.arguments.new_string, "to = 'anna@azienda.it'");
  assert.deepEqual([listEgress({ limit: 1 })[0].masked, egressSummary().masked, verifyEgressChain().ok], [2, 2, true]);

  answer = (res) => res.end(line({ message: { content: 'ok' }, done: true }));
  await chat({ model: 'near:8b', purpose: 'test', messages: [{ role: 'user', content: 'anna@azienda.it' }] });
  assert.equal(asked.at(-1).messages[0].content, 'anna@azienda.it', 'on this machine nothing is hidden');
  setEgressPolicy({ maskPeople: false });
  await chat({ model: 'far:70b', purpose: 'test', messages: [{ role: 'user', content: 'anna@azienda.it' }] });
  assert.equal(asked.at(-1).messages[0].content, 'anna@azienda.it', 'and it can be turned off');
  assert.equal(egressPolicy().alsoHide.length, 1);
});

test('a stand-in left in the code stops the change, and never becomes part of an address', () => {
  const left = checkConflictMarkers('+++ b/src/mail.js\n+const to = "MASKED_EMAIL_3F9A2C";\n');
  assert.equal(left.veto, true);
  assert.match(left.summary, /stands for something hidden/);
  assert.equal(checkConflictMarkers('+++ b/a.js\n-MASKED_EMAIL_3F9A2C\n+MASKED_INPUT\n').veto, false);
  const policy = { mode: 'any', approvedHosts: [], alsoHide: ['Rossi Impianti'] };
  assert.ok(officialPage('https://nodejs.org/api/anna@azienda.it', policy).why);
  assert.ok(officialPage('https://nodejs.org/docs/v20.11.1.1/api/fs.html', policy).url, 'a version is not the address of a computer');
});
