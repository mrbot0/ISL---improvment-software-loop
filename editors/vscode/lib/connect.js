'use strict';
const crypto = require('node:crypto');
const http = require('node:http');

/**
 * How the editor is connected. It opens the page of ISL in the browser, where the person is signed in and says yes. The
 * browser comes back to an address of this computer with a code, and the code is worth something only together with a
 * word that never left the editor.
 */
const HOW_LONG = 5 * 60_000;
const word = (bytes) => crypto.randomBytes(bytes).toString('base64url');
const escaped = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** The same letters are shown in the editor and in the page, to know that one is asking for the other. */
const lettersOf = (challenge) => challenge.replace(/[^a-z0-9]/gi, '').slice(0, 6).toUpperCase();

/**
 * @param {object} o
 * @param {import('./isl.js').Isl} o.isl
 * @param {string} o.name       what this editor is called in the list of the open sessions
 * @param {(url: string, letters: string) => any} o.open
 * @param {(stop: () => void) => any} [o.onStop]  for who gives up before the end
 * @param {{done: string}} o.words  what the browser says at the end
 * @returns {Promise<{token: string, user: {name: string, email: string}}|null>} null when they gave up
 */
async function connect({ isl, name, open, onStop = () => {}, words }) {
  const verifier = word(32);
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const state = word(18);
  let server;
  let late;
  try {
    const code = await new Promise((resolve, reject) => {
      server = http.createServer((req, res) => {
        const at = new URL(req.url, 'http://127.0.0.1');
        const given = at.searchParams.get('code');
        const ours = req.method === 'GET' && at.pathname === '/' && req.headers.host === `127.0.0.1:${server.address().port}` && at.searchParams.get('state') === state && given;
        res.writeHead(ours ? 200 : 404, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'", connection: 'close' });
        res.end(ours ? `<!doctype html><meta charset="utf-8"><meta name="color-scheme" content="light dark"><title>ISL</title><p style="font:16px system-ui;margin:20vh auto;max-width:30em;text-align:center">${escaped(words.done)}</p>` : '');
        if (ours) resolve(given);
      });
      server.on('error', reject);
      onStop(() => resolve(null));
      late = setTimeout(() => resolve(null), HOW_LONG);
      server.listen(0, '127.0.0.1', () => {
        // Nothing in it has to be written in another way inside an address: some editors do it, and some do not.
        const link = `${isl.address}/#connect-editor.${server.address().port}.${challenge}.${state}.${Buffer.from(name).toString('base64url')}`;
        Promise.resolve(open(link, lettersOf(challenge))).then((opened) => { if (opened === false) resolve(null); }, reject);
      });
    });
    return code && await isl.post('/api/auth/editor/token', { code, verifier });
  } finally {
    clearTimeout(late);
    server?.close();
  }
}

module.exports = { connect, lettersOf };
