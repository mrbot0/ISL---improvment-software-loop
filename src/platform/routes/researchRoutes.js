import { askEverybody, askOnline, deskState, letAgentsAsk, stopLooking } from '../../research/desk.js';
import { deleteNote, listNotes, noteToBacklog, readNote } from '../../research/notes.js';
import { emit } from '../../bus.js';
import { invalidateKnowledgeIndex } from '../../context/knowledgeIndex.js';
import { ACTIVE_PROJECT_ID } from '../../config.js';
import { audit } from '../platformDb.js';
import { can } from '../rbac.js';
import { gone } from '../undo.js';

/** The questions left to who looks online, and what they found. */
export function mountResearchRoutes(app, { wrap }) {
  const by = (req) => req.user?.email || 'operator';

  app.get('/api/research/desk', wrap((_req, res) => res.json({ ...deskState(), notes: listNotes() })));
  app.get('/api/research/notes/:id', wrap((req, res) => {
    const note = readNote(req.params.id);
    if (!note) return res.status(404).json({ error: 'This answer is not there any more.' });
    return res.json(note);
  }));

  // Answered at once with the number of the question: the answer takes minutes, and the page is told when it is there.
  app.post('/api/research/ask', wrap((req, res) => {
    const { question, why, depth, to, everybody, again } = req.body ?? {};
    const ask = { question, why, depth, by: by(req) };
    const left = everybody === true ? askEverybody(ask) : [askOnline({ ...ask, to: to || null, again: again === true })];
    res.status(202).json({ asked: left.map(({ id, known }) => ({ id, known })) });
  }));
  app.post('/api/research/notes/:id/stop', wrap((req, res) => {
    stopLooking(req.params.id, `stopped by ${by(req)}`);
    res.json({ ok: true });
  }));
  app.post('/api/research/notes/:id/backlog', wrap((req, res) => {
    const id = noteToBacklog(req.params.id);
    if (id === null) return res.status(404).json({ error: 'This answer is not there any more.' });
    emit('config.changed', { note: 'feature added to backlog' });
    return res.json({ id });
  }));
  app.delete('/api/research/notes/:id', wrap((req, res) => {
    const answer = deleteNote(req.params.id);
    if (answer.deleted) invalidateKnowledgeIndex();
    res.json(gone(req, answer));
  }));

  app.put('/api/research/desk', wrap((req, res) => {
    if (!can(ACTIVE_PROJECT_ID, req.user, 'agents.write')) return res.status(403).json({ error: 'It takes the right to change the agents.' });
    const agentsMayAsk = letAgentsAsk(req.body?.agentsMayAsk);
    audit('research.desk', { actor: by(req), detail: { agentsMayAsk } });
    emit('config.changed', { what: 'research', agentsMayAsk });
    return res.json({ agentsMayAsk });
  }));
}
