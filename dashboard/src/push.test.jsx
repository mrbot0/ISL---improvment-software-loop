import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

/** A browser that can be told things with the page closed, as far as the page can see it. */
const api = vi.hoisted(() => ({ pushDevices: vi.fn(), addPushDevice: vi.fn(), changePushDevice: vi.fn(), removePushDevice: vi.fn(), tryPushDevice: vi.fn() }));
vi.mock('./api.js', () => ({ api }));
const { default: PushChoice } = await import('./components/runs/PushChoice.jsx');
const { nameOfThis, onPushLink, turnOffPush } = await import('./push.js');
const { invalidateResource } = await import('./hooks.js');
const { ToastProvider } = await import('./components/Toast.jsx');

let sub; let devices; let listeners;
const endpoint = 'https://push.test/1';
const make = () => ({ endpoint, unsubscribe: vi.fn(async () => { sub = null; }), toJSON: () => ({ endpoint, keys: { p256dh: 'p', auth: 'a' } }) });
beforeEach(async () => {
  vi.clearAllMocks();
  sub = null; devices = []; listeners = [];
  const pushManager = { getSubscription: async () => sub, subscribe: vi.fn(async () => { sub = make(); return sub; }) };
  const registration = { pushManager };
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { register: vi.fn(async () => registration), ready: Promise.resolve(registration), getRegistration: async () => registration, addEventListener: (_t, f) => listeners.push(f), removeEventListener: () => {} } });
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('PushManager', class {});
  vi.stubGlobal('Notification', { permission: 'default', requestPermission: vi.fn(async () => 'granted') });
  api.pushDevices.mockImplementation(async () => ({ key: 'KEY', devices: [...devices] }));
  api.addPushDevice.mockImplementation(async (d) => { const { webcrypto } = await import('node:crypto'); const mark = Buffer.from(await webcrypto.subtle.digest('SHA-256', new TextEncoder().encode(d.endpoint))).toString('base64url'); devices.push({ id: 5, mark, name: d.name, everything: false, lastAt: null }); return devices.at(-1); });
  api.removePushDevice.mockImplementation(async (id) => { devices = devices.filter((d) => d.id !== id); });
  api.tryPushDevice.mockResolvedValue({ answer: 'sent' });
  invalidateResource('push.devices');
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); delete navigator.serviceWorker; });
const open = () => render(<ToastProvider><PushChoice /></ToastProvider>);

it('turns on here, tries it, and turns off again', async () => {
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Turn on in this browser' }));
  await screen.findByText('this browser');
  expect(api.addPushDevice.mock.calls[0][0]).toMatchObject({ endpoint, keys: { p256dh: 'p', auth: 'a' }, everything: false, timeZone: expect.any(String) });
  expect(screen.queryByRole('button', { name: 'Turn on in this browser' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Try it' }));
  await screen.findByText('Sent: it should appear in a moment');
  await waitFor(() => expect(screen.getByRole('button', { name: /^Turn off: / }).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: /^Turn off: / }));
  await screen.findByRole('button', { name: 'Turn on in this browser' });
  expect([sub, devices]).toEqual([null, []]);
});

it('says why when it cannot', async () => {
  vi.stubGlobal('isSecureContext', false);
  open();
  await screen.findByText(/https address/);
  cleanup();
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('Notification', { permission: 'denied' });
  open();
  await screen.findByText(/has been told not to show notifications/);
  expect(screen.queryByRole('button', { name: 'Turn on in this browser' })).toBeNull();
});

it('a browser that rang for somebody else stops, and one of mine goes on', async () => {
  sub = make();
  devices = [{ id: 9, mark: 'of another browser', name: 'x' }];
  const theirs = sub;
  await turnOffPush({ keepMine: true });
  expect(theirs.unsubscribe).toHaveBeenCalled();
  expect(api.removePushDevice).not.toHaveBeenCalled();
  sub = make();
  const mine = sub;
  await api.addPushDevice(sub.toJSON());
  await turnOffPush({ keepMine: true });
  expect(mine.unsubscribe).not.toHaveBeenCalled();
  await turnOffPush();
  expect(mine.unsubscribe).toHaveBeenCalled();
  expect(devices.map((d) => d.id)).toEqual([9]);
  // The server does not answer: whoever signs out is not told anything more on this browser, all the same.
  sub = make();
  const last = sub;
  api.pushDevices.mockRejectedValue(new Error('no answer'));
  await expect(turnOffPush({ keepMine: true })).rejects.toThrow('no answer');
  expect(last.unsubscribe).not.toHaveBeenCalled();
  await expect(turnOffPush()).rejects.toThrow('no answer');
  expect(last.unsubscribe).toHaveBeenCalled();
});

it('names the browser, and goes where a notification says', () => {
  expect(nameOfThis('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0')).toBe('Edge, Windows');
  expect(nameOfThis('Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1')).toBe('Safari, iPhone');
  const go = vi.fn();
  const leave = vi.fn();
  onPushLink(go, leave);
  act(() => { for (const link of ['/#/iterations/12', '/?project=lamp#/iterations/3', 'https://example.com/#/x', undefined]) listeners[0]({ data: { type: 'isl:go', link } }); });
  expect([go.mock.calls, leave.mock.calls]).toEqual([[['iterations/12']], [['/?project=lamp#/iterations/3']]]);
});

it('the part that stays awake shows the message and opens only a page of ISL', async () => {
  const on = {}; const shown = []; const opened = [];
  let windows = [];
  const self = { addEventListener: (t, f) => { on[t] = f; }, registration: { showNotification: async (title, o) => shown.push({ title, ...o }) }, clients: { matchAll: async () => windows, openWindow: async (l) => opened.push(l) } };
  vm.runInNewContext(readFileSync(`${process.cwd()}/public/sw.js`, 'utf8'), { self, String });
  const run = async (type, e) => { let work; on[type]({ ...e, waitUntil: (p) => { work = p; } }); await work; };
  await run('push', { data: { json: () => ({ title: 'T', body: 'B', tag: 'x', link: '/#/inbox' }) } });
  await run('push', { data: { json: () => { throw new Error('not JSON'); } } });
  expect(shown.map((s) => [s.title, s.body, s.tag])).toEqual([['T', 'B', 'x'], ['ISL', '', 'isl']]);
  const press = (link) => run('notificationclick', { notification: { close() {}, data: { link } } });
  await press('/#/inbox');
  await press('https://example.com');
  await press('/?project=lamp#/inbox');
  expect(opened).toEqual(['/#/inbox', '/#/notifications', '/?project=lamp#/inbox']);
  const page = { focus: vi.fn(), postMessage: vi.fn() };
  windows = [page];
  await press('/#/inbox');
  expect(page.postMessage).toHaveBeenCalledWith({ type: 'isl:go', link: '/#/inbox' });
});
