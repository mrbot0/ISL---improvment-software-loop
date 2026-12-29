import { db } from '../db.js';
import { AGENT_IDENTITY } from '../config.js';
import { isAutoPromoteEnabled } from '../deploy/autoPromote.js';
import { isAutoRevertEnabled } from '../deploy/dora.js';
import { listWebhooks } from '../connect/webhooks.js';
import { listForwarding } from '../connect/forwarding.js';
import { coverageGateMode } from '../iteration/changedLineCoverage.js';
import { copiedMode } from '../iteration/copiedCode.js';
import { allowedNetworks } from '../platform/network.js';
import { backupSettings, listBackups } from '../platform/backups.js';
import { databasesNow } from '../platform/closeDatabases.js';
import { passwordRules } from '../platform/passwordRules.js';
import { pdb, verifyAuditChain, verifyEgressChain } from '../platform/platformDb.js';
import { retentionSettings } from '../platform/retention.js';
import { scimSettings } from '../platform/scim.js';
import { whoNeedsIt } from '../platform/secondFactor.js';
import { ssoSettings } from '../platform/sso.js';
import { listUsers } from '../platform/users.js';
import { countAttestations } from './attestation.js';
import { companyRules } from './companyRules.js';
import { getLastDependencyScan } from '../deploy/depScan.js';
import { egressPolicy } from './egress.js';
import { getProtectedPaths, getQualityGates } from './governance.js';
import { licenceInventory } from './licences.js';
import { approvedModels } from './modelCatalogue.js';
import { policyInForce } from './policy.js';
import { approvedAlone } from './reviewQueue.js';
import { signsCommits } from './signing.js';
import { listInjections } from './untrusted.js';

/**
 * WHAT ISL CAN PROVE BY ITSELF, IN SENTENCES.
 *
 * Each topic answers a list of facts read now, or counted in the period: `ok` true (it is so), false (it is not) or null
 * (it is only told). There are no names of people and no titles of changes: the report is made to be handed out.
 */
const DAY = 86_400_000;
const yes = (v) => (v ? 'yes' : 'no');
const fact = (ok, text) => ({ ok, text });
const count = (sql, ...with_) => db.prepare(sql).get(...with_).n;
const day = (ms) => new Date(ms).toISOString().slice(0, 10);

/** The changes that landed in the period. */
const LANDED = "FROM iterations WHERE commit_sha IS NOT NULL AND commit_sha <> '' AND finished_at BETWEEN ? AND ?";
const decided = ({ from, to }) => {
  const landed = count(`SELECT COUNT(*) AS n ${LANDED}`, from, to);
  const byPeople = count("SELECT COUNT(DISTINCT iteration_id) AS n FROM review_queue WHERE decided_by IS NOT NULL AND status IN ('approved', 'rejected') AND created_at BETWEEN ? AND ?", from, to);
  return { landed, byPeople };
};
const decisions = (period) => { const d = decided(period); return fact(null, `Changes looked at by a person: ${d.byPeople} of ${d.landed}`); };
const released = () => fact(!isAutoPromoteEnabled(), `A person decides on each release: ${yes(!isAutoPromoteEnabled())}`);
const forwarded = () => { const n = listForwarding().filter((d) => d.on && d.sends.includes('audit')).length; return fact(n > 0, `Other systems of the company that receive the record: ${n}`); };

export const TOPICS = {
  access: () => {
    const active = listUsers().filter((u) => u.status === 'active');
    const idle = active.filter((u) => (u.lastLogin ?? u.createdAt) < Date.now() - 90 * DAY).length;
    return [
      fact(true, 'Each person has a role for each project, and nobody can give more than they have'),
      fact(null, `People who can sign in: ${active.length}, administrators: ${active.filter((u) => u.role === 'admin').length}`),
      fact(!idle, `Accounts that nobody has used for 90 days: ${idle}`),
      fact(null, `Accounts follow the directory of the company: ${yes(scimSettings().on)}`),
    ];
  },
  signIn: () => {
    const active = listUsers().filter((u) => u.status === 'active');
    const sso = ssoSettings();
    const safe = active.filter((u) => u.secondFactor || (sso.on && sso.asksSecondFactor && !u.hasPassword)).length;
    const nets = allowedNetworks().length;
    return [
      fact(safe === active.length, `People who sign in with a second factor: ${safe} of ${active.length}`),
      fact(whoNeedsIt() !== 'nobody' || (sso.on && sso.asksSecondFactor), `The second factor is required: ${yes(whoNeedsIt() !== 'nobody' || (sso.on && sso.asksSecondFactor))}`),
      fact(null, `Sign-in with the account of the company: ${yes(sso.on)}`),
      fact(passwordRules().min >= 12, `Shortest password allowed: ${passwordRules().min}`),
      fact(null, nets ? `ISL answers only to the networks of the company: ${nets}` : 'ISL answers to every network that can reach it'),
    ];
  },
  duties: (period) => {
    const p = policyInForce();
    const alone = approvedAlone(period.from, period.to);
    const unknown = count("SELECT COUNT(*) AS n FROM review_queue q JOIN iterations i ON i.id = q.iteration_id WHERE i.trigger = 'manual' AND q.authored_by IS NULL AND q.status = 'approved' AND q.decided_at BETWEEN ? AND ?", period.from, period.to);
    return [
      fact(alone === 0, alone ? `Changes approved by the same person who started them, with nobody else who could: ${alone}` : 'Nobody approved a change they had started'),
      ...(unknown ? [fact(false, `Approved changes of runs started by hand, from before ISL wrote down who had started them: ${unknown}`)] : []),
      decisions(period), released(),
      fact(!!p.enabled && p.rules.length > 0, `Rules that say who has to approve: ${p.enabled ? p.rules.length : 0}`),
    ];
  },
  changes: ({ from, to }) => {
    const landed = count(`SELECT COUNT(*) AS n ${LANDED}`, from, to);
    const proved = Math.min(landed, count("SELECT COUNT(DISTINCT iteration_id) AS n FROM attestations WHERE kind = 'change' AND ts BETWEEN ? AND ?", from, to));
    const refused = count("SELECT COUNT(*) AS n FROM iterations WHERE status IN ('rolled_back', 'rejected') AND finished_at BETWEEN ? AND ?", from, to);
    return [
      fact(proved === landed, `Changes with a signed statement of where they come from: ${proved} of ${landed}`),
      fact(null, `Changes stopped by a check or by a person: ${refused}`),
      fact(getProtectedPaths().length > 0, `Protected paths, where a person releases each change: ${getProtectedPaths().length}`),
      fact(null, `Signed statements about changes and releases: ${countAttestations(from, to)}`),
      fact(null, `Commits carry the signature of ISL: ${yes(signsCommits())}`),
    ];
  },
  testing: ({ from, to }) => {
    const landed = count(`SELECT COUNT(*) AS n ${LANDED}`, from, to);
    const read = count(`SELECT COUNT(*) AS n ${LANDED} AND security_score IS NOT NULL`, from, to);
    const mode = coverageGateMode();
    return [
      fact(read === landed, `Changes read for security problems before they landed: ${read} of ${landed}`),
      fact(getQualityGates().requireTests, `A change has to bring its test: ${yes(getQualityGates().requireTests)}`),
      fact(mode !== 'off', mode === 'enforce' ? 'New lines that no test runs stop a change' : mode === 'off' ? 'Nobody measures whether the new lines are run by a test' : 'The new lines run by a test are measured'),
      fact(true, 'Work is done in a copy of the project, apart from the one in use'),
    ];
  },
  vulnerabilities: () => {
    const scan = getLastDependencyScan();
    const stops = getQualityGates().blockOnHighCve;
    return [
      fact(!!scan, scan ? 'The libraries were searched for known problems since ISL started' : 'The libraries were not searched for known problems since ISL started'),
      ...(scan ? [fact(!(scan.totals?.critical > 0), `Critical problems open in the libraries: ${scan.totals?.critical ?? 0}`)] : []),
      fact(stops, `A critical problem stops the releases: ${yes(stops)}`),
    ];
  },
  supply: () => {
    const { packages, flaggedCount } = licenceInventory();
    return [
      fact(true, 'The list of all the components can be saved at any time (CycloneDX)'),
      fact(null, `Libraries: ${packages}, with a licence to look at: ${flaggedCount}`),
      fact(copiedMode() !== 'off', `Each change is searched for code copied from a library: ${yes(copiedMode() !== 'off')}`),
    ];
  },
  models: ({ from, to }) => {
    const p = egressPolicy();
    const list = approvedModels();
    const calls = pdb.prepare("SELECT SUM(destination = 'remote' AND decision = 'allow') AS out, SUM(decision = 'deny') AS denied FROM egress_ledger WHERE ts BETWEEN ? AND ?").get(from, to);
    return [
      fact(list.on, `Only models approved by the company are used: ${yes(list.on)}`),
      fact(p.mode !== 'any', p.mode === 'local-only' ? 'Data goes only to models on this machine' : p.mode === 'any' ? 'Data can go to any model' : `Data goes only to the services approved: ${p.approvedHosts.length}`),
      fact(null, `Calls to models outside this machine: ${calls.out ?? 0}, refused: ${calls.denied ?? 0}`),
    ];
  },
  leaving: () => {
    const p = egressPolicy();
    return [
      fact(p.redact, `Keys and passwords are hidden before the data leaves: ${yes(p.redact)}`),
      fact(p.maskPeople, `People, cards and customer codes are hidden before the data leaves: ${yes(p.maskPeople)}`),
      fact(!p.capturePayloads, p.capturePayloads ? 'What is sent to the models is also kept here, in full' : 'Of what is sent to the models only a fingerprint is kept'),
    ];
  },
  record: ({ from, to }) => {
    const chains = [verifyAuditChain(), verifyEgressChain()];
    const kept = retentionSettings().callDays;
    return [
      fact(chains[0].ok, `The record of who did what is untouched: ${yes(chains[0].ok)}`),
      fact(chains[1].ok, `The record of the calls to the models is untouched: ${yes(chains[1].ok)}`),
      fact(null, `Entries written in the period: ${pdb.prepare('SELECT COUNT(*) AS n FROM audit WHERE ts BETWEEN ? AND ?').get(from, to).n}`),
      forwarded(),
      fact(true, kept ? `The calls to the models stay in view for ${kept} days, then go to a sealed file` : 'Nothing of the record is ever thrown away'),
    ];
  },
  watching: () => {
    const told = listWebhooks().length;
    const odd = listInjections().length;
    return [
      forwarded(),
      fact(told > 0, `Channels where ISL tells what happens: ${told}`),
      fact(!odd, `Texts that tried to give orders to an agent, still to look at: ${odd}`),
    ];
  },
  copies: () => {
    const s = backupSettings();
    const last = listBackups()[0];
    return [
      fact(s.everyHours > 0, `ISL makes a copy of its data by itself: ${yes(s.everyHours > 0)}`),
      fact(!!last && last.at > Date.now() - Math.max(2 * DAY, 2 * s.everyHours * 3600_000), last ? `Last copy: ${day(last.at)}` : 'There is no copy yet'),
    ];
  },
  secrets: () => [
    fact(true, 'Passwords are kept as fingerprints, and the keys of other services are encrypted'),
    ...(databasesNow().key ? [
      fact(true, 'The databases of ISL and their backups are encrypted with a key of the company'),
      ...(databasesNow().missed.length ? [fact(false, `Databases that could not be encrypted yet: ${databasesNow().missed.length}`)] : []),
    ] : [fact(false, 'The databases of ISL are not encrypted: the disk of this computer has to be')]),
  ],
  incidents: ({ from, to }) => {
    const r = db.prepare("SELECT COUNT(*) AS n, SUM(bake_status = 'breached') AS bad, SUM(bake_status = 'breached' AND resolved_at IS NULL) AS open FROM deployments WHERE ts BETWEEN ? AND ?").get(from, to);
    return [
      fact(null, `Releases: ${r.n}, gone wrong: ${r.bad ?? 0}`),
      fact(!(r.open > 0), `Problems after a release still open: ${r.open ?? 0}`),
      fact(isAutoRevertEnabled(), `A release that goes wrong is taken back by itself: ${yes(isAutoRevertEnabled())}`),
    ];
  },
  privacy: () => {
    const { runDays } = retentionSettings();
    return [
      fact(true, 'What ISL knows of a person can be downloaded and erased when they ask'),
      fact(runDays > 0, runDays ? `The content of old runs is erased after ${runDays} days` : 'The content of old runs is never erased'),
      fact(egressPolicy().maskPeople, `People, cards and customer codes are hidden before the data leaves: ${yes(egressPolicy().maskPeople)}`),
    ];
  },
  oversight: (period) => [
    fact(true, 'A person can stop ISL at any moment, and undo what it did'),
    decisions(period), released(),
    fact(companyRules().personReleases || !isAutoPromoteEnabled(), `The company forbids releases without a person: ${yes(companyRules().personReleases)}`),
  ],
  marked: () => [fact(true, `Each commit says that it was written by an AI (${AGENT_IDENTITY.name})`)],
};
