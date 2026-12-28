import { createSkill, deleteSkill, importSkills, listSkills, previewSkills, readSkill, skillsForThePage, updateSkill } from '../../agents/skills.js';
import { emit } from '../../bus.js';
import { requireAdmin } from '../authMiddleware.js';
import { audit } from '../platformDb.js';
import { gone } from '../undo.js';

/** The skills of the agents of this project. Bringing some in from a folder is for an administrator: the folder is one of this machine. */
export function mountSkillRoutes(app, { wrap }) {
  const by = (req) => req.user?.email || 'operator';
  const changed = (req, action, target, detail) => {
    audit(action, { actor: by(req), target, detail });
    emit('config.changed', { what: 'skills', note: `skill ${target}` });
  };

  app.get('/api/skills', wrap((_req, res) => res.json(listSkills())));
  app.get('/api/skills/text', wrap((req, res) => res.json(readSkill(req.query.name))));

  app.post('/api/skills/look', requireAdmin, wrap((req, res) => res.json(skillsForThePage(previewSkills(req.body?.folder)))));
  app.post('/api/skills/import', requireAdmin, wrap((req, res) => {
    const done = importSkills(req.body?.folder, req.body?.names, by(req));
    changed(req, 'skills.imported', [...done.added, ...done.updated].join(', ').slice(0, 200), { added: done.added.length, updated: done.updated.length, kept: done.kept.length });
    res.json(done);
  }));

  app.post('/api/skills', wrap((req, res) => {
    const made = createSkill(req.body ?? {}, by(req));
    changed(req, 'skills.created', made.name, {});
    res.status(201).json(made);
  }));
  app.put('/api/skills/:name', wrap((req, res) => {
    const change = req.body ?? {};
    const done = updateSkill(req.params.name, change, by(req));
    changed(req, 'skills.changed', done.name, { on: change.on, agents: change.agents, text: change.text === undefined ? undefined : 'rewritten' });
    res.json(done);
  }));
  app.delete('/api/skills/:name', wrap((req, res) => {
    const answer = deleteSkill(req.params.name);
    changed(req, 'skills.deleted', req.params.name, {});
    res.json(gone(req, answer));
  }));
}
