/**
 * The part of ISL that is awake when the page is closed: it shows a notification, and opens the page it is about.
 * It keeps nothing and answers for nothing else: a copy of the pages would show yesterday's runs as if they were today's.
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let n = {};
  try { n = e.data.json(); } catch { /* a browser takes the permission back when nothing is shown */ }
  e.waitUntil(self.registration.showNotification(n.title || 'ISL', {
    body: n.body || '', tag: n.tag || 'isl', icon: '/icons/app-192.png', badge: '/icons/badge-96.png', data: { link: n.link },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const wanted = String(e.notification.data?.link || '');
  const link = /^\/(\?project=[\w-]+)?#\//.test(wanted) ? wanted : '/#/notifications';
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window' });
    if (!open) return self.clients.openWindow(link);
    await open.focus();
    // A message and not a new address: loading the page again would lose what is being written in it.
    return open.postMessage({ type: 'isl:go', link });
  })());
});
