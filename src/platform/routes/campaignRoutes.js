import { requireAuth } from '../authMiddleware.js';
import { askRelease, askUndo, decidePart, listCampaigns, readPart, separateCampaign, startCampaign, steerCampaign, tryAgain } from '../campaigns.js';

/** One piece of work in many projects. Who may do what is asked in every project of the campaign: see `campaigns.js`. */
export function mountCampaignRoutes(app, { wrap }) {
  app.get('/api/projects/campaigns', requireAuth, wrap((req, res) => res.json(listCampaigns(req.user))));
  app.post('/api/projects/campaigns', requireAuth, wrap((req, res) => res.status(201).json(startCampaign(req.user, req.body ?? {}))));

  const steer = (how) => (user, n) => steerCampaign(user, n, how);
  const WHAT = { pause: steer('pause'), resume: steer('resume'), stop: steer('stop'), again: tryAgain, separate: separateCampaign, release: askRelease, undo: askUndo };
  app.post('/api/projects/campaigns/:n/:what', requireAuth, wrap((req, res) => {
    if (!Object.hasOwn(WHAT, req.params.what)) return res.status(404).json({ error: 'Not found' });
    return res.json(WHAT[req.params.what](req.user, req.params.n));
  }));

  app.get('/api/projects/campaigns/:n/parts/:part', requireAuth, wrap((req, res) => res.json(readPart(req.user, req.params.n, req.params.part))));
  app.post('/api/projects/campaigns/:n/parts/:part/decide', requireAuth, wrap(async (req, res) => res.json(await decidePart(req.user, req.params.n, req.params.part, req.body ?? {}))));
}
