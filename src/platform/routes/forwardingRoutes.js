import { addForwarding, changeForwarding, forwardSoon, listForwarding, removeForwarding, STREAMS, tryForwarding } from '../../connect/forwarding.js';
import { KINDS } from '../../connect/forwardFormats.js';
import { requireRight } from '../authMiddleware.js';

/** Where the record of ISL is sent. Whoever chooses that reads the record too, so it takes the right to do both. */
export function mountForwardingRoutes(app, { wrap }) {
  const both = [requireRight('platform.settings'), requireRight('audit.view')];
  const all = () => ({ destinations: listForwarding(), kinds: Object.entries(KINDS).map(([id, k]) => ({ id, schemes: k.schemes, sends: STREAMS.filter((s) => s === 'audit' || s === 'egress' || k[s]) })) });
  app.get('/api/admin/forwarding', both, wrap((_req, res) => res.json(all())));
  app.post('/api/admin/forwarding', both, wrap((req, res) => { addForwarding(req.body, req.user.email); forwardSoon(); res.json(all()); }));
  app.put('/api/admin/forwarding/:id', both, wrap((req, res) => { changeForwarding(req.params.id, req.body, req.user.email); forwardSoon(); res.json(all()); }));
  app.delete('/api/admin/forwarding/:id', both, wrap((req, res) => { removeForwarding(req.params.id, req.user.email); res.json(all()); }));
  app.post('/api/admin/forwarding/:id/try', both, wrap(async (req, res) => res.json(await tryForwarding(req.params.id))));
}
