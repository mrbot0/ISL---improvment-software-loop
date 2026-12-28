import { execFileSync } from 'node:child_process';
import { signedCommit, signsCommits } from '../core/signing.js';
import { gitBin } from '../core/resolveBin.js';
import { log } from '../logger.js';

const lg = log.for('signing');
const raw = (args, cwd, input) => execFileSync(gitBin(), args, { cwd, input, maxBuffer: 16 << 20, stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'], windowsHide: true });

/**
 * Puts the signature of ISL on the commit just made in this checkout, when an administrator asked for it. A signature is
 * part of the commit, so the commit is written again and has another name. `before` is where HEAD was: when nothing new
 * was made there is nothing of ours to sign. A commit that cannot be signed stays, without a signature.
 */
export function signHead(dir, before = null) {
  if (!signsCommits()) return;
  try {
    const head = raw(['rev-parse', 'HEAD'], dir).toString().trim();
    if (head === before) return;
    const commit = signedCommit(raw(['cat-file', 'commit', head], dir));
    if (!commit) return;
    const signed = raw(['hash-object', '-t', 'commit', '-w', '--stdin'], dir, commit).toString().trim();
    raw(['update-ref', 'HEAD', signed, head], dir);
  } catch (err) {
    lg.warn(`a commit was left without a signature: ${String(err.message).split('\n')[0]}`);
  }
}
