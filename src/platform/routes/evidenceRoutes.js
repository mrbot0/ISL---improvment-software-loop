import { getAttestation, listAttestations, verifyAttestation } from '../../core/attestation.js';
import { sayIn } from '../../connect/say.js';
import { controlsCsv, controlsHtml, controlsReport } from '../../core/controlsReport.js';
import { changeKey, publicKeys, setSignsCommits, signsCommits } from '../../core/signing.js';
import { requireRight } from '../authMiddleware.js';
import { listLanguages } from '../languages.js';
import { audit } from '../platformDb.js';
import { hasRight } from '../rights.js';
import { listLimit } from '../limits.js';

/** What proves the work of ISL to somebody else: its signature, where each change comes from, the report on the controls. */
export function mountEvidenceRoutes(app, { wrap }) {
  const signing = (req) => ({ commits: signsCommits(), keys: publicKeys(), mayChange: !req.key && hasRight(req.user, 'platform.settings') });
  app.get('/api/governance/signing', wrap((req, res) => res.json(signing(req))));
  app.post('/api/governance/signing/commits', requireRight('platform.settings'), wrap((req, res) => { setSignsCommits(!!req.body?.on, req.user.email); res.json(signing(req)); }));
  app.post('/api/governance/signing/key', requireRight('platform.settings'), wrap((req, res) => { changeKey(req.user.email); res.json(signing(req)); }));

  app.get('/api/governance/attestations', wrap((req, res) => res.json({ attestations: listAttestations(listLimit(req.query?.limit, 50)) })));
  app.get('/api/governance/attestations/:id', wrap((req, res) => {
    const one = getAttestation(req.params.id);
    if (!one) return res.status(404).json({ error: 'no such attestation' });
    return res.json(one.body);
  }));
  app.get('/api/governance/controls', wrap(async (req, res) => {
    const { from, to, format, language } = req.query ?? {};
    const report = controlsReport({ from, to });
    if (format !== 'html' && format !== 'csv') return res.json(report);
    audit('controls.reported', { actor: req.user?.email ?? 'key', detail: { period: report.period, digest: report.digest, format } });
    const locale = ['it', ...listLanguages().map((l) => l.code)].includes(language) ? language : 'en';
    const say = await sayIn(locale);
    res.setHeader('content-type', format === 'csv' ? 'text/csv; charset=utf-8' : 'text/html; charset=utf-8');
    res.setHeader('content-disposition', `attachment; filename="controls-${report.period.to.slice(0, 10)}.${format}"`);
    return res.send(format === 'csv' ? controlsCsv(report, say) : controlsHtml(report, say, locale));
  }));

  app.post('/api/governance/attestations/verify', wrap((req, res) => res.json(verifyAttestation(req.body?.attestation ?? req.body))));
}
