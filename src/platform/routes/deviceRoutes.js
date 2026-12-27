import { addDevice, changeDevice, pushFor, removeDevice, tryDevice } from '../../connect/push.js';

/** The browsers and the phones where a person wants to be told things with the page closed. Each sees and changes their own. */
export function mountDeviceRoutes(app, { wrap }) {
  app.get('/api/notifications/devices', wrap((req, res) => res.json(pushFor(req.user))));
  app.post('/api/notifications/devices', wrap((req, res) => res.json(addDevice(req.user, req.body || {}))));
  app.put('/api/notifications/devices/:id', wrap((req, res) => res.json(changeDevice(req.user, req.params.id, req.body || {}))));
  app.delete('/api/notifications/devices/:id', wrap((req, res) => { removeDevice(req.user, req.params.id); res.json({ ok: true }); }));
  // One message to that device only, to see it arrive.
  app.post('/api/notifications/devices/:id/try', wrap(async (req, res) => res.json({ answer: await tryDevice(req.user, req.params.id) })));
}
