import { ACTIVE_PROJECT_ID } from '../config.js';
import { heldBack } from './accessPolicy.js';
import { can, covers, getRole } from './rbac.js';

/**
 * LOOKING AT ISL AS A ROLE SEES IT.
 *
 * Whoever makes a role ticks forty boxes and finds out what they opened when somebody complains. Here they put it on for
 * a while: every answer is the one that role would get, from the same checks, because the request is made as that role
 * and not because the page hides something. It takes away and never adds: only a role that whoever asks could give can
 * be put on, and nothing can be changed while it is.
 *
 * It is good in the project where it was put on and in no other: there, whoever asks may have no role to give, or no role at
 * all. And who still has to set up the second factor, or to change the password, does that first and as themselves.
 *
 * It lasts as long as the page says it with each request; the account and its session know nothing of it.
 */
const HEADER = 'x-isl-as';
const isRead = (method) => /^(GET|HEAD|OPTIONS)$/.test(method);

/** This person with that role and nothing else, or null when it is not theirs to put on. */
export function seenAs(user, id) {
  if (!id) return user;
  const role = user && !user.limits && typeof id === 'string' ? getRole(id) : null;
  const gives = !!role && (user.role === 'admin' || can(ACTIVE_PROJECT_ID, user, 'roles.write'));
  return gives && covers(ACTIVE_PROJECT_ID, user, role.capabilities) ? { ...user, role: 'user', rights: [], asRole: { id: role.id, name: role.name, builtIn: role.builtIn, project: ACTIVE_PROJECT_ID } } : null;
}

export function lookAsRole(req, res, next) {
  const id = req.headers[HEADER];
  if (!id || !req.user || (!req.key && heldBack(req.user))) return next();
  const seen = req.key ? null : seenAs(req.user, id);
  if (!seen) return res.status(403).json({ error: 'You cannot look at ISL as this role.', notAs: true });
  if (!isRead(req.method)) return res.status(403).json({ error: 'While you look at ISL as another role, nothing is changed.' });
  req.user = seen;
  return next();
}
