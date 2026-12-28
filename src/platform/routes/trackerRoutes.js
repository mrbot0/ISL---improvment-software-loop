import { letPage } from '../../connect/companyPages.js';
import { pagesSummary } from '../../connect/outsidePages.js';
import { KINDS } from '../../connect/trackerKinds.js';
import { addTracker, changeTracker, listTrackers, lookAt, outsideItems, removeTracker, takeHeld } from '../../connect/trackers.js';
import { ACTIVE_PROJECT_ID } from '../../config.js';
import { audit } from '../platformDb.js';
import { can } from '../rbac.js';
import { gone } from '../undo.js';

const PATIENCE = 20_000;

/** Where reports, remarks and the errors of production come from. The token goes in and never comes out. */
export function mountTrackerRoutes(app, { wrap }) {
  const by = (req) => req.user?.email || 'operator';
  const told = (t) => ({ kind: t.kind, place: t.place, label: t.label, close: t.close, requests: t.requests, push: t.push, ask: t.ask, ...(t.watch == null ? {} : { least: t.least, watch: t.watch }), enabled: t.enabled });

  /** The register of the changes decides what goes out: who may only connect tools could switch it off and let a release go by. */
  const allowed = (req, ...kinds) => {
    if (kinds.some((k) => KINDS[k]?.changes) && !can(ACTIVE_PROJECT_ID, req.user, 'governance.write')) throw Object.assign(new Error('This connection holds the releases: it takes the right to change the rules.'), { status: 403 });
  };
  const kindOf = (id) => listTrackers().find((t) => t.id === Number(id))?.kind;

  app.get('/api/governance/trackers', wrap((req, res) => {
    const text = can(ACTIVE_PROJECT_ID, req.user, 'code.read');
    const { count, held } = pagesSummary({ text });
    res.json({ trackers: listTrackers().map((t) => (KINDS[t.kind]?.pages ? { ...t, pages: count.get(t.id) ?? 0 } : t)), items: outsideItems({ text }), pages: held });
  }));
  app.post('/api/governance/trackers', wrap(async (req, res) => {
    allowed(req, req.body?.kind);
    const t = await addTracker(req.body || {});
    audit('tracker.added', { actor: by(req), target: String(t.id), detail: told(t) });
    lookAt(t.id).catch(() => {}); // the first look, while the page is already answered: its outcome is on the connection
    res.json(t);
  }));
  app.put('/api/governance/trackers/:id', wrap(async (req, res) => {
    allowed(req, kindOf(req.params.id));
    const t = await changeTracker(req.params.id, req.body || {});
    audit('tracker.changed', { actor: by(req), target: String(t.id), detail: told(t) });
    if (KINDS[t.kind]?.pages && t.enabled) lookAt(t.id).catch(() => {}); // they may be other pages
    res.json(t);
  }));
  app.delete('/api/governance/trackers/:id', wrap((req, res) => {
    allowed(req, kindOf(req.params.id));
    const answer = removeTracker(req.params.id);
    if (answer.deleted) audit('tracker.removed', { actor: by(req), target: String(req.params.id) });
    res.json(gone(req, answer));
  }));
  // Look there now, without waiting for the next time.
  // Hundreds of pages take minutes: whoever asked is told that it goes on.
  app.post('/api/governance/trackers/:id/look', wrap(async (req, res) => {
    const look = lookAt(req.params.id);
    look.catch(() => {}); // its outcome is on the connection too
    let timer;
    const long = new Promise((r) => { timer = setTimeout(() => r({ going: true }), PATIENCE); });
    try { res.json(await Promise.race([look, long])); } finally { clearTimeout(timer); }
  }));
  // Somebody read one that was put aside, and it can go to the agents.
  app.post('/api/governance/trackers/items/:id/take', wrap((req, res) => {
    takeHeld(req.params.id);
    audit('tracker.item_taken', { actor: by(req), target: String(req.params.id) });
    res.json({ taken: true });
  }));
  // The same for a page of the company: the agents can read it, until it changes.
  app.post('/api/governance/trackers/pages/:id/let', wrap((req, res) => {
    letPage(req.params.id, req.body?.version);
    audit('tracker.page_let', { actor: by(req), target: String(req.params.id) });
    res.json({ let: true });
  }));
}
