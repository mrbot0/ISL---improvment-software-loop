import fs from 'node:fs';
import { ACTIVE_PROJECT_ID, REPO_ROOT } from '../../config.js';
import { billOfMaterials } from '../../core/licences.js';
import { exportSettings, importSettings, previewSettings } from '../../core/settingsFile.js';
import { headCommit } from '../../sandbox/worktree.js';
import { apiDescription } from '../apiDescription.js';
import { audit } from '../platformDb.js';
import { getProject } from '../projects.js';
import { prometheusText } from '../prometheus.js';
import { can } from '../rbac.js';
import { gone } from '../undo.js';

const VERSION = JSON.parse(fs.readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')).version;

/** What ISL gives to other programs: its measures, the description of its API, its settings and the list of what a project is made of. */
export function mountOpenRoutes(app, { wrap }) {
  // The measures as Prometheus reads them. A key that may only read is enough.
  app.get('/api/metrics/prometheus', wrap((_req, res) => res.type('text/plain; version=0.0.4').send(prometheusText())));

  // This description, in the OpenAPI format.
  app.get('/api/openapi.json', wrap((_req, res) => res.json(apiDescription({ version: VERSION }))));

  // The settings of the open project in one file. No passwords, no addresses, nobody's role.
  app.get('/api/governance/settings-file', wrap((_req, res) => res.json(exportSettings({ project: getProject(ACTIVE_PROJECT_ID)?.name ?? null, version: VERSION }))));
  // What a file would change. Nothing is written.
  app.post('/api/governance/settings-file/preview', wrap((req, res) => res.json(previewSettings(req.body?.file))));
  app.post('/api/governance/settings-file', wrap((req, res) => {
    const by = req.user?.email || 'operator';
    const done = importSettings(req.body?.file, { parts: Array.isArray(req.body?.parts) ? req.body.parts : null, by, may: (capability) => can(ACTIVE_PROJECT_ID, req.user, capability) });
    if (done.changed.length) audit('settings.imported', { actor: by, target: String(ACTIVE_PROJECT_ID), detail: { parts: done.changed } });
    res.json({ changed: done.changed, undo: gone(req, done).undo });
  }));

  // Every library of the project with its version and its licence, in the CycloneDX format.
  app.get('/api/governance/bill-of-materials', wrap((_req, res) => res.json(billOfMaterials({ name: getProject(ACTIVE_PROJECT_ID)?.name ?? 'project', version: headCommit(REPO_ROOT) || 'unknown', tool: VERSION }))));
}
