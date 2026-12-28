import { ACTIVE_PROJECT_ID } from '../config.js';
import { getProject } from '../platform/projects.js';
import { TOPICS } from './controlFacts.js';
import { stamp } from './evidencePack.js';
import { VERSION } from './version.js';

/**
 * THE CONTROLS AN AUDITOR ASKS ABOUT, WITH WHAT ISL KNOWS OF EACH.
 *
 * The titles are in our own words: a standard is bought, not copied. A control is met when every fact ISL can check is
 * so, partly met when some are, missing when none is. What ISL cannot know is said to be for the company, and is never
 * counted as met: the report is evidence for an audit, not the audit.
 */
const YOURS = [];
export const FRAMEWORKS = {
  iso27001: {
    name: 'ISO/IEC 27001:2022',
    controls: [
      ['A.5.3', 'Who does and who approves are different people', ['duties']],
      ['A.5.15', 'Rules on who can reach what', ['access']],
      ['A.5.16', 'Identities are managed from the first day to the last', ['access']],
      ['A.5.17', 'Passwords and other ways to prove who you are', ['signIn']],
      ['A.5.18', 'Rights are given, looked at again and taken away', ['access']],
      ['A.5.19', 'Security in what suppliers do for you', ['models']],
      ['A.5.21', 'Security in the software supply chain', ['supply', 'vulnerabilities']],
      ['A.5.24', 'Being ready for incidents', YOURS],
      ['A.5.26', 'What is done when there is an incident', ['incidents']],
      ['A.5.28', 'Collecting evidence', ['record', 'changes']],
      ['A.5.32', 'Respect for the intellectual property of others', ['supply']],
      ['A.5.33', 'Records are protected', ['record']],
      ['A.5.34', 'Personal data is protected', ['privacy', 'leaving']],
      ['A.6.3', 'People are trained on security', YOURS],
      ['A.8.2', 'The highest rights are few and watched', ['access', 'signIn']],
      ['A.8.4', 'Who can reach the source code', ['access']],
      ['A.8.5', 'Signing in safely', ['signIn']],
      ['A.8.8', 'Known vulnerabilities are found and closed', ['vulnerabilities']],
      ['A.8.10', 'Data is erased when it is no longer needed', ['privacy']],
      ['A.8.11', 'Data is masked', ['leaving']],
      ['A.8.12', 'Data does not leak out', ['leaving', 'models']],
      ['A.8.13', 'Copies of the data', ['copies']],
      ['A.8.15', 'A record of what happens', ['record']],
      ['A.8.16', 'Somebody watches', ['watching']],
      ['A.8.24', 'Use of encryption', ['secrets']],
      ['A.8.25', 'Security in every step of development', ['changes', 'testing']],
      ['A.8.28', 'Code is written safely', ['testing']],
      ['A.8.29', 'Security is tested before release', ['testing', 'vulnerabilities']],
      ['A.8.32', 'Changes are controlled', ['changes', 'duties']],
    ],
  },
  soc2: {
    name: 'SOC 2',
    controls: [
      ['CC2.2', 'People know what is expected of them', YOURS],
      ['CC6.1', 'Access is limited to who needs it', ['access', 'signIn']],
      ['CC6.2', 'Accounts are opened and closed on request', ['access']],
      ['CC6.3', 'Roles, least privilege and separate duties', ['access', 'duties']],
      ['CC6.6', 'Protection from outside', ['signIn']],
      ['CC6.7', 'Data that moves is protected', ['leaving', 'models']],
      ['CC7.1', 'New vulnerabilities are looked for', ['vulnerabilities']],
      ['CC7.2', 'The systems are watched for what is out of the ordinary', ['watching', 'record']],
      ['CC7.4', 'Incidents are answered', ['incidents']],
      ['CC8.1', 'Changes are authorised, tested, approved and recorded', ['changes', 'testing', 'duties']],
      ['CC9.2', 'The risk of suppliers is managed', ['models', 'supply']],
      ['A1.2', 'Copies and recovery', ['copies']],
      ['A1.3', 'Recovery is tried', YOURS],
      ['C1.1', 'Confidential information is known and protected', ['leaving']],
      ['C1.2', 'Confidential information is destroyed in the end', ['privacy']],
    ],
  },
  nis2: {
    name: 'NIS2, art. 21(2)',
    controls: [
      ['a', 'Risk analysis and policies on security', YOURS],
      ['b', 'Handling incidents', ['incidents', 'watching']],
      ['c', 'Business continuity, copies and recovery', ['copies']],
      ['d', 'Security of the supply chain', ['supply', 'models']],
      ['e', 'Security in acquiring, developing and maintaining systems, vulnerabilities included', ['testing', 'vulnerabilities', 'changes']],
      ['f', 'Checking that the measures work', ['record']],
      ['g', 'Basic hygiene and training', YOURS],
      ['h', 'Use of encryption', ['secrets']],
      ['i', 'Access control and people', ['access', 'duties']],
      ['j', 'Second factor and protected communications', ['signIn']],
    ],
  },
  aiact: {
    name: 'EU AI Act (2024/1689)',
    controls: [
      ['Art. 4', 'People who use AI know enough about it', YOURS],
      ['Art. 9', 'Risks are managed for the whole life of the system', YOURS],
      ['Art. 10', 'Data given to the models is governed', ['leaving', 'models']],
      ['Art. 11', 'Technical documentation', YOURS],
      ['Art. 12', 'Events are recorded by themselves', ['record']],
      ['Art. 14', 'People oversee the system', ['oversight']],
      ['Art. 15', 'Accuracy, robustness and security', ['testing', 'vulnerabilities']],
      ['Art. 26', 'Duties of who uses the system: oversight and logs', ['oversight', 'record']],
      ['Art. 50', 'What AI made is recognisable', ['marked']],
    ],
  },
};

const stateOf = (facts) => {
  const asked = facts.filter((f) => f.ok !== null);
  if (!asked.length) return 'yours';
  const good = asked.filter((f) => f.ok).length;
  return good === asked.length ? 'met' : good ? 'partly' : 'missing';
};
const DAY = 86_400_000;
const LONGEST = 3 * 366 * DAY;
const instant = (v, otherwise) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : otherwise; };

/** @param {{from?: number, to?: number}} period  the last 90 days if it is not said */
export function controlsReport({ from, to } = {}) {
  const end = Math.min(instant(to, Date.now()), Date.now());
  const start = instant(from, end - 90 * DAY);
  if (start >= end || end - start > LONGEST) throw Object.assign(new Error('The period must have a beginning before its end, and be no longer than three years.'), { status: 400 });
  // A topic is read once: many controls ask about the same one. One that cannot be read is not a yes.
  const known = new Map(Object.entries(TOPICS).map(([id, read]) => {
    try { return [id, read({ from: start, to: end })]; } catch (err) { return [id, [{ ok: false, text: `This could not be read: ${err.message}` }]]; }
  }));
  const frameworks = Object.entries(FRAMEWORKS).map(([id, { name, controls }]) => ({
    id, name,
    controls: controls.map(([number, title, topics]) => {
      const facts = [...new Map(topics.flatMap((t) => known.get(t)).map((f) => [f.text, f])).values()];
      return { number, title, state: stateOf(facts), facts };
    }),
  }));
  for (const f of frameworks) f.counts = Object.fromEntries(['met', 'partly', 'missing', 'yours'].map((s) => [s, f.controls.filter((c) => c.state === s).length]));
  return stamp({
    kind: 'controls', reportVersion: 1, isl: VERSION, project: getProject(ACTIVE_PROJECT_ID)?.name ?? null, generatedAt: new Date().toISOString(),
    period: { from: new Date(start).toISOString(), to: new Date(end).toISOString() }, frameworks,
  });
}

/* ------------------------------------ to hand out ------------------------------------ */

const STATES = { met: 'Met, as far as ISL can see', partly: 'Partly met', missing: 'Not met', yours: 'For the company' };
export const LIMITS = 'This is evidence for an audit, not a certification. It covers what ISL does and records for this project, and nothing else of the company. Which of these rules apply to you is a question for who follows them in the company.';
const FOR_YOU = 'ISL cannot know this: the company has to show it.';

/** A cell that begins like a formula would be run by a spreadsheet. */
const cell = (v) => { const s = String(v ?? ''); return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
export const controlsCsv = (report, say = (x) => x) => `\ufeff${[
  ['Rule', 'Control', 'What it asks', 'State', 'What ISL knows'].map(say),
  ...report.frameworks.flatMap((f) => f.controls.map((c) => [f.name, c.number, say(c.title), say(STATES[c.state]), c.facts.map((x) => say(x.text)).join('\n') || say(FOR_YOU)])),
].map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const MARK = { true: '✓', false: '✗', null: '·' };
/** One page that needs nothing else: no network, no ISL. The original, which can be verified, is the JSON. */
export function controlsHtml(report, say = (x) => x, locale = 'en') {
  const t = (x) => esc(say(x));
  const date = (iso) => esc(new Date(iso).toLocaleDateString(locale, { dateStyle: 'long' }));
  return `<!doctype html>
<html lang="${esc(locale)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${t('Report on the controls')}</title>
<style>
 body{font:14px/1.5 system-ui,Segoe UI,sans-serif;margin:0 auto;padding:32px;background:#fff;color:#111;max-width:1000px}
 h1{font-size:22px;margin:0 0 4px} h2{font-size:17px;margin:32px 0 4px} table{border-collapse:collapse;width:100%;margin:8px 0}
 th,td{border:1px solid #ddd;padding:6px 8px;text-align:left;vertical-align:top} thead th{background:#f7f7f7} tr{break-inside:avoid}
 ul{list-style:none;margin:0;padding:0} .muted{color:#595959} .met{color:#0a6b2c} .partly{color:#7a4b00} .missing{color:#b01e26;font-weight:600} .yours{color:#595959}
 .note{border-left:3px solid #ccc;padding:2px 0 2px 12px} .digest{font-family:ui-monospace,Consolas,monospace;font-size:11px;word-break:break-all}
 @media print{body{padding:0}}
</style></head><body>
<h1>${t('Report on the controls')}</h1>
<p class="muted">${esc(report.project)} · ${date(report.period.from)} – ${date(report.period.to)} · ISL ${esc(report.isl)}</p>
<p class="note">${t(LIMITS)}</p>
${report.frameworks.map((f) => `<h2>${esc(f.name)}</h2>
<p class="muted">${Object.entries(f.counts).map(([s, n]) => `${t(STATES[s])}: ${n}`).join(' · ')}</p>
<table><thead><tr><th scope="col">${t('Control')}</th><th scope="col">${t('What it asks')}</th><th scope="col">${t('State')}</th><th scope="col">${t('What ISL knows')}</th></tr></thead><tbody>
${f.controls.map((c) => `<tr><th scope="row">${esc(c.number)}</th><td>${t(c.title)}</td><td class="${c.state}">${t(STATES[c.state])}</td><td>${c.facts.length ? `<ul>${c.facts.map((x) => `<li>${MARK[x.ok]} ${t(x.text)}</li>`).join('')}</ul>` : `<span class="muted">${t(FOR_YOU)}</span>`}</td></tr>`).join('\n')}
</tbody></table>`).join('\n')}
<p class="muted">${t('Fingerprint of the report (SHA-256), and signature of ISL with its key')} ${esc(report.signature.keyId)}:</p>
<p class="digest">${esc(report.digest)}</p><p class="digest">${esc(report.signature.signature)}</p>
</body></html>`;
}
