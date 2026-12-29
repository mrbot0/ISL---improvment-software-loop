import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** What the program that keeps the turn starts in the tests: it writes in a database, and leaves when it is asked. */
const dir = process.env.ISL_DATA_DIR;
const db = new DatabaseSync(path.join(dir, 'platform.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; CREATE TABLE IF NOT EXISTS t (id INTEGER PRIMARY KEY, x TEXT)');
const at = (what) => fs.appendFileSync(process.env.TEST_WHO, `${JSON.stringify({ at: Date.now(), who: process.env.ISL_MACHINE, what, turn: JSON.parse(process.env.ISL_KEPT).epoch, address: process.env.ISL_POSTGRES })}\n`);
at('starts');
const alive = setInterval(() => at('works'), 200);
const leave = () => { clearInterval(alive); at('stops'); process.exit(0); };
if (process.env.TEST_DEAF !== process.env.ISL_MACHINE) process.on('message', (m) => { if (m?.leave) leave(); });
process.on('disconnect', leave);
http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/write') db.prepare('INSERT INTO t (x) VALUES (?)').run(url.searchParams.get('x'));
  if (url.pathname === '/hand-over') process.send({ handOver: true });
  if (url.pathname === '/fall') process.exit(3);
  res.end(JSON.stringify(db.prepare('SELECT x FROM t ORDER BY id').all().map((r) => r.x)));
}).listen(Number(process.env.PORT), '127.0.0.1', () => process.send({ up: true }));
