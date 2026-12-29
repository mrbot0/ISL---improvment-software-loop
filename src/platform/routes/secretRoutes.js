import { hasVault } from '../../core/vault.js';
import { requireAdmin } from '../authMiddleware.js';
import { readAgain, secretsNow } from '../keptSecrets.js';

/** Where the secrets are. What they are is never said, to anybody. */
export function mountSecretRoutes(app, { wrap }) {
  // Whether this person may write a place in the vault instead of a password: the forms say so.
  app.get('/api/vault', wrap((req, res) => res.json({ usable: hasVault() && req.user.role === 'admin' })));
  app.get('/api/admin/secrets', requireAdmin, wrap((_req, res) => res.json(secretsNow())));
  app.post('/api/admin/secrets/read', requireAdmin, wrap(async (_req, res) => { await readAgain({ everywhere: true }); res.json(secretsNow()); }));
}
