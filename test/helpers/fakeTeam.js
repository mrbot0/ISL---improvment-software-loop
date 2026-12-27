import http from 'node:http';

/** In the place of `src/server.js`, for the tests of `teams.js`: says who it is, and falls when it is asked to. */
const server = http.createServer((req, res) => {
  if (req.url.startsWith('/api/fall')) process.exit(3);
  const parts = [];
  req.on('data', (d) => parts.push(d)).on('end', () => {
    res.writeHead(req.url.startsWith('/api/teapot') ? 418 : 200, { 'content-type': 'application/json', 'x-from': 'team' });
    res.end(JSON.stringify({ pid: process.pid, of: process.env.ISL_TEAM_OF, url: req.url, headers: req.headers, body: Buffer.concat(parts).toString() }));
  });
});
server.listen(0, '127.0.0.1', () => process.send({ up: server.address().port }));
process.on('message', (m) => { if (m.leave) process.exit(0); });
process.on('disconnect', () => process.exit(0));
