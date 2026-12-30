import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { measurePage, tell } from '../src/workbench/measurePage.js';
import { settled, still } from './pictures.mjs';

/** The look of every component: the catalogue (dashboard/catalog) built from a commit, and a picture of each state. */
const ROOT = path.resolve(import.meta.dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };
const WIDTH = 900;

/** @param {string} dashboard the folder of the interface, whatever commit it comes from */
export function buildCatalogue(dashboard, out) {
  execFileSync(process.execPath, [path.join(ROOT, 'dashboard/node_modules/vite/bin/vite.js'), 'build', '--mode', 'catalog', '--logLevel', 'error', '--outDir', out, '--emptyOutDir'], { cwd: dashboard, stdio: ['ignore', 'ignore', 'pipe'] });
  return out;
}

async function served(folder, work) {
  const server = http.createServer((req, res) => {
    const file = path.join(folder, path.normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)));
    if (!file.startsWith(folder) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404).end(); return; }
    res.setHeader('content-type', TYPES[path.extname(file)] || 'application/octet-stream');
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  try { return await work(`http://127.0.0.1:${server.address().port}`); } finally { server.closeAllConnections(); server.close(); }
}

/**
 * Every state of a built catalogue, in one width and one theme.
 * @returns {Promise<Map<string, {png: Buffer|null, problems: string[]}>>} by `piece/state`
 */
export const look = (browser, folder, { theme = 'dark', width = WIDTH, phone = false, pictures = true } = {}) => served(folder, async (origin) => {
  const page = await browser.page({ width, height: 640, touch: phone, dark: theme === 'dark', allow: (u) => u.origin === origin });
  const out = new Map();
  try {
    await page.goto(`${origin}/catalog.html?theme=${theme}#none`);
    const pieces = await page.evaluate('window.PIECES');
    for (const { id, state } of pieces.flatMap((p) => p.states.map((s) => ({ id: p.id, state: s })))) {
      const name = `${id}/${state}`;
      page.errors.length = 0;
      await page.evaluate((h) => { window.letGo?.(); location.hash = h; }, `#${id}/${encodeURIComponent(state)}`);
      await page.until((n) => document.querySelector('main')?.dataset.state === n, { args: [name] });
      await page.evaluate(still);
      const m = await page.evaluate(measurePage, { phone });
      const nothing = await page.evaluate(() => !document.querySelector('main *, [role=dialog] *'));
      const errors = page.errors.filter((e) => !/view crashed|Cannot read the runs/.test(e)); // the piece that shows a crash has to crash
      out.set(name, { png: pictures ? await settled(page) : null, problems: [...m.problems.map(tell), ...errors, ...(nothing ? ['empty'] : [])] });
    }
  } finally { await page.close(); }
  return out;
});
