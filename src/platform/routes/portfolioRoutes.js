import { companyFigures, setCompanyFigures } from '../../core/companyFigures.js';
import { debtToBacklog, technicalDebt } from '../../iteration/debt.js';
import { requireAuth, requireRight } from '../authMiddleware.js';
import { portfolio } from '../economics.js';
import { periodAsked } from '../limits.js';
import { hasRight } from '../rights.js';
import { changesDuring } from '../timeline.js';

/** What ISL gave back in every project, what the code still owes, and the figures both are worked out from. */
export function mountPortfolioRoutes(app, { wrap }) {
  app.get('/api/projects/economics', requireAuth, wrap((req, res) => {
    res.json({ ...portfolio(req.user, periodAsked(req.query, { usual: 30 })), mayChange: hasRight(req.user, 'platform.settings') });
  }));
  app.put('/api/admin/company-figures', requireRight('platform.settings'), wrap((req, res) => res.json(setCompanyFigures(req.body ?? {}, req.user.email))));
  app.get('/api/admin/company-figures', requireRight('platform.settings'), wrap((_req, res) => res.json(companyFigures())));

  // Of the open project: the releases, and what changed in the way its agents work, for whoever looks at a line that jumps.
  app.get('/api/timeline', wrap((req, res) => { const during = periodAsked(req.query, { usual: 30 }); res.json({ ...during, changes: changesDuring(during) }); }));

  // Of the open project. The rule of the times is in the answer: whoever reads the hours can see where they come from.
  app.get('/api/debt', wrap((req, res) => res.json(technicalDebt(periodAsked(req.query) ?? {}))));
  app.post('/api/debt/backlog', wrap((req, res) => res.json(debtToBacklog({ area: String(req.body?.area ?? ''), max: req.body?.max }))));
}
