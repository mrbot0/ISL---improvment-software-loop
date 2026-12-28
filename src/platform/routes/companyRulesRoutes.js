import { emit } from '../../bus.js';
import { companyRules } from '../../core/companyRules.js';
import { costOf, getRates } from '../../core/costMeter.js';
import { approvedModels, setApprovedModels } from '../../core/modelCatalogue.js';
import { getDetected, modelsInUse } from '../../core/models.js';
import { placeOf } from '../../core/modelPlace.js';
import { CONDITIONS, OUTCOMES } from '../../core/policy.js';
import { allLimits, setLimits, usedByPerson, withUse } from '../../core/spendingLimits.js';
import { requireRight } from '../authMiddleware.js';
import { setCompanyRules } from '../companyRulesAdmin.js';
import { listGroups } from '../groups.js';
import { listProjects } from '../projects.js';
import { listUsers } from '../users.js';

/** What the company decides for every project: the least each has to ask, the models, and how much may be used. */
export function mountCompanyRulesRoutes(app, { wrap }) {
  const its = requireRight('company.rules');
  /** A page that is open on a rule shows the new one, and the loop asks again before it goes on. */
  const said = (res, answer) => { emit('config.changed', { what: 'rules' }); res.json(answer); };

  const rules = () => ({ rules: companyRules(), outcomes: OUTCOMES, conditions: CONDITIONS });
  app.get('/api/admin/company-rules', its, wrap((_req, res) => res.json(rules())));
  app.put('/api/admin/company-rules', its, wrap((req, res) => { setCompanyRules(req.body ?? {}, req.user.email); said(res, rules()); }));

  const models = () => ({
    ...approvedModels(), inUse: modelsInUse(),
    known: [...new Set((getDetected()?.models ?? []).map((m) => placeOf(m.id).name))].sort(),
  });
  app.get('/api/admin/approved-models', its, wrap((_req, res) => res.json(models())));
  app.put('/api/admin/approved-models', its, wrap((req, res) => { setApprovedModels(req.body ?? {}, req.user.email); said(res, models()); }));

  const limits = () => {
    const rates = getRates();
    const price = (row) => costOf(row, rates);
    return {
      limits: allLimits().map((l) => withUse(l, price)), currency: rates.currency, anyPrice: Object.keys(rates.models ?? {}).length > 0,
      usedBy: { day: usedByPerson('day', price), month: usedByPerson('month', price) },
      who: {
        person: listUsers().map((u) => ({ id: u.id, name: u.name?.trim() || u.email })),
        group: listGroups().map((g) => ({ id: g.id, name: g.name })),
        project: listProjects().map((p) => ({ id: p.id, name: p.name })),
      },
    };
  };
  app.get('/api/admin/limits', its, wrap((_req, res) => res.json(limits())));
  app.put('/api/admin/limits', its, wrap((req, res) => { setLimits(req.body?.limits, req.user.email); said(res, limits()); }));
}
