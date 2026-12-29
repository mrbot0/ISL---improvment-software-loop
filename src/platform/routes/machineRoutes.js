import { requireAdmin } from '../authMiddleware.js';
import { handOver, machinesNow } from '../machines.js';

/** The machines of the company that take turns, and passing the turn to another one: before updating this one, for example. */
export function mountMachineRoutes(app, { wrap }) {
  app.get('/api/admin/machines', requireAdmin, wrap((_req, res) => res.json(machinesNow())));
  app.post('/api/admin/machines/hand-over', requireAdmin, wrap((req, res) => res.json(handOver(req.user.email))));
}
