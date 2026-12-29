import { audit } from '../platformDb.js';
import { attackNow, attacksNow, attacksToWork, setAttacksMode } from '../../workbench/attacks.js';
import { closePreview, openPreview, previewsNow } from '../../workbench/previews.js';

/** The application tried out: a change to open and use, and the attacks on a copy that is running. */
export function mountTrialRoutes(app, { wrap }) {
  const by = (req) => req.user?.email || 'operator';

  app.get('/api/previews', wrap((_req, res) => res.json(previewsNow())));
  app.post('/api/previews', wrap(async (req, res) => res.json(await openPreview({ commit: req.body?.commit, by: by(req) }))));
  app.delete('/api/previews/:id', wrap(async (req, res) => res.json(await closePreview(req.params.id, { by: by(req) }))));

  app.get('/api/attacks', wrap((_req, res) => res.json(attacksNow())));
  // It takes up to a minute or two: the page hears when it is over.
  app.post('/api/attacks/run', wrap((req, res) => { attackNow({ by: by(req) }).catch(() => {}); res.json(attacksNow()); }));
  app.post('/api/attacks/mode', wrap((req, res) => {
    const mode = setAttacksMode(req.body);
    audit('attacks.mode', { actor: by(req), detail: mode });
    res.json(attacksNow());
  }));
  app.post('/api/attacks/work', wrap((req, res) => res.json(attacksToWork(Array.isArray(req.body?.kinds) ? req.body.kinds : null, { by: by(req) }))));
}
