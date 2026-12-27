import crypto from 'node:crypto';
import http from 'node:http';

/**
 * The sign-in service of a company, as far as ISL sees it: it says where it is, signs with a real key, wants the secret
 * and the proof of the browser that asked, and says who somebody is. `people` maps the code it gives back to who it is;
 * `bend` lets a test make it lie. In a browser it shows one link for each of `people`: a click is a sign-in.
 */
export async function fakeCompany({ clientId = 'isl-test', secret = 'a secret only for this test', people = [], port = 0 } = {}) {
  const pair = () => crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const it = { clientId, secret, keys: [{ kid: 'first', ...pair() }], codes: new Map(), bend: {}, asked: [], ways: undefined, answers: true };
  const b64 = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
  it.sign = (claims, { key = it.keys.at(-1), header = {} } = {}) => {
    const text = `${b64({ alg: 'RS256', kid: key.kid, typ: 'JWT', ...header })}.${b64(claims)}`;
    return `${text}.${crypto.sign('sha256', Buffer.from(text), key.privateKey).toString('base64url')}`;
  };
  it.newKey = (kid) => { it.keys = [{ kid, ...pair() }]; };
  /** Somebody signs in there: the address the browser is sent back to. */
  it.signIn = (location, who) => {
    const asked = new URL(location).searchParams;
    const code = crypto.randomBytes(12).toString('hex');
    it.codes.set(code, { who, nonce: asked.get('nonce'), challenge: asked.get('code_challenge'), redirect: asked.get('redirect_uri') });
    const back = new URL(asked.get('redirect_uri'));
    back.searchParams.set('code', code);
    back.searchParams.set('state', asked.get('state'));
    return back;
  };
  const server = http.createServer((req, res) => {
    const say = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (!it.answers) return req.socket.destroy();
    if (req.url.startsWith('/authorize')) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(`<!doctype html><title>Example company</title><h1>Who are you?</h1>${people.map((who) => `<p><a href="${it.signIn(`${it.issuer}${req.url}`, who).href.replaceAll('&', '&amp;')}">${who.sub}</a></p>`).join('')}`);
    }
    if (req.url === '/.well-known/openid-configuration') {
      return say(200, { issuer: it.bend.issuer ?? it.issuer, authorization_endpoint: `${it.issuer}/authorize`, token_endpoint: `${it.issuer}/token`, jwks_uri: `${it.issuer}/keys`, ...(it.ways ? { token_endpoint_auth_methods_supported: it.ways } : {}) });
    }
    if (req.url === '/keys') return say(200, { keys: it.keys.map((k) => ({ ...k.publicKey.export({ format: 'jwk' }), kid: k.kid, use: 'sig', alg: 'RS256' })) });
    let text = '';
    req.on('data', (d) => { text += d; });
    return req.on('end', () => {
      const form = new URLSearchParams(text);
      it.asked.push({ inForm: form.has('client_secret'), type: req.headers['content-type'] });
      const [id, pass] = form.has('client_secret') ? [form.get('client_id'), form.get('client_secret')] : Buffer.from(String(req.headers.authorization).replace('Basic ', ''), 'base64').toString().split(':').map(decodeURIComponent);
      if (id !== clientId || pass !== secret || (it.onlyInForm && !form.has('client_secret'))) return say(401, { error: 'invalid_client' });
      const c = it.codes.get(form.get('code'));
      it.codes.delete(form.get('code')); // once
      const proof = crypto.createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url');
      if (!c || proof !== c.challenge || form.get('redirect_uri') !== c.redirect) return say(400, { error: 'invalid_grant', error_description: 'this code is not good' });
      const now = Math.floor(Date.now() / 1000);
      const claims = { iss: it.issuer, aud: clientId, iat: now, exp: now + 300, nonce: c.nonce, auth_time: now, email_verified: true, ...c.who, ...it.bend.claims };
      return say(200, { token_type: 'Bearer', access_token: 'x', id_token: it.bend.token?.(claims) ?? it.sign(claims) });
    });
  });
  await new Promise((r) => { server.listen(port, '127.0.0.1', r); });
  it.issuer = `http://127.0.0.1:${server.address().port}`;
  it.close = () => new Promise((r) => { server.close(r); server.closeAllConnections(); });
  return it;
}
