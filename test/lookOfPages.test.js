import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { findBrowser, openBrowser } from '../src/core/browser.js';
import { busyData, comparePages, LOOKS, startOf } from '../tools/pages.mjs';
import { tempDir } from './tempDir.js';

/** Whole pages, compared: two ISL with the same data look the same, a change is found, and a page that broke is said. */
const ROOT = path.resolve(import.meta.dirname, '..');
const skip = !findBrowser() ? 'no browser on this machine' : !fs.existsSync(path.join(ROOT, 'dashboard/node_modules/vite')) ? 'the packages of the dashboard are not installed' : false;
const tabs = ['backlog', 'logs', 'system'];
const phone = LOOKS.find((l) => l.name === 'phone');
let browser; let dir; let now; let servers = [];
before(async () => {
  if (skip) return;
  dir = tempDir('look');
  const data = await busyData(ROOT, path.join(dir, 'data'));
  now = Date.now(); // before they start: what they write from here on is not the same for both
  const started = await Promise.allSettled(['was', 'is'].map((n) => startOf(ROOT, path.join(dir, n), data)));
  servers = started.map((s) => s.value);
  for (const s of started) if (s.reason) throw s.reason;
  browser = await openBrowser();
});
after(async () => { await browser?.close(); await Promise.all(servers.map((s) => s?.stop())); });

test('the same pages look the same, one that changed is found, and one that broke is said', { skip }, async () => {
  const first = await comparePages(browser, servers, phone, { now, tabs });
  assert.deepEqual([first.found.map((c) => c.name), first.broken], [[], []]);

  const files = path.join(dir, 'is/dist/assets');
  // The page and its Italian have the same name: the page is the bigger one.
  const codeOf = (page) => fs.readdirSync(files).filter((f) => f.startsWith(page) && f.endsWith('.js')).map((f) => path.join(files, f)).sort((a, b) => fs.statSync(b).size - fs.statSync(a).size)[0];
  fs.appendFileSync(codeOf('System-'), "\ndocument.documentElement.style.setProperty('--brand', '0 90 200');setTimeout(() => { document.querySelector('main').style.paddingLeft = '40px'; }, 0);\n");
  fs.writeFileSync(codeOf('Backlog-'), "throw new Error('This page broke');");
  const { found, broken } = await comparePages(browser, servers, phone, { now, tabs });
  assert.ok(found.some((c) => c.name === 'system (phone)' && c.share > 0.001 && c.diff), found.map((c) => c.name).join());
  assert.equal(broken.length, 1);
  assert.match(broken[0], /^backlog \(phone\): .*This page broke/);
});
