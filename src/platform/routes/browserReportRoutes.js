import { requireAuth, requireRight } from '../authMiddleware.js';
import { browserReports, chooseReports, forgetReports, takeReports } from '../browserReports.js';

/** What the pages see go wrong: everybody's tell it, and who looks after ISL reads it. */
export function mountBrowserReportRoutes(app, { wrap }) {
  app.post('/api/browser-reports', requireAuth, wrap((req, res) => res.json(takeReports(req.body?.reports, { person: req.user.id, agent: req.headers['user-agent'] }))));
  app.get('/api/admin/browser-reports', requireRight('audit.view'), wrap((_req, res) => res.json(browserReports())));
  app.put('/api/admin/browser-reports', requireRight('platform.settings'), wrap((req, res) => res.json(chooseReports(req.body?.on, { by: req.user.email }))));
  app.post('/api/admin/browser-reports/forget', requireRight('platform.settings'), wrap((req, res) => res.json(forgetReports(req.body?.ids, { by: req.user.email }))));
}
