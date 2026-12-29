import { hasVault, isReference, opensIsl, readReference } from '../core/vault.js';
import { audit } from './platformDb.js';
import { pointTo } from './secretBox.js';

/**
 * "IT IS IN THE VAULT" WRITTEN IN A FORM, INSTEAD OF A PASSWORD.
 *
 * ISL can read there what the person who writes cannot. Whoever may connect a project to an address of their choice would
 * only have to name a secret to receive it, so only an administrator says which one is used. It is read at once: a name
 * with a mistake is found now, and not by the first message that does not leave. Past here it is signed (secretBox.js),
 * and what is not signed is not taken for a place in the vault.
 */
const ASKS_FOR_A_SECRET = new Set(['token', 'key', 'secret', 'password', 'url']);
const no = (status, message) => Object.assign(new Error(message), { status });

function* named(body, depth = 0) {
  if (!body || typeof body !== 'object' || depth > 3) return;
  for (const [name, value] of Object.entries(body)) {
    if (isReference(value) && ASKS_FOR_A_SECRET.has(name)) yield [body, name, value];
    else if (typeof value === 'object') yield* named(value, depth + 1);
  }
}

export async function throughTheVault(req, res, next) {
  try {
    if (!req.user || !req.path.startsWith('/api/') || req.path.startsWith('/api/auth/')) return next(); // a password of a person is what they say it is
    for (const [where, name, reference] of [...named(req.body)]) {
      if (req.user.role !== 'admin') throw no(403, 'Only an administrator says which secret of the vault is used');
      if (!hasVault()) throw no(400, 'No vault is connected to ISL: write the password itself');
      if (opensIsl(await readReference(reference), reference)) throw no(400, 'This one opens ISL itself: it is not for a connection');
      where[name] = pointTo(reference);
      audit('vault.used', { actor: req.user.email, target: reference, detail: { path: req.path } });
    }
    return next();
  } catch (e) { return res.status(e.status ?? 502).json({ error: e.message }); }
}
