import http from 'node:http';

/**
 * What a machine answers while it waits for its turn. `/api/health`: it is alive. `/api/ready`: it is not the one to send
 * people to. Which machine is at work is not said to whoever has not signed in.
 */
const page = (say) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="refresh" content="5"><title>ISL</title>
<style>body{font:16px/1.6 system-ui,sans-serif;margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1120;color:#e2e8f0}main{max-width:32rem;padding:2rem}h1{font-size:1.25rem}p{color:#94a3b8}</style>
<main><h1>This machine is waiting</h1><p>${say}</p></main></html>`;

export function waitingServer({ port, host, why }) {
  const server = http.createServer((req, res) => {
    const where = (req.url || '/').split('?')[0];
    const say = why();
    const json = (status, body) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
    if (where === '/api/health') return json(200, { ok: true });
    if (where.startsWith('/api/')) return json(503, { ok: false, waiting: true, error: say });
    res.writeHead(503, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'retry-after': '5', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" });
    return res.end(page(say));
  });
  let wanted = true;
  let again = null;
  const listen = () => { if (wanted) server.listen(port, host); };
  server.on('error', (err) => { if (err.code !== 'EADDRINUSE') console.error(`[machine] the waiting page is not there: ${err.message}`); clearTimeout(again); again = setTimeout(listen, 1000); });
  listen();
  return { close: () => new Promise((done) => { wanted = false; clearTimeout(again); if (!server.listening) { done(); return; } server.close(done); server.closeAllConnections(); }) };
}
