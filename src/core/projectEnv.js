import fs from 'node:fs';
import path from 'node:path';
import { AGENTS_ROOT } from '../config.js';

/**
 * THE ENVIRONMENT GIVEN TO THE CODE UNDER TEST.
 *
 * A test suite or a server started from the sandbox is code an agent has just written. It used to
 * inherit this process's whole environment: the secret that signs ISL's sessions, the key of the model
 * provider, the GitHub token. It also inherited ISL's PORT and ISL_DATA_DIR, so a project that reads
 * those names was started with ISL's values — and ISL improving itself would have opened the live
 * databases from the sandbox.
 */
const OURS = /^(ISL_|OLLAMA_|ITERATION_|AUTOSTART_|LOOP_|SESSION_TTL|DEFAULT_PROJECT_|MAX_(PENDING|ITERATIONS)_|IMPLEMENTER_)|^(PORT|ADMIN_EMAIL|AUTH_SECRET|APPLY_MODE|WORK_BRANCH|JWT_SECRET)$/;
const CREDENTIAL = /(^|_)(TOKEN|API_KEY|SECRET|SECRET_KEY|PASSWORD|PASSWD|CREDENTIALS|PRIVATE_KEY)$/;

/** Whatever ISL's own .env defines was written for ISL. */
let _fromFile = null;
function ownNames() {
  if (_fromFile) return _fromFile;
  let text = '';
  try { text = fs.readFileSync(path.join(AGENTS_ROOT, '.env'), 'utf8'); } catch { /* no .env */ }
  _fromFile = new Set([...text.matchAll(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=/gm)].map((m) => m[1]));
  return _fromFile;
}

export function projectEnv(extra = {}, env = process.env) {
  const own = ownNames();
  const kept = Object.entries(env).filter(([k]) => !own.has(k) && !OURS.test(k.toUpperCase()) && !CREDENTIAL.test(k.toUpperCase()));
  return { ...Object.fromEntries(kept), CI: 'true', ...extra };
}
