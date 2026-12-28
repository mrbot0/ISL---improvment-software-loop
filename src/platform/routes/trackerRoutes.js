import { addTracker, changeTracker, listTrackers, lookAt, outsideItems, removeTracker, takeHeld } from '../../connect/trackers.js';
import { ACTIVE_PROJECT_ID } from '../../config.js';
import { audit } from '../platformDb.js';
import { can } from '../rbac.js';
import { gone } from '../undo.js';

/** Where reports, remarks and the errors of production come from. The token goes in and never comes out. */
export function mountTrackerRoutes(app, { wrap }) {
  const by = (req) => req.user?.email || 'operator';
  const told = (t) => ({ kind: t.kind, place: t.place, label: t.label, close: t.close, requests: t.requests, push: t.push, ask: t.ask, ...(t.watch == null ? {} : { least: t.least, watch: t.watch }), enabled: t.enabled });

  app.get('/api/governance/trackers', wrap((req, res) => res.json({ trackers: listTrackers(), items: outsideItems({ text: can(ACTIVE_PROJECT_ID, req.user, 'code.read') }) })));
  app.post('/api/governance/trackers', wrap(async (req, res) => {
    const t = await addTracker(req.body || {});
    audit('tracker.added', { actor: by(req), target: String(t.id), detail: told(t) });
    lookAt(t.id).catch(() => {}); // the first look, while the page is already answered: its outcome is on the connection
    res.json(t);
  }));
  app.put('/api/governance/trackers/:id', wrap(async (req, res) => {
    const t = await changeTracker(req.params.id, req.body || {});
    audit('tracker.changed', { actor: by(req), target: String(t.id), detail: told(t) });
    res.json(t);
  }));
  app.delete('/api/governance/trackers/:id', wrap((req, res) => {
    const answer = removeTracker(req.params.id);
    if (answer.deleted) audit('tracker.removed', { actor: by(req), target: String(req.params.id) });
    res.json(gone(req, answer));
  }));
  // Look there now, without waiting for the next time.
  app.post('/api/governance/trackers/:id/look', wrap(async (req, res) => res.json(await lookAt(req.params.id))));
  // Somebody read one that was put aside, and it can go to the agents.
  app.post('/api/governance/trackers/items/:id/take', wrap((req, res) => {
    takeHeld(req.params.id);
    audit('tracker.item_taken', { actor: by(req), target: String(req.params.id) });
    res.json({ taken: true });
  }));
}
