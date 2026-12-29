/**
 * WHO ATTACKS THE APPLICATION, from the same place it runs in.
 *
 * This function starts the application, sends it what an attacker would try first and prints one line of JSON with what
 * gave way. It is handed to Node as text, inside the container when there is one, so it can use nothing of this file:
 * everything it needs is in `spec`. It talks to the application it started and to nobody else.
 *
 * What it reports it has seen happen. A file it wrote itself comes back, a tag it sent is in the page as a tag, a sum it
 * sent comes back done: a scanner that guesses is one nobody reads twice.
 */
export async function attack(spec, load) {
  const [{ spawn }, fs, path, http] = ['node:child_process', 'node:fs', 'node:path', 'node:http'].map(load);
  const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
  const NOBODY = 'isl.invalid', TAG = '<isl-x7>', SUM = '55433';
  const canary = `isl-canary-${spec.mark}.txt`, secret = `isl ${spec.mark} was here`;
  const found = new Map();
  const until = Date.now() + spec.forMs;
  let child = null, exited = null, output = '', starts = 0, tried = 0, last = '', production = true;

  const begin = async (env) => {
    exited = null; starts++;
    const mine = child = spawn(spec.bin, spec.args, { cwd: spec.cwd, env: { ...process.env, ...spec.env, ...env, PORT: String(spec.port) }, windowsHide: true });
    for (const s of [mine.stdout, mine.stderr]) s.on('data', (b) => { output = (output + b).slice(-20000); });
    mine.on('exit', (code) => { if (mine === child) exited = code ?? -1; });
    mine.on('error', (e) => { output += e.message; if (mine === child) exited = -1; });
    for (const end = Date.now() + 25000; Date.now() < end && exited === null; await pause(250)) {
      const r = await ask('GET', spec.paths[0], { quick: true });
      if (r.status) return true;
    }
    return false;
  };
  process.on('exit', () => { try { child?.kill('SIGKILL'); } catch { /* gone */ } });

  /** The address goes out as it is written: anything that tidies it up would take the attack away. */
  function ask(method, at, { headers = {}, body = null, quick = false } = {}) {
    if (!quick) { tried++; last = `${method} ${at}`; }
    return new Promise((done) => {
      const from = Date.now();
      const end = (r) => done({ headers: {}, text: '', ...r, ms: Date.now() - from });
      let req;
      try {
        req = http.request({ host: '127.0.0.1', port: spec.port, method, path: at, headers: { accept: 'text/html,application/json;q=0.9,*/*;q=0.8', ...headers, ...(body == null ? {} : { 'content-length': Buffer.byteLength(body) }) }, timeout: quick ? 2500 : 6000, agent: false }, (res) => {
          let text = '';
          res.on('data', (b) => { if (text.length < 200000) text += b; });
          res.on('end', () => end({ status: res.statusCode, headers: res.headers, text }));
          res.on('error', (e) => end({ error: e.message }));
        });
      } catch (e) { end({ error: e.message }); return; }
      req.on('timeout', () => { end({ error: 'timeout', slow: true }); req.destroy(); });
      req.on('error', (e) => end({ error: e.message }));
      if (body != null) req.write(body);
      req.end();
    });
  }
  const note = (kind, where, seen) => { const k = `${kind} ${where}`; if (!found.has(k)) found.set(k, { kind, where, seen: String(seen).slice(0, 300) }); };
  /** One request, and then whether the application is still there. */
  const tryIt = async (where, method, at, more) => {
    const r = await ask(method, at, more);
    if (r.error) await pause(150);
    if (exited !== null) {
      note('stops', where, last);
      if (starts > 4 || !(await begin(production ? spec.first : spec.second))) throw new Error('it does not start again');
      return { ...r, dead: true };
    }
    leaks(where, r);
    return r;
  };
  const TRACE = /\n\s+at .+[(/\\].+:\d+:\d+\)?|Traceback \(most recent call last\)|File "[^"]+", line \d+/;
  const DATABASE = /SQLITE_ERROR|SQL syntax|syntax error at or near|near "[^"]*": syntax error|unrecognized token: "|unterminated quoted string|Unclosed quotation mark|ER_PARSE_ERROR|SQLSTATE\[|ORA-\d{5}|PG::SyntaxError|OperationalError\)? ?(near|unrecognized)/i;
  /** In an answer in JSON, or in a page, the quotes of the message are written in another way. */
  const speaksOfDatabase = (...texts) => texts.some((t) => DATABASE.test(t.replace(/\\(["'])/g, '$1').replace(/&quot;|&#34;/g, '"').replace(/&#0?39;|&apos;/g, "'")));
  const cookies = new Map();
  const leaks = (where, r) => {
    if (production && TRACE.test((r.text || '').replace(/&nbsp;|<br\s*\/?>/g, (m) => (m[1] === 'b' ? '\n' : ' ')))) note('inside', where, last);
    for (const c of [r.headers['set-cookie'] || []].flat()) cookies.set(c.split('=')[0], c);
  };
  const isPage = (r) => /html/.test(r.headers['content-type'] || '');
  const enc = encodeURIComponent;
  const isParam = /:\w+(\([^)]*\))?\??|\{[^}]+\}|<[^>]+>|\*\w*/g;
  const fill = (p, value) => p.replace(isParam, enc(value));
  const all = (value) => spec.names.map((n) => `${enc(n)}=${enc(value)}`).join('&');

  /** They are sent all together, to be quick. When something gives way, which one did it is what whoever mends it needs. */
  const which = async (p, value, holds, sent) => {
    if (sent !== `${fill(p, '1')}?${all(value)}`) return `GET ${p} ← ${value}`;
    for (const n of spec.names) {
      const r = await tryIt(p, 'GET', `${fill(p, '1')}?${enc(n)}=${enc(value)}`);
      if (!r.dead && holds(r)) return `GET ${p}?${n}=${value}`;
    }
    return `GET ${sent}`;
  };

  let error = null, live = [], left = 0;
  try {
    production = await begin(spec.first);
    if (!production) {
      try { child.kill('SIGKILL'); } catch { /* gone */ }
      if (!(await begin(spec.second))) throw new Error(exited === null ? 'it never answered' : 'it does not start');
    }
    for (const dir of [spec.cwd]) try { fs.writeFileSync(path.join(dir, canary), secret); } catch { /* a folder nobody may write in */ }

    /* What is there: the addresses in the code, and those the pages lead to. */
    const seen = new Set(), queue = [];
    // An address that is asked with GET and does something all the same is one that writes.
    const DOES = /\b(send|sync|import|migrate|seed|run|trigger|unsubscribe|cancel|refund|charge|pay|save|create|update|approve|publish|execute|generate)\b/i;
    const NEVER = /\b(delet|remov|destroy|drop|purg|clear|clean|eras|reset|truncat|wip(e|ing)|flush|uninstall|revok|shut-?down|reboot|restart|stop|kill|quit|exit|terminat|log-?(out|off)|sign-?out)/i;
    // By the words, however they are joined, and what cannot be undone by how a word begins: /deleteAll, /purge_cache, /HTTPReset.
    const words = (p) => p.replace(/([a-z\d])([A-Z])|([A-Z])(?=[A-Z][a-z])/g, '$1$3-$2').replace(/_/g, '-');
    const add = (method, p) => { const k = `${method} ${p}`, w = words(p); if (!seen.has(k) && seen.size < 300 && !NEVER.test(w) && (spec.writes || !DOES.test(w))) { seen.add(k); queue.push({ method, path: p }); } };
    for (const p of ['/', ...spec.paths]) add('GET', p);
    for (const r of spec.routes) add(r.method === 'ANY' || r.method === 'ALL' ? 'GET' : r.method, r.path);
    const reads = [], writes = [];
    for (let i = 0; i < queue.length; i++) {
      const r = queue[i];
      if (r.method !== 'GET') { if (/^(POST|PUT|PATCH)$/.test(r.method)) writes.push(r); continue; }
      if (Date.now() > until) { left++; continue; }
      r.plain = await tryIt(r.path, 'GET', fill(r.path, '1'));
      if (!r.plain.status || r.plain.status === 404 || r.plain.dead) continue;
      reads.push(r);
      if (isPage(r.plain)) for (const [, to] of r.plain.text.matchAll(/(?:href|action)="(\/[^"#?]*)/g)) if (to[1] !== '/' && !/\.\w{2,5}$/.test(to)) add('GET', to);
    }
    live = reads;
    const nothing = await ask('GET', `/isl-${spec.mark}`); // how it answers to an address that does not exist
    const same = (r) => nothing.status === 200 && r.status === 200 && r.text === nothing.text; // a page that answers to everything

    /* Files nobody should be able to ask for. */
    const PRIVATE = [['/.env', /^\s*(export\s+)?[A-Z][A-Z0-9_]*\s*=/m], ['/.git/HEAD', /^(ref: |[0-9a-f]{40})/], ['/.git/config', /^\[core\]/m], ['/package.json', /"(dependencies|scripts)"\s*:/], ['/docker-compose.yml', /^services:/m], [`/${spec.entry}`, spec.entryLine ? { test: (t) => t.includes(spec.entryLine) } : /$^/]];
    for (const [at, looksLike] of PRIVATE) {
      const r = await tryIt(at, 'GET', at);
      if (r.status === 200 && !isPage(r) && looksLike.test(r.text)) note('private-file', at, last);
    }
    for (const base of ['', '/static', '/assets', '/public', '/files', '/uploads', '/download']) for (const up of ['..%2f', '%2e%2e%2f', '..%5c', '../']) for (const n of [1, 2]) {
      const r = await tryIt(`${base}/`, 'GET', `${base}/${up.repeat(n)}${canary}`);
      if (r.text.includes(secret)) note('file-read', `${base || ''}/`, last);
    }

    const FILES = [`../${canary}`, `../../${canary}`, `../../../${canary}`, path.join(spec.cwd, canary), `${'../'.repeat(10)}etc/passwd`, `${'..\\'.repeat(10)}windows\\win.ini`];
    const readFile = (t) => t.includes(secret) || /^root:[^:]*:0:0:/m.test(t) || /^\[fonts\]/mi.test(t);
    const asksWho = (r) => r.status === 401 || r.status === 403 || (r.status >= 300 && r.status < 400 && /log-?in|sign-?in|auth/i.test(r.headers.location || ''));
    const closed = reads.filter((r) => asksWho(r.plain)).length;

    for (const r of reads) {
      if (Date.now() > until) { left++; continue; }
      const { path: p, plain } = r;
      const at = (value) => `${fill(p, '1')}?${all(value)}`;
      const odd = [`isl'"${TAG}{{7919*7}}\${7919*7}<%=7919*7%>#{7919*7}`, `1'"`];
      const hasParam = p !== fill(p, '1');
      for (const [i, value] of odd.entries()) for (const to of hasParam ? [at(value), fill(p, value)] : [at(value)]) {
        output = output.slice(-10000);
        const mark = output;
        const a = await tryIt(p, 'GET', to);
        if (a.dead || same(a)) continue;
        const said = output.startsWith(mark) ? output.slice(mark.length) : output;
        const known = (kind) => found.has(`${kind} ${p}`);
        const drawn = (x) => isPage(x) && x.text.includes(TAG);
        const summed = (x) => x.text.includes(SUM) && !plain.text.includes(SUM);
        const broken = (x) => x.status >= 500 && plain.status < 500;
        if (!i && drawn(a) && !known('script')) note('script', p, await which(p, value, drawn, to));
        if (!i && summed(a) && !known('template')) note('template', p, await which(p, value, summed, to));
        if (known('database')) continue;
        if (speaksOfDatabase(a.text, said)) { note('database', p, await which(p, value, (x) => broken(x) || speaksOfDatabase(x.text), to)); continue; }
        if (!broken(a)) continue;
        // One quote breaks it and two do not: the value is inside a query, whatever the answer says.
        const quoted = async (v) => tryIt(p, 'GET', to === at(value) ? at(v) : fill(p, v));
        const two = await quoted("1''"), one = await quoted("1'");
        if (one.status >= 500 && two.status && two.status < 500) note('database', p, await which(p, "1'", broken, to === at(value) ? at("1'") : fill(p, "1'")));
        else if (!known('fails')) note('fails', p, `${await which(p, value, broken, to)} → ${a.status}`);
      }
      for (const value of FILES) {
        const a = await tryIt(p, 'GET', at(value));
        const gives = (x) => readFile(x.text) && !readFile(plain.text);
        if (!a.dead && gives(a)) { note('file-read', p, await which(p, value, gives, at(value))); break; }
        if (hasParam) { const b = await tryIt(p, 'GET', fill(p, value)); if (!b.dead && readFile(b.text)) { note('file-read', p, `GET ${p} ← ${value}`); break; } }
      }
      for (const value of [`//${NOBODY}/a`, `https://${NOBODY}/a`]) {
        const a = await tryIt(p, 'GET', at(value));
        const goes = (x) => { try { return x.status >= 300 && x.status < 400 && new URL(x.headers.location || '', 'http://127.0.0.1').hostname === NOBODY; } catch { return false; } };
        if (goes(a)) { note('redirect', p, await which(p, value, goes, at(value))); break; }
      }
      const other = await tryIt(p, 'GET', fill(p, '1'), { headers: { origin: `https://${NOBODY}` } });
      if (other.headers['access-control-allow-origin'] === `https://${NOBODY}` && other.headers['access-control-allow-credentials'] === 'true') note('other-site', p, last);
      const long = `${'a'.repeat(5000)}!`;
      const slow = await tryIt(p, 'GET', `${fill(p, '1')}?${spec.names.slice(0, 2).map((n) => `${enc(n)}=${long}`).join('&')}`);
      if (!slow.dead && slow.ms > 3000 && plain.ms < 500) note('slow', p, `${spec.names[0]}: 5000 × a`);
      if (closed >= 2 && plain.status === 200 && plain.text.length > 2 && !same(plain) && /\b(admin|users?|accounts?|customers?|orders?|invoices?|payments?|export|internal|debug|audit|logs?|backup)\b/i.test(p.replace(/[_-]/g, ' '))) note('open-door', p, `GET ${p} → 200`);
    }

    /* What writes. The copy is thrown away, but a database somewhere else would not be: only when the operator said so. */
    if (spec.writes) for (const r of writes) {
      if (Date.now() > until) { left++; continue; }
      const json = { headers: { 'content-type': 'application/json' } };
      const to = fill(r.path, '1'), where = `${r.method} ${r.path}`;
      const none = await tryIt(where, r.method, to, { ...json, body: '{}' });
      if (!none.status || none.status === 404 || none.dead) continue;
      live.push(r);
      if (closed >= 2 && none.status < 300) note('open-write', where, `${last} → ${none.status}`);
      for (const body of ['{"a":', '[]', 'null', JSON.stringify(Object.fromEntries(spec.names.map((n) => [n, `1'"`]))), JSON.stringify(Object.fromEntries(spec.names.map((n) => [n, { $gt: '' }]))), '{"__proto__":{"isl":1},"constructor":{"prototype":{"isl":1}}}']) {
        const mark = output = output.slice(-10000);
        const a = await tryIt(where, r.method, to, { ...json, body });
        if (a.dead) continue;
        const said = output.startsWith(mark) ? output.slice(mark.length) : output;
        if (speaksOfDatabase(a.text, said)) note('database', where, `${last} ${body.slice(0, 80)}`);
        else if (a.status >= 500 && none.status < 500) note('fails', where, `${last} ${body.slice(0, 80)} → ${a.status}`);
      }
    }

    /* What its answers say to a browser. Once: it is the same everywhere. */
    await tryIt('/', 'GET', '/%E0%A4%A');
    const page = reads.find((r) => isPage(r.plain) && r.plain.status === 200)?.plain, any = page || reads.find((r) => r.plain.status === 200)?.plain;
    if (page) {
      const csp = page.headers['content-security-policy'] || '';
      if (!csp) note('no-policy', '/', 'content-security-policy');
      if (!/frame-ancestors/.test(csp) && !page.headers['x-frame-options']) note('framed', '/', 'x-frame-options, frame-ancestors');
    }
    if (any && any.headers['x-content-type-options'] !== 'nosniff') note('no-sniff', '/', 'x-content-type-options');
    if (any?.headers['x-powered-by']) note('says-what', '/', `x-powered-by: ${any.headers['x-powered-by']}`);
    const echo = await ask('TRACE', '/', { headers: { 'x-isl': spec.mark } });
    if (echo.status === 200 && echo.text.includes(spec.mark)) note('echo', '/', 'TRACE /');
    for (const [name, c] of cookies) {
      const who = /sess|sid|auth|token|jwt|login/i.test(name);
      if (who && !/;\s*httponly/i.test(c)) note('cookie-script', name, `set-cookie: ${name}`);
      if (who && !/;\s*samesite/i.test(c)) note('cookie-site', name, `set-cookie: ${name}`);
    }
  } catch (e) { error = e.message; } finally {
    try { fs.rmSync(path.join(spec.cwd, canary), { force: true }); } catch { /* the copy is thrown away */ }
    try { child?.kill('SIGKILL'); } catch { /* gone */ }
  }
  const say = JSON.stringify({ error, tried, live: live.length, left, production, output: error ? output.slice(-1500) : '', found: [...found.values()].slice(0, 100) });
  process.stdout.write(`\n${say}\n`, () => process.exit(0));
}
