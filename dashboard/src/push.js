import { api } from './api.js';

/** This browser as one that is told things with the page closed. The other half is `public/sw.js`; the server's is `src/connect/push.js`. */

const isAppleHandheld = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const installed = () => navigator.standalone === true || !!window.matchMedia?.('(display-mode: standalone)').matches;

/** What stands in the way in this browser, or null. */
export function whyNotPush() {
  if (!window.isSecureContext) return 'address';
  if (!navigator.serviceWorker || !window.PushManager || !window.Notification) return isAppleHandheld() && !installed() ? 'install' : 'browser';
  return window.Notification.permission === 'denied' ? 'denied' : null;
}

const letters = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const markOf = async (endpoint) => letters(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint)));
const existing = async () => (whyNotPush() ? null : (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription() ?? null);

/** How the server names this browser, when it has said yes. */
export async function markOfThis() {
  const sub = await existing();
  return sub ? markOf(sub.endpoint) : null;
}

export function nameOfThis(agent = navigator.userAgent) {
  const browser = [[/Edg\//, 'Edge'], [/OPR\//, 'Opera'], [/SamsungBrowser/, 'Samsung Internet'], [/Firefox\/|FxiOS/, 'Firefox'], [/Chrome\/|CriOS/, 'Chrome'], [/Safari\//, 'Safari']].find(([re]) => re.test(agent))?.[1] || 'Browser';
  const system = [[/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Android/, 'Android'], [/Windows/, 'Windows'], [/Mac OS X/, 'Mac'], [/CrOS/, 'ChromeOS'], [/Linux/, 'Linux']].find(([re]) => re.test(agent))?.[1];
  return system ? `${browser}, ${system}` : browser;
}

/** Asks the person, then the browser, then tells the server. @param {string} key the public key of this ISL */
export async function turnOnPush(key, { everything = false } = {}) {
  if (await window.Notification.requestPermission() !== 'granted') return null;
  await navigator.serviceWorker.register('/sw.js');
  const { pushManager } = await navigator.serviceWorker.ready;
  await (await pushManager.getSubscription())?.unsubscribe(); // it may have been made for the keys of another ISL
  const sub = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  try {
    return await api.addPushDevice({ ...sub.toJSON(), name: nameOfThis(), everything, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  } catch (e) { await sub.unsubscribe(); throw e; }
}

/** Whoever signs out here, or finds this browser saying yes for somebody else, leaves nothing that goes on ringing. */
export async function turnOffPush({ keepMine = false } = {}) {
  const sub = await existing().catch(() => null);
  if (!sub) return;
  let stay = keepMine; // when it is not known whose it is, only signing out silences it: the question is asked again at the next visit
  try {
    const [mark, { devices }] = await Promise.all([markOf(sub.endpoint), api.pushDevices()]);
    const mine = devices.find((d) => d.mark === mark);
    stay = keepMine && !!mine;
    if (mine && !stay) await api.removePushDevice(mine.id);
  } finally {
    if (!stay) await sub.unsubscribe(); // whatever the server says: from here on its messages come back as undeliverable
  }
}

/** A notification that was pressed while the page is open says where to go: another page, or another project. */
export function onPushLink(go, leave = (link) => location.assign(link)) {
  const heard = (e) => {
    if (e.data?.type !== 'isl:go' || !/^\/(\?project=[\w-]+)?#\//.test(e.data.link)) return;
    const [place, view] = e.data.link.split('#/');
    if (place === `/${location.search}`) go(view); else leave(e.data.link);
  };
  navigator.serviceWorker?.addEventListener('message', heard);
  return () => navigator.serviceWorker?.removeEventListener('message', heard);
}
