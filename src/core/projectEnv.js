import fs from 'node:fs';
import path from 'node:path';
import { AGENTS_ROOT } from '../config.js';
import { environmentInVault } from './vault.js';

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
/** How ISL gets into the vault of the company, when the name alone does not say it is a secret. */
const WAY_IN = /^VAULT_|^IDENTITY_(ENDPOINT|HEADER)$/;
const CREDENTIAL = /TOKEN|SECRET|PASSWORD|PASSWD|PASSPHRASE|CREDENTIAL|APIKEY|ACCESSKEY|(^|_)(KEY|PAT|PWD|AUTH|COOKIE)$|_KEY_|CONNECTION_?STRING|_DSN$|^SSH_(AUTH_SOCK|AGENT_PID)$/;
/** `scheme://user:password@host`, whatever the variable is called. */
const CARRIES_PASSWORD = /^[a-z][a-z0-9+.-]*:\/\/[^/\s:@]*:[^/\s@]+@/i;
/** What the operator decides to hand over anyway, by name. */
const granted = (env) => new Set(String(env.ISL_PROJECT_ENV || '').split(/[\s,]+/).filter(Boolean));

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
  const fromVault = new Set(environmentInVault(env).map((x) => x.name));
  const allowed = granted(env);
  const kept = Object.entries(env).filter(([k, v]) => {
    const name = k.toUpperCase();
    if (name === 'PWD') return true; // the shell's working directory, not a password
    // The last one says "you are part of a test run already": a suite that finds it always answers that it passed.
    if (/^(ISL_|AUTH_SECRET$|JWT_SECRET$|NODE_TEST_CONTEXT$)/.test(name)) return false;
    return allowed.has(k) || (!own.has(k) && !fromVault.has(k) && !OURS.test(name) && !WAY_IN.test(name) && !CREDENTIAL.test(name) && !CARRIES_PASSWORD.test(String(v)));
  });
  return { ...Object.fromEntries(kept), CI: 'true', ...extra };
}
