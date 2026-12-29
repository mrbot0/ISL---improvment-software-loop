import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

/**
 * THE BROWSER THAT IS ALREADY ON THIS MACHINE, WITHOUT A WINDOW.
 *
 * Nothing is downloaded: Edge is on every Windows, Chrome or Chromium almost everywhere else, and all of them speak the
 * same protocol. It is spoken through a pipe and not through a port, so no other program can join in.
 *
 * What it opens is often code that was written a minute ago. The browser keeps its own sandbox, starts from an empty
 * profile, and each page reaches only the addresses it is told: not the network, and not the other programs of this machine.
 */
const WINDOWS = ['Microsoft/Edge/Application/msedge.exe', 'Google/Chrome/Application/chrome.exe', 'Chromium/Application/chrome.exe', 'BraveSoftware/Brave-Browser/Application/brave.exe'];
const MAC = ['Google Chrome', 'Microsoft Edge', 'Chromium', 'Brave Browser'].map((n) => `/Applications/${n}.app/Contents/MacOS/${n}`);
const LINUX = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser'];

/** Where it is, or null. `ISL_BROWSER` names another one. */
export function findBrowser() {
  const { ISL_BROWSER: named, PATH = '' } = process.env;
  if (named !== undefined) return named && fs.existsSync(named) ? named : null; // empty: none, on purpose
  const all = process.platform === 'win32'
    ? [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean).flatMap((d) => WINDOWS.map((w) => path.join(d, w)))
    : process.platform === 'darwin' ? MAC : LINUX.flatMap((n) => PATH.split(':').filter(Boolean).map((d) => path.join(d, n)));
  return all.find((f) => fs.existsSync(f)) ?? null;
}

const FLAGS = [
  '--headless=new', '--remote-debugging-pipe', '--block-new-web-contents', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--disable-background-networking',
  '--disable-component-update', '--disable-default-apps', '--disable-breakpad', '--disable-domain-reliability', '--metrics-recording-only', '--mute-audio', '--hide-scrollbars',
  '--disable-features=Translate,OptimizationHints,MediaRouter,msSmartScreenProtection', '--force-color-profile=srgb', '--force-device-scale-factor=1', '--font-render-hinting=none',
  '--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1',
];
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
// The first answers wait for a program to start: one for the browser, one for each page. On a busy machine that takes long.
const START_MS = 60_000;

/** @returns {Promise<{page: (o?: object) => Promise<object>, close: () => Promise<void>}>} */
export async function openBrowser({ bin = findBrowser(), timeoutMs = 20_000 } = {}) {
  if (!bin) throw new Error('no browser on this machine');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-browser-'));
  const child = spawn(bin, [...FLAGS, `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true });
  const waiting = new Map();
  const listeners = new Map(); // session → what to do with its events
  let last = 0;
  let gone = null;
  const over = (why) => { gone ??= new Error(why); for (const w of waiting.values()) w.no(gone); waiting.clear(); };
  child.on('error', (e) => over(`the browser did not start: ${e.message}`));
  child.on('exit', () => over('the browser closed'));
  child.stdio[3].on('error', () => {});
  child.stdio[4].on('error', () => {});
  let rest = Buffer.alloc(0);
  child.stdio[4].on('data', (chunk) => {
    rest = rest.length ? Buffer.concat([rest, chunk]) : chunk;
    for (let at; (at = rest.indexOf(0)) >= 0; rest = rest.subarray(at + 1)) {
      const m = JSON.parse(rest.subarray(0, at).toString('utf8'));
      if (m.id) {
        const w = waiting.get(m.id);
        waiting.delete(m.id);
        if (m.error) w?.no(new Error(m.error.message)); else w?.ok(m.result);
      } else listeners.get(m.sessionId)?.(m.method, m.params);
    }
  });
  const send = (method, params = {}, sessionId = undefined, ms = timeoutMs) => new Promise((ok, no) => {
    if (gone) { no(gone); return; }
    const id = ++last;
    const late = setTimeout(() => { waiting.delete(id); no(new Error(`the browser did not answer to ${method}`)); }, ms);
    const done = (f) => (v) => { clearTimeout(late); f(v); };
    waiting.set(id, { ok: done(ok), no: done(no) });
    child.stdio[3].write(`${JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })}\0`);
  });

  const close = async () => {
    const ended = gone ? null : new Promise((r) => { child.once('exit', r); });
    await send('Browser.close').catch(() => {});
    if (ended) await Promise.race([ended, wait(3000)]);
    if (child.exitCode === null) child.kill('SIGKILL');
    await fs.promises.rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {});
  };
  try { await send('Browser.getVersion', {}, undefined, Math.max(START_MS, timeoutMs)); } catch (e) { await close(); throw e; }
  return { close, page: (o) => openPage(send, listeners, o) };
}

/**
 * @param {object} o
 * @param {(url: URL) => boolean} o.allow  which addresses the page may reach; the others fail as if they were not there
 */
async function openPage(send, listeners, { width = 1280, height = 800, touch = false, dark = false, allow = () => false } = {}) {
  const { browserContextId } = await send('Target.createBrowserContext');
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const say = (method, params) => send(method, params, sessionId);
  const page = { errors: [], blocked: [] };
  const flying = new Map(); // what the page is still waiting for: request → address
  let quietSince = Date.now();
  let loaded = null;
  const gate = (say) => ({ requestId, request }) => {
      let ok = false;
      try { const u = new URL(request.url); ok = ['data:', 'blob:', 'about:'].includes(u.protocol) || allow(u); } catch { /* not an address */ }
      if (!ok) page.blocked.push(request.url.slice(0, 300));
      say(ok ? 'Fetch.continueRequest' : 'Fetch.failRequest', ok ? { requestId } : { requestId, errorReason: 'BlockedByClient' }).catch(() => {});
  };
  const guarded = (tell) => Promise.all([
    tell('Fetch.enable', { patterns: [{ urlPattern: '*' }] }), tell('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }),
  ]);
  // What a page starts, a worker or a frame, goes through the same gate before its first step. Another window is closed.
  const started = async ({ sessionId: theirs, targetInfo }) => {
    if (targetInfo.type === 'page') { send('Target.closeTarget', { targetId: targetInfo.targetId }).catch(() => {}); return; }
    for (const [id, url] of flying) if (url === targetInfo.url) { flying.delete(id); quietSince = Date.now(); } // that the script of a worker has arrived is told to the worker
    const tell = (method, params) => send(method, params, theirs);
    const does = { 'Fetch.requestPaused': gate(tell), 'Target.attachedToTarget': started, 'Target.detachedFromTarget': ended };
    listeners.set(theirs, (method, params) => does[method]?.(params));
    const held = await guarded(tell).then(() => true, () => false);
    // Some kinds of worker cannot be asked this, and the rules sent with the page hold for those. A frame without its gate stays still.
    if (!held && !/worker/.test(targetInfo.type)) return;
    tell('Runtime.runIfWaitingForDebugger').catch(() => {});
  };
  const ended = ({ sessionId: theirs }) => listeners.delete(theirs);
  const on = {
    'Fetch.requestPaused': gate(say), 'Target.attachedToTarget': started, 'Target.detachedFromTarget': ended,
    'Network.requestWillBeSent': ({ requestId, type, request }) => { if (type !== 'EventSource' && type !== 'WebSocket') flying.set(requestId, request.url); },
    'Network.loadingFinished': ({ requestId }) => { flying.delete(requestId); quietSince = Date.now(); },
    'Network.loadingFailed': ({ requestId }) => { flying.delete(requestId); quietSince = Date.now(); },
    'Page.loadEventFired': () => loaded?.(),
    'Page.javascriptDialogOpening': () => { say('Page.handleJavaScriptDialog', { accept: false }).catch(() => {}); },
    'Runtime.exceptionThrown': ({ exceptionDetails: e }) => page.errors.push(String(e.exception?.description || e.text).split('\n')[0].slice(0, 300)),
    'Runtime.consoleAPICalled': ({ type, args }) => { if (type === 'error') page.errors.push(args.map((a) => a.value ?? a.description ?? '').join(' ').split('\n')[0].slice(0, 300)); },
  };
  listeners.set(sessionId, (method, params) => on[method]?.(params));
  // Still: two pictures of the same page have to be the same picture.
  const features = [{ name: 'prefers-reduced-motion', value: 'reduce' }, { name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }];
  await send('Page.enable', {}, sessionId, START_MS);
  await Promise.all([
    say('Runtime.enable'), say('Network.enable'), guarded(say),
    say('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: touch }), say('Emulation.setTouchEmulationEnabled', { enabled: touch }),
    say('Emulation.setEmulatedMedia', { features }),
    say('Browser.setDownloadBehavior', { behavior: 'deny' }).catch(() => {}),
  ]);

  /** Until nothing has been asked of the network for a moment. */
  page.settle = async (ms = 5000) => {
    for (const end = Date.now() + ms; Date.now() < end && (flying.size || Date.now() - quietSince < 250);) await wait(50);
    await page.evaluate('document.fonts?.ready.then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))))').catch(() => {});
  };
  page.goto = async (url, { timeoutMs = 15_000 } = {}) => {
    flying.clear(); // an answer the last page never read is not waited for
    const load = new Promise((r) => { loaded = r; });
    const { errorText, loaderId } = await say('Page.navigate', { url });
    if (errorText) throw new Error(`${url}: ${errorText}`);
    if (loaderId) await Promise.race([load, wait(timeoutMs)]); // only what follows the # changed: nothing is loaded again
    await page.settle();
  };
  /** Something to run in every page before what the page itself runs. */
  page.before = (what) => say('Page.addScriptToEvaluateOnNewDocument', { source: `(${what})()` });
  /** Run something in the page: a text, or a function with values that can be written as JSON. */
  page.evaluate = async (what, ...args) => {
    const expression = typeof what === 'function' ? `(${what})(...${JSON.stringify(args)})` : what;
    const { result, exceptionDetails: e } = await say('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (e) throw new Error(String(e.exception?.description || e.text).split('\n')[0]);
    return result.value;
  };
  page.until = async (what, { ms = 20_000, args = [] } = {}) => {
    for (const end = Date.now() + ms; ; await wait(50)) {
      const got = await page.evaluate(what, ...args).catch(() => null);
      if (got) return got;
      if (Date.now() > end) throw new Error(`it did not happen in ${ms} ms: ${String(what).slice(0, 200)}`);
    }
  };
  /** A picture, as PNG. `full`: the whole page and not only what fits, up to a height that can still be looked at. */
  page.shot = async ({ full = false, clip = null, tallest = 4000 } = {}) => {
    const tall = full ? Math.min(tallest, await page.evaluate('Math.max(innerHeight, document.documentElement.scrollHeight)')) : 0;
    const area = clip ?? (full && tall > height ? { x: 0, y: 0, width, height: tall } : null);
    const { data } = await say('Page.captureScreenshot', { format: 'png', captureBeyondViewport: !!area, ...(area ? { clip: { ...area, scale: 1 } } : {}) });
    return Buffer.from(data, 'base64');
  };
  /** The page as it goes on paper, as PDF. */
  page.paper = async () => Buffer.from((await say('Page.printToPDF', { preferCSSPageSize: true, printBackground: true })).data, 'base64');
  /** The same as `evaluate`, while the page is laid out for paper. */
  page.onPaper = async (what, ...args) => {
    await say('Emulation.setEmulatedMedia', { media: 'print', features });
    try { return await page.evaluate(what, ...args); } finally { await say('Emulation.setEmulatedMedia', { media: '', features }); }
  };
  page.mouse = async (x, y) => { for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await say('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 }); };
  page.wheel = (x, y, deltaY) => say('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY });
  page.type = (text) => say('Input.insertText', { text });
  page.key = async (key, { code = key, vk = { Enter: 13, Tab: 9, Escape: 27, ArrowDown: 40, ArrowUp: 38 }[key] ?? key.toUpperCase().charCodeAt(0), modifiers = 0 } = {}) => {
    const text = key === 'Enter' ? '\r' : key.length === 1 && !modifiers ? key : undefined;
    for (const type of [text ? 'keyDown' : 'rawKeyDown', 'keyUp']) await say('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: vk, modifiers, ...(type === 'keyDown' ? { text } : {}) });
  };
  page.resize = (w, h, mobile = false) => say('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
  page.close = async () => { listeners.delete(sessionId); await send('Target.disposeBrowserContext', { browserContextId }).catch(() => {}); };
  return page;
}

/** How different two pictures are: the share of points that changed, and a picture that shows where. Runs in the page. */
export async function compareIn(page, a, b, { tolerance = 24 } = {}) {
  return page.evaluate(async (one, two, tol) => {
    const load = async (d) => { const i = new Image(); i.src = `data:image/png;base64,${d}`; await i.decode(); return i; };
    const [p, q] = await Promise.all([load(one), load(two)]);
    const [w, h] = [Math.max(p.width, q.width), Math.max(p.height, q.height)];
    const points = (i) => { const c = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true }); c.drawImage(i, 0, 0); return c.getImageData(0, 0, w, h); };
    const [x, y] = [points(p), points(q)];
    let n = 0;
    for (let i = 0; i < x.data.length; i += 4) {
      const far = Math.max(Math.abs(x.data[i] - y.data[i]), Math.abs(x.data[i + 1] - y.data[i + 1]), Math.abs(x.data[i + 2] - y.data[i + 2]), Math.abs(x.data[i + 3] - y.data[i + 3]));
      if (far > tol) { n++; y.data.set([255, 0, 90, 255], i); } else for (let k = 0; k < 3; k++) y.data[i + k] = 200 + y.data[i + k] * 0.2;
    }
    if (!n) return { share: 0, diff: null };
    const out = new OffscreenCanvas(w, h);
    out.getContext('2d').putImageData(y, 0, 0);
    const bytes = new Uint8Array(await (await out.convertToBlob({ type: 'image/png' })).arrayBuffer());
    let text = '';
    for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return { share: n / (w * h), diff: btoa(text) };
  }, a.toString('base64'), b.toString('base64'), tolerance);
}
