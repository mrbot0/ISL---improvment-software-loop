import { audit } from '../platformDb.js';
import { can } from '../rbac.js';
import { ACTIVE_PROJECT_ID } from '../../config.js';
import { joinedDiff } from '../../deploy/requestDb.js';
import { bringIn, lookAtRequest, mergeRequest, openRequest, requestNow, setKeep, waitsToArrive } from '../../deploy/requestKeeper.js';

const PATIENCE = 20_000;

/** The pull request that holds the work of the agents. Merging it, and taking here what was merged there, is a release. */
export function mountRequestRoutes(app, { wrap }) {
  const by = (req) => req.user?.email || 'operator';
  /** The tests of a project can take minutes: whoever asked is told that it goes on, and the page hears how it ended. */
  const answer = async (res, job) => {
    job.catch(() => {}); // what went wrong is on the page too
    let timer;
    const long = new Promise((r) => { timer = setTimeout(() => r({ going: true }), PATIENCE); });
    try { res.json(await Promise.race([job, long])); } finally { clearTimeout(timer); }
  };

  app.get('/api/deploy/request', wrap((_req, res) => res.json(requestNow())));
  app.post('/api/deploy/request/look', wrap((_req, res) => answer(res, lookAtRequest())));
  app.post('/api/deploy/request/open', wrap((req, res) => answer(res, openRequest({ by: by(req) }))));
  app.post('/api/deploy/request/bring', wrap(async (req, res) => {
    // Somebody merged it on the site: taking that here moves the main branch.
    const mayRelease = can(ACTIVE_PROJECT_ID, req.user, 'deploy.promote');
    if (waitsToArrive() && !mayRelease) {
      audit('access.denied', { actor: by(req), target: 'POST /api/deploy/request/bring', detail: { needs: 'deploy.promote' } });
      return res.status(403).json({ error: 'it was merged there, and bringing it here is a release: your role in this project does not allow it' });
    }
    return answer(res, bringIn({ by: by(req), mayRelease }));
  }));
  app.post('/api/deploy/request/merge', wrap((req, res) => answer(res, mergeRequest({ by: by(req) }))));
  app.post('/api/deploy/request/mode', wrap((req, res) => res.json(setKeep(req.body?.keep, by(req)))));

  // What an agent chose between lines changed on both sides, for who has to look at it: no run made it.
  app.get('/api/deploy/request/joined/:sha', wrap((req, res) => res.json(joinedDiff(req.params.sha))));
}
