import { hasRight } from '../rights.js';
import { requireAuth } from '../authMiddleware.js';
import { answerRequest, askForAccess, myRequests, requestsFor } from '../accessRequests.js';
import { COMPANY, historyOf } from '../changeHistory.js';
import { addComment, changeComment, commentCounts, commentsOn, removeComment } from '../comments.js';
import { giveItem, inboxOf, putOff, whoCanHave } from '../inboxCare.js';
import { listBefore, listLimit } from '../limits.js';
import { listTeamViews, removeTeamView, saveTeamView } from '../teamViews.js';
import { mayShareWith } from '../sharing.js';

/** More than one person at the same work: what they say to each other, who takes what, what is shared, what was changed. */
export function mountTogetherRoutes(app, { wrap, projectShown }) {
  app.get('/api/comments', wrap((req, res) => res.json(commentsOn(req.user, req.query.about))));
  app.get('/api/comments/counts', wrap((req, res) => res.json({ counts: commentCounts(String(req.query.kind ?? '')) })));
  app.post('/api/comments', wrap((req, res) => res.status(201).json(addComment(req.user, req.body ?? {}))));
  app.put('/api/comments/:id', wrap((req, res) => res.json(changeComment(req.user, req.params.id, req.body ?? {}))));
  app.delete('/api/comments/:id', wrap((req, res) => res.json(removeComment(req.user, req.params.id))));

  // What waits for a person, as this person sees it: with who takes care of each thing, and what they put off.
  const asked = (req) => ({ extra: requestsFor(req.user) });
  app.get('/api/inbox', wrap((req, res) => res.json(inboxOf(req.user, asked(req)))));
  app.get('/api/inbox/people', wrap((req, res) => res.json({ people: whoCanHave(req.user, String(req.query.id ?? ''), asked(req)) })));
  app.post('/api/inbox/later', wrap((req, res) => res.json(putOff(req.user, String(req.body?.id ?? ''), req.body?.until ?? null, asked(req)))));
  app.post('/api/inbox/give', wrap((req, res) => res.json(giveItem(req.user, String(req.body?.id ?? ''), { to: req.body?.to ?? null, note: req.body?.note }, asked(req)))));

  app.get('/api/team-views', requireAuth, wrap((req, res) => res.json({ views: listTeamViews(req.user, projectShown(req)), mayShareWith: mayShareWith(req.user) })));
  app.post('/api/team-views', requireAuth, wrap((req, res) => res.json(saveTeamView(req.user, req.body ?? {}))));
  app.delete('/api/team-views/:id', requireAuth, wrap((req, res) => res.json(removeTeamView(req.user, req.params.id, projectShown(req)))));

  app.get('/api/access-requests', requireAuth, wrap((req, res) => res.json({ mine: myRequests(req.user) })));
  app.post('/api/access-requests', requireAuth, wrap((req, res) => res.status(201).json(askForAccess(req.user, req.body ?? {}))));
  app.post('/api/access-requests/:id/answer', requireAuth, wrap((req, res) => res.json(answerRequest(req.user, req.params.id, req.body ?? {}))));

  app.get('/api/history', requireAuth, wrap((req, res) => {
    if (req.query.about === `rules:${COMPANY}` && !hasRight(req.user, 'company.rules')) return res.status(403).json({ error: 'You need the right to change the rules of the company.' });
    return res.json(historyOf(req.user, req.query.about, { before: listBefore(req.query.before), limit: listLimit(req.query.limit, 30) }));
  }));
}
