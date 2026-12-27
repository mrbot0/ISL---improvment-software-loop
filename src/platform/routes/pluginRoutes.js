import { forThePage, importPlugin, previewPlugin, removePlugin } from '../../agents/plugins.js';
import { emit } from '../../bus.js';
import { requireAdmin } from '../authMiddleware.js';
import { audit } from '../platformDb.js';
import { gone } from '../undo.js';

/**
 * The agents of a Claude Code plugin. Only an administrator: the folder is one of this machine, and what is written in
 * it becomes the orders of agents that change the code.
 */
export function mountPluginRoutes(app, { wrap }) {
  const by = (req) => req.user?.email || 'operator';

  app.post('/api/agents/plugins/look', requireAdmin, wrap((req, res) => res.json(forThePage(previewPlugin(req.body?.folder)))));
  app.post('/api/agents/plugins', requireAdmin, wrap((req, res) => {
    const done = importPlugin(req.body?.folder, { by: by(req) });
    audit('agents.plugin_imported', { actor: by(req), target: done.plugin, detail: { added: done.added.length, updated: done.updated.length, kept: done.kept.length } });
    emit('config.changed', { what: 'agents', note: `agents of ${done.plugin}` });
    res.json(done);
  }));
  app.delete('/api/agents/plugins/:name', requireAdmin, wrap((req, res) => {
    const removed = removePlugin(req.params.name);
    audit('agents.plugin_removed', { actor: by(req), target: req.params.name, detail: { agents: removed.deleted } });
    emit('config.changed', { what: 'agents', note: 'agents of a plugin removed' });
    res.json(gone(req, removed));
  }));
}
