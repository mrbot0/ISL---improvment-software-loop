import http from 'node:http';

/**
 * The three vaults ISL can read, on this machine: they answer like the documentation of each says.
 * `holds` is what is in them and can change while they run; `off` makes them silent; `asked` is what they were asked.
 */
export async function fakeVault(holds = {}) {
  const v = { holds, off: false, asked: [], tokens: new Set(['written-token']), given: 0, versions: 2 };
  const json = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  const newToken = () => { const t = `given-${++v.given}`; v.tokens = new Set(['written-token', t]); return t; };
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const part of req) body += part;
    const url = new URL(req.url, 'http://vault.test');
    v.asked.push({ method: req.method, path: url.pathname, query: url.search, headers: req.headers, body });
    if (v.off) return json(res, 503, { errors: ['sealed'] });

    /* HashiCorp */
    const login = /^\/v1\/auth\/([\w-]+)\/login$/.exec(url.pathname);
    if (login) {
      const said = JSON.parse(body);
      const good = login[1] === 'kubernetes' ? said.jwt === 'pod-pass' && said.role === 'isl' : said.role_id === 'role' && said.secret_id === 'its-secret';
      return good ? json(res, 200, { auth: { client_token: newToken(), lease_duration: 3600 } }) : json(res, 400, { errors: ['invalid role or secret ID'] });
    }
    if (url.pathname.startsWith('/v1/')) {
      if (!v.tokens.has(req.headers['x-vault-token'])) return json(res, 403, { errors: ['permission denied'] });
      if (url.pathname === '/v1/auth/token/renew-self') return json(res, 200, { auth: { renewable: true } });
      const name = url.pathname.slice(v.versions === 2 ? '/v1/secret/data/'.length : '/v1/secret/'.length);
      if (!Object.hasOwn(v.holds, name)) return json(res, 404, { errors: [] });
      return json(res, 200, v.versions === 2 ? { data: { data: v.holds[name], metadata: { version: 1 } } } : { data: v.holds[name] });
    }

    /* Azure */
    if (url.pathname.endsWith('/oauth2/v2.0/token')) return new URLSearchParams(body).get('client_secret') === 'app-secret' ? json(res, 200, { access_token: newToken(), expires_in: 3599 }) : json(res, 401, { error: 'invalid_client' });
    if (url.pathname === '/msi/token') return req.headers['x-identity-header'] === 'machine' ? json(res, 200, { access_token: newToken(), expires_on: String(Math.floor(Date.now() / 1000) + 3600) }) : json(res, 401, {});
    if (url.pathname.startsWith('/secrets/')) {
      if (!v.tokens.has(String(req.headers.authorization).replace('Bearer ', ''))) return json(res, 401, { error: { code: 'Unauthorized' } });
      const name = url.pathname.slice('/secrets/'.length);
      return Object.hasOwn(v.holds, name) ? json(res, 200, { value: v.holds[name], id: name }) : json(res, 404, { error: { code: 'SecretNotFound' } });
    }

    /* AWS */
    if (url.pathname === '/role') return json(res, 200, { AccessKeyId: 'ROLEKEY', SecretAccessKey: 'role-secret', Token: 'role-session', Expiration: new Date(Date.now() + 3600_000).toISOString() });
    if (req.headers['x-amz-target'] === 'secretsmanager.GetSecretValue') {
      if (!/^AWS4-HMAC-SHA256 Credential=\w+\/\d{8}\/eu-south-1\/secretsmanager\/aws4_request, SignedHeaders=[\w;-]+, Signature=[0-9a-f]{64}$/.test(req.headers.authorization)) return json(res, 400, { __type: 'IncompleteSignatureException' });
      const name = JSON.parse(body).SecretId;
      return Object.hasOwn(v.holds, name) ? json(res, 200, { Name: name, SecretString: v.holds[name] }) : json(res, 400, { __type: 'ResourceNotFoundException' });
    }
    return json(res, 404, {});
  });
  await new Promise((done) => { server.keepAliveTimeout = 0; server.listen(0, '127.0.0.1', done); });
  v.address = `http://127.0.0.1:${server.address().port}`;
  v.close = () => new Promise((done) => { server.closeAllConnections(); server.close(done); });
  return v;
}
