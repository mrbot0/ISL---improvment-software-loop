import { BaseManager } from './baseManager.js';
import { ContextManager } from '../context/contextManager.js';
import { ReliabilityManager } from '../reliability/reliabilityManager.js';
import { ComplianceManager } from '../bestpractices/complianceManager.js';
import { DeploymentManager } from '../deploy/deployManager.js';
import { bus } from '../bus.js';
import { log } from '../logger.js';
import { computeMetrics, listAgents, listProposals, listRuns } from '../db.js';
import { listIterations, countFeaturesByStatus, countFunctionsByStatus, listRestartable, addFeature } from '../db_iteration.js';
import { controller } from '../core/controller.js';
import { modelOutcomeLedger } from '../core/modelOutcomes.js';
import { inventoryServices, integrationBacklog } from '../services/inventory.js';

/** Debounce recompute so a burst of events collapses into one analysis pass. */
function debounced(fn, ms = 400) {
  let t = null;
  return () => {
    if (t) return;
    t = setTimeout(() => {
      t = null;
      fn();
    }, ms);
    if (t.unref) t.unref();
  };
}

/** Stopped rather than judged: it says nothing about the health of the fleet. */
const stoppedOnPurpose = (e) => (e?.failure ? e.failure.kind === 'interruption' : /\b(?:interrupted|aborted|cancelled by operator)\b/i.test(e?.error || ''));

/** Una riga di un pari, tagliata: il brief lo leggono una dashboard e un prompt. */
const short = (s, n = 120) => (s && s.length > n ? `${s.slice(0, n - 1)}…` : s || '');

/* ──────────── Coordinamento: leggere i pari prima di concludere ──────────── */
/*
 * `BaseManager` offre due canali e nessuno dei tredici manager li usava: `inbox()`, i messaggi
 * ricevuti dai pari, e `brief.peerContext`, chi altro è in allarme. Ogni `analyze()` ricalcolava
 * solo la propria vista e concludeva da solo — compresi i due manager che una domanda diretta
 * l'avevano già mandata, e non hanno mai letto la risposta perché nessuno la scriveva.
 *
 * Le letture che cambiano DAVVERO una conclusione stanno qui sotto, in un posto solo, perché la
 * regola con cui si leggono i due canali è la stessa per tutti:
 *
 *   LO STATO DECIDE, LA POSTA DETTAGLIA.
 *
 * I due canali non hanno la stessa affidabilità, e scambiarli è il modo di sbagliare qui.
 * `peerConcerns()`/`peerContext` leggono lo stato CORRENTE dei brief: quando un pari rientra
 * dall'allarme smette di comparire. La posta invece conserva i messaggi finché la coda (venti
 * posti) non li spinge fuori, e nessuno manda mai un "tutto a posto": un `blocker` di mezz'ora fa
 * resterebbe lì a zittire l'allarme di un altro manager molto dopo che il blocco è stato risolto.
 * Quindi un pari conta solo se è in allarme ADESSO, e la posta serve per i dati che il brief non
 * porta — il `detail` di uno `shareFinding`, lo `streak` di Operations, la risposta a una domanda.
 */

/**
 * Chi è in allarme fra i pari, ADESSO.
 *
 * Qui si legge `peerConcerns()` in diretta e NON `brief.peerContext`, che sembrerebbe la scelta
 * ovvia perché è già calcolato e risparmia una query. Misurato: non si può usare per decidere, per
 * due ragioni che si sommano proprio nel momento che conta.
 *
 *   - Lo allega `_publish()`, che gira in fondo a `setBrief()`: durante `analyze()` il valore è
 *     quello dell'ultima pubblicazione, cioè di PRIMA. Un pari che è appena entrato in allarme non
 *     c'è, e si vedrebbe solo al giro dopo.
 *   - Lo allega solo quando questo manager è già in `alert` o `acting`. Alla prima transizione
 *     verso l'allarme — l'unica volta in cui serve sapere cos'altro sta andando male — è nullo.
 *
 * Non è teoria: la prima versione di questo file lo preferiva, e il test che controlla la guardia
 * di Insights è fallito perché un `peerContext` rimasto dal giro precedente nascondeva un blocco
 * appena comparso. `peerContext` resta ciò per cui è stato scritto — una vista pubblicata, per la
 * dashboard e per il prompt del planner — e una vista pubblicata non è una fonte su cui decidere.
 *
 * La query in più è trascurabile dove viene chiamata: questi `analyze()` fanno già `computeMetrics()`
 * e `listProposals({ limit: 300 })`.
 */
function peerAlerts(mgr) {
  try {
    return mgr.peerConcerns() || [];
  } catch {
    return [];
  }
}

/** L'ultimo messaggio di un pari, per tipo: la posta è in ordine di arrivo, quindi l'ultimo è il più recente. */
function lastFrom(mgr, from, kind, match = null) {
  try {
    const items = mgr.inbox({ kind, limit: 8 }).filter((m) => m.from === from && (!match || match(m)));
    return items.length ? items[items.length - 1] : null;
  } catch {
    return null;
  }
}

/**
 * IL BLOCCO CHE RENDE INSIGNIFICANTI LE MISURE DI TUTTI GLI ALTRI.
 *
 * Solo Workbench, di proposito: è l'unico manager che risponde alla domanda "l'applicazione
 * parte?", e la risposta "no" cambia il significato di ogni altra misura — un tasso di verifica che
 * crolla su un albero che non si avvia non dice niente sulla qualità di chi ha scritto il diff. Un
 * allarme di Risk o di Services, invece, resta vero indipendentemente dallo stato degli altri:
 * una proposta critica va rivista comunque, un retry non idempotente è un rischio comunque.
 *
 * `status === 'alert'` e non `'acting'`: Workbench in `acting` vuol dire che il boot è stato
 * riparato, cioè l'opposto di un blocco.
 */
export function bootBlocker(mgr) {
  const vivo = peerAlerts(mgr).find((p) => p && p.name === 'Workbench' && p.status === 'alert');
  if (!vivo) return null;
  const posta = lastFrom(mgr, 'Workbench', 'blocker');
  return {
    from: 'Workbench',
    headline: vivo.headline || 'the application does not start',
    detail: posta?.payload?.detail || vivo.recommendation || '',
  };
}

/**
 * Iterazioni che falliscono in serie: il lavoro parte e non arriva.
 *
 * Due condizioni, perché Operations va in allarme per due ragioni diverse — serie di fallimenti e
 * contropressione — e il brief non le distingue: deve essere in allarme ADESSO, e la serie deve
 * essere stata annunciata, perché il numero sta solo nella posta.
 *
 * Resta un caso ambiguo: Operations in allarme per contropressione con un vecchio messaggio di
 * serie ancora in coda. Non può ingannare l'unico chiamante, che richiede zero proposte, perché la
 * contropressione significa esattamente che le proposte ci sono e sono in attesa di revisione.
 */
export function failureStreak(mgr) {
  const vivo = peerAlerts(mgr).find((p) => p && p.name === 'Operations' && p.status === 'alert');
  if (!vivo) return null;
  const posta = lastFrom(mgr, 'Operations', 'decision', (msg) => msg.payload?.action === 'error_streak');
  if (!posta) return null;
  return { from: 'Operations', headline: vivo.headline || '', streak: Number(posta.payload.streak) || null };
}

/* ─────────────────────────── Quality ──────────────────────────────────── */
// Owns verification and review health: are proposals passing checks, and are
// they good enough that you approve them?
class QualityManager extends BaseManager {
  constructor() {
    super('Quality', { icon: 'shield', accent: 'emerald', role: 'Verification, review & iteration quality' });
    const recompute = debounced(() => this.analyze());
    for (const e of ['verify.finished', 'proposal.approved', 'proposal.rejected', 'proposal.applied', 'agent.finished', 'iteration.finished']) {
      this.on(e, recompute);
    }
  }
  analyze() {
    const m = computeMetrics();
    const { passed, failed, passRate } = m.verification;
    const decided = m.totals.applied + m.totals.rejected;
    const applied = m.totals.applied;
    const approvalRate = decided ? Math.round((applied / decided) * 100) : null;

    // Iteration quality: average total score + rollback rate over recent iterations.
    const iters = listIterations(20).filter((i) => i.scores.total != null);
    const avgScore = iters.length ? Math.round(iters.reduce((a, b) => a + b.scores.total, 0) / iters.length) : null;
    const rolledBack = iters.filter((i) => i.rolledBack).length;
    const stats = { passRate, passed, failed, approvalRate, applied, rejected: m.totals.rejected, avgIterationScore: avgScore, iterationsRolledBack: rolledBack };

    let status = 'watching';
    let headline = `Pass rate ${passRate ?? '—'}%, ${applied} landed${avgScore != null ? ` · avg iteration ${avgScore}/100` : ''}.`;
    const recommendations = [];
    const choices = [];
    const needs = [];
    let asking = false;
    if (avgScore != null && avgScore < 60 && iters.length >= 3) {
      status = 'alert';
      headline = `Iteration quality low (avg ${avgScore}/100, ${rolledBack} rolled back) — the model is producing weak changes.`;
    } else if (passRate !== null && passRate < 50 && passed + failed >= 4) {
      /*
       * "I TEST FALLISCONO" NON VUOL DIRE NIENTE SE NON SI SA SE L'APPLICAZIONE PARTE.
       *
       * Questa riga diceva "agents are producing broken changes", e la diceva anche quando
       * Workbench stava segnalando, nel brief accanto, che l'applicazione non si avvia affatto.
       * Finiva nel planner attraverso `managerConcerns()`, che passa i soli brief in allarme: la
       * conclusione sbagliata non restava sulla dashboard, viaggiava fino alla scelta del lavoro
       * successivo, e portava a stringere gli obiettivi degli agenti per un difetto che non era
       * loro.
       *
       * Con un blocco a monte questo manager non deve gridare: deve dire che aspetta. Non è una
       * sfumatura di prosa — `status` passa da `alert` a `watching`, e `watching` significa che la
       * riga NON entra nel prompt del planner e che la classe base non la scrive in memoria
       * condivisa come pitfall durevole.
       */
      const blocco = bootBlocker(this);
      if (blocco) {
        status = 'watching';
        headline =
          `Pass rate ${passRate}%, but ${blocco.from} reports the application does not start — ` +
          `verification is failing on a tree that does not run. Waiting for startup before judging the agents.`;
        recommendations.push(`Do not re-tune the agents on this number — fix startup first: ${short(blocco.detail || blocco.headline, 140)}`);
        choices.push('Not judging the agents on this pass rate until the application starts.');
        needs.push({ who: blocco.from, what: 'The application starting again.' });
      } else {
        status = 'alert';
        headline = `Only ${passRate}% of proposals pass verification — agents are producing broken changes.`;
        /*
         * La risposta alla domanda che questo manager ha già fatto. Prima la mandava e tirava
         * avanti: "gli agenti producono cambiamenti rotti" è vero e inutile, perché non dice a
         * chi stringere l'obiettivo. Insights sa quale agente concentra i fallimenti; ora lo
         * dice, e quel nome entra nella raccomandazione che il planner legge.
         *
         * Solo la raccomandazione, non lo stato: una risposta vecchia di qualche minuto resta
         * utile come indicazione, ma non deve poter ribaltare una decisione.
         */
        const risposta = this.ask('Insights', 'agents_failing_verification', { passRate }, { title: 'Which agents are failing verification?' });
        asking = true;
        const colpevoli = risposta.reply?.agents ?? [];
        if (colpevoli.length) {
          headline =
            `Only ${passRate}% of proposals pass verification — it concentrates in ` +
            `${colpevoli.map((a) => `${a.agent} (${a.failed})`).join(', ')}.`;
          recommendations.push(`Insights answered: narrow ${colpevoli[0].agent}'s objective first — it accounts for ${colpevoli[0].failed} of the failed verifications.`);
        }
      }
    } else if (approvalRate !== null && approvalRate < 25 && decided >= 4) {
      status = 'watching';
      headline = `${approvalRate}% approval rate — proposals verify but you reject most of them.`;
    } else if (passRate !== null && passRate >= 80) {
      status = 'idle';
      headline = `Healthy: ${passRate}% verification pass rate, ${applied} landed.`;
    }
    if (approvalRate !== null && approvalRate < 25 && decided >= 4)
      recommendations.push('Approval rate is low — consider tightening agent objectives so they propose less speculative changes.');
    // Insights stays in alert while this question is open, so it is closed as soon as it is moot.
    if (!asking) this.withdraw('Insights', 'agents_failing_verification');
    this.setBrief({ status, headline, stats, recommendations, decided: choices, needs: needs.length ? needs : recommendations });
  }
}

/* ─────────────────────────── Throughput ───────────────────────────────── */
// Owns velocity: how much work the fleet produces and how fast.
class ThroughputManager extends BaseManager {
  constructor() {
    super('Throughput', { icon: 'bolt', accent: 'amber', role: 'Fleet velocity & cost' });
    const recompute = debounced(() => this.analyze());
    for (const e of ['agent.finished', 'proposal.created', 'agent.started']) this.on(e, recompute);
  }
  analyze() {
    const m = computeMetrics();
    const recent = m.timeline.slice(-6).reduce((a, b) => a + b.proposals, 0);
    const tokens = m.runs.tokensIn + m.runs.tokensOut;
    const perRun = m.runs.total ? (m.totals.proposals / m.runs.total).toFixed(2) : '0';
    const stats = {
      runs: m.runs.total,
      proposals: m.totals.proposals,
      proposalsPerRun: Number(perRun),
      avgRunSec: Math.round(m.runs.avgDurationMs / 1000),
      tokens,
      llmCalls: m.runs.llmCalls,
      recent6h: recent,
    };
    let status = 'watching';
    let headline = `${m.totals.proposals} proposals across ${m.runs.total} runs · ${perRun}/run · avg ${stats.avgRunSec}s.`;
    const recommendations = [];
    const decided = [];
    let asking = false;
    if (m.runs.total >= 3 && m.totals.proposals === 0) {
      status = 'alert';
      /*
       * ZERO PROPOSTE È UN FATTO; "GLI OBIETTIVI SONO TROPPO STRETTI" È UNA DIAGNOSI.
       *
       * La diagnosi partiva comunque, e nel titolo del messaggio a Insights c'era già scritto
       * cosa fare: allargare gli obiettivi. Quando l'applicazione non si avvia, o quando le
       * iterazioni stanno fallendo in serie, zero proposte è la CONSEGUENZA di quel blocco, e
       * allargare gli obiettivi peggiora la situazione — manda gli agenti a toccare più superficie
       * su una base che non regge.
       *
       * L'allarme resta anche sotto un blocco, al contrario di Quality e Director qui sotto, e la
       * differenza è voluta: "tre run non hanno prodotto niente" non è la stessa cosa che "non
       * parte", è quanto budget di run il blocco sta bruciando — un fatto in più, non una copia.
       * Cambia la causa dichiarata, che è la riga che il planner legge, e cade la richiesta
       * sbagliata.
       */
      const aMonte = bootBlocker(this) || failureStreak(this);
      if (aMonte) {
        headline =
          `${m.runs.total} runs, zero proposals. ${aMonte.from} says why: “${short(aMonte.headline, 110)}” — ` +
          `the cause is upstream of velocity, not in the objectives.`;
        decided.push(`Not blaming the objectives while ${aMonte.from} reports a cause upstream.`);
      } else {
        // "Broke before finishing" and "finished with nothing to propose" look the same from here and
        // have opposite remedies. Insights reads the runs one by one; the count decides if it is news.
        const why = this.ask('Insights', 'why_no_output', { runs: m.runs.total }, { title: 'Why do the runs end without a proposal?' });
        asking = true;
        headline = why.reply
          ? `${m.runs.total} runs, zero proposals — ${why.reply.summary}.`
          : `${m.runs.total} runs, zero proposals — agents are exploring but never committing.`;
        if (why.reply) recommendations.push(why.reply.advice);
      }
    } else if (stats.avgRunSec > 600) {
      status = 'watching';
      headline = `Runs are slow (avg ${stats.avgRunSec}s) — the model is CPU-bound. ${m.totals.proposals} proposals so far.`;
      recommendations.push('A smaller model, or one that fits in the GPU, would shorten every run: see the Models page.');
    }
    if (!asking) this.withdraw('Insights', 'why_no_output');
    this.setBrief({ status, headline, stats, recommendations, decided });
  }
}

/* ─────────────────────────── Risk ─────────────────────────────────────── */
// Owns exposure: severity of what's queued, security findings, failed applies.
class RiskManager extends BaseManager {
  constructor() {
    super('Risk', { icon: 'lock', accent: 'rose', role: 'Severity & security exposure' });
    this.recentFindings = []; // security/safety findings from the deterministic gates
    this.gateVetoes = 0; // how many changes the security/safety gate blocked
    const recompute = debounced(() => this.analyze());
    for (const e of ['proposal.created', 'proposal.apply_failed', 'verify.finished', 'proposal.approved']) this.on(e, recompute);
    // The deterministic security/safety gate is the first line of defence — track what it
    // catches and blocked, and record blocked attacks/destruction as durable insights.
    this.on('iteration.finished', (e) => {
      // A vetoed run ends as a failure, and that event carries the verdict, not the list of findings.
      const vetoed = e?.failure?.code === 'security-veto';
      const f = vetoed
        ? [{ kind: 'security-veto', severity: 'critical', message: String(e.error || e.failure.explanation || '').replace(/^security veto — /, '') }]
        : e?.securityFindings || [];
      if (!f.length) return;
      this.recentFindings = [...f, ...this.recentFindings].slice(0, 12);
      if (vetoed) {
        this.gateVetoes++;
        this.did(`The gate blocked a change: ${short(f[0].message)}`);
        /*
         * Shared, not filed away. This was `remember(...)`, which writes to `manager:Quality` — a
         * scope `recall()` never reads for an agent, so the one fact worth knowing (the gate keeps
         * rejecting this kind of change) reached the Memory page and no decision. `shareFinding`
         * puts it where the planner, the implementer and the reviewer already look.
         */
        this.shareFinding('risk', 'The security gate blocked a change', f[0].message, { severity: 'critical' });
      }
      this.analyze();
    });
  }
  analyze() {
    const open = listProposals({ status: ['verified', 'failed', 'verifying'], limit: 200 });
    const sev = { critical: 0, high: 0, medium: 0, low: 0 };
    for (const p of open) sev[p.severity] = (sev[p.severity] || 0) + 1;
    const fromSecurity = open.filter((p) => p.agentId === 'security').length;
    const failedApplies = listProposals({ status: 'apply_failed', limit: 50 }).length;
    const stats = {
      ...sev, openSecurity: fromSecurity, failedApplies, openTotal: open.length,
      gateVetoes: this.gateVetoes, recentGateFindings: this.recentFindings.length,
    };

    let status = 'watching';
    let headline = `${open.length} open · ${sev.critical} critical, ${sev.high} high.`;
    if (sev.critical > 0) {
      status = 'alert';
      headline = `${sev.critical} CRITICAL proposal(s) awaiting review — triage these first.`;
    } else if (this.recentFindings.length) {
      status = 'watching';
      headline = `Security/safety gate active — blocked ${this.gateVetoes} unsafe change(s). Latest of ${this.recentFindings.length} finding(s): ${short(this.recentFindings[0].message)}`;
    } else if (sev.high >= 3) {
      status = 'watching';
      headline = `${sev.high} high-severity proposals queued — review load is building.`;
    } else if (open.length === 0) {
      status = 'idle';
      headline = 'No open proposals. The security/safety gate is guarding every change.';
    }
    if (this.changed('critical_open', sev.critical)) {
      this.broadcast('alert', { reason: 'critical_open', count: sev.critical }, {
        severity: 'critical',
        title: `${sev.critical} critical proposal(s) need review`,
      });
    }
    const recommendations = [];
    if (sev.critical > 0) recommendations.push(`Review the ${sev.critical} critical proposal(s).`);
    if (failedApplies > 0) recommendations.push(`${failedApplies} approved change(s) failed to apply — likely a moved base commit; re-verify them.`);
    this.setBrief({ status, headline, stats, recommendations, gateFindings: this.recentFindings, gateVetoes: this.gateVetoes, summary: this.gateVetoes ? `The gate has blocked ${this.gateVetoes} secret/destructive/weakening change(s).` : '' });
  }
}

/* ─────────────────────────── Insights ─────────────────────────────────── */
// Owns intelligence: which agents are effective, where proposals cluster.
class InsightsManager extends BaseManager {
  constructor() {
    super('Insights', { icon: 'bulb', accent: 'sky', role: 'Effectiveness & focus' });
    this.answers.agents_failing_verification = () => {
      const agents = this.failingVerification();
      return agents.length ? { agents, summary: `verification failures concentrate in ${agents.map((a) => `${a.agent} (${a.failed})`).join(', ')}` } : null;
    };
    this.answers.why_no_output = () => this.whyNoOutput();
    const recompute = debounced(() => this.analyze());
    for (const e of ['proposal.created', 'proposal.approved', 'proposal.rejected', 'agent.finished', 'manager.message']) this.on(e, recompute);
  }

  /** The agents behind the proposals that failed verification, worst first. */
  failingVerification(proposals = listProposals({ limit: 300 })) {
    const byAgent = {};
    for (const p of proposals) if (p.status === 'failed' && p.agentId) byAgent[p.agentId] = (byAgent[p.agentId] || 0) + 1;
    return Object.entries(byAgent).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([agent, failed]) => ({ agent, failed }));
  }

  /** What the last runs have in common when none of them proposed anything. */
  whyNoOutput() {
    const runs = listRuns(20).filter((r) => r.status !== 'running');
    if (!runs.length) return null;
    const broken = runs.filter((r) => r.status === 'error');
    if (broken.length * 2 >= runs.length) {
      const causes = {};
      for (const r of broken) { const c = short(r.error || 'no reason recorded', 80); causes[c] = (causes[c] || 0) + 1; }
      const [cause, times] = Object.entries(causes).sort((a, b) => b[1] - a[1])[0];
      return {
        broken: broken.length, runs: runs.length, cause,
        summary: `${broken.length} of the last ${runs.length} broke before finishing, ${times} with “${cause}”`,
        advice: 'Fix what stops the runs first: changing the objectives would not help.',
      };
    }
    return {
      broken: broken.length, runs: runs.length, cause: null,
      summary: `${runs.length - broken.length} of the last ${runs.length} finished normally and found nothing to propose`,
      advice: 'The agents work but propose nothing: widen their objectives, or the files they may look at, on the Fleet page.',
    };
  }

  analyze() {
    const m = computeMetrics();
    const ranked = [...m.byAgent]
      .map((a) => ({
        ...a,
        decided: a.applied + a.rejected,
        effectiveness: a.applied + a.rejected ? Math.round((a.applied / (a.applied + a.rejected)) * 100) : null,
      }))
      .sort((a, b) => (b.effectiveness ?? -1) - (a.effectiveness ?? -1));

    const best = ranked.find((a) => a.effectiveness !== null);
    const worst = [...ranked].reverse().find((a) => a.effectiveness !== null && a.decided >= 2);

    // Hot files: which paths attract the most proposals.
    const all = listProposals({ limit: 300 });
    const fileHits = {};
    for (const p of all) for (const f of p.paths) fileHits[f] = (fileHits[f] || 0) + 1;
    const hotFiles = Object.entries(fileHits)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([path, n]) => ({ path, n }));

    const stats = {
      bestAgent: best ? { id: best.agentId, effectiveness: best.effectiveness } : null,
      worstAgent: worst ? { id: worst.agentId, effectiveness: worst.effectiveness } : null,
      hotFiles,
      ranked: ranked.map((a) => ({ id: a.agentId, proposals: a.proposals, applied: a.applied, effectiveness: a.effectiveness })),
    };
    const recommendations = [];
    // Letto una volta per passata e usato due volte sotto. Gli altri manager lo leggono dentro il
    // ramo che serve; qui serve in due punti distanti, e una SELECT su tredici righe non si nota
    // accanto al `computeMetrics()` e alle trecento proposte già caricate qui sopra.
    const blocco = bootBlocker(this);

    if (worst && worst.effectiveness < 20) {
      if (blocco) {
        /*
         * NON SI SPEGNE UN AGENTE SUI NUMERI RACCOLTI MENTRE LA BASE ERA ROTTA.
         *
         * "refine its objective or disable it" era la raccomandazione, e la calcolava sul tasso di
         * proposte respinte senza sapere in che stato fosse il sistema che le respingeva. Mentre
         * l'applicazione non si avvia ogni agente perde, e "quasi sempre respinto" non distingue
         * uno specialista debole da uno che ha lavorato su un albero che non partiva. È il tipo di
         * errore che non si corregge da sé: un agente disabilitato resta disabilitato, e la
         * decisione sarebbe stata presa su un dato temporaneo.
         */
        recommendations.push(
          `${worst.agentId} lands almost nothing (${worst.effectiveness}%), but ${blocco.from} reports the application does not start — ` +
            `these rankings are confounded until startup is fixed. Not a reason to disable anything yet.`,
        );
      } else {
        recommendations.push(`The ${worst.agentId} agent's proposals are almost always rejected — refine its objective or disable it.`);
      }
    }
    if (hotFiles[0]?.n >= 3)
      recommendations.push(`${hotFiles[0].path} attracts the most proposals — it may be a genuine hotspot worth a focused pass.`);

    // The counts behind every choice of model, by kind of work: a verdict nobody can check is an oracle.
    const ledger = modelOutcomeLedger({ limit: 40 }).filter((s) => s.decided >= 4);
    stats.models = ledger.slice(0, 8).map((s) => ({ model: s.model, role: s.role, genre: s.genre, landed: s.landed, decided: s.decided }));
    const weakest = [...ledger].sort((a, b) => b.failed / b.decided - a.failed / a.decided)[0];
    if (weakest && weakest.failed * 2 >= weakest.decided)
      recommendations.push(`${weakest.model} failed ${weakest.failed} of ${weakest.decided} “${weakest.genre === '*' ? weakest.role : weakest.genre}” tasks — a stronger model for that kind of work would pay off.`);

    let status = 'watching';
    let headline = best
      ? `${best.agentId} is most effective (${best.effectiveness}% landed). ${hotFiles.length} hotspot file(s) identified.`
      : 'Gathering data — no decided proposals yet to rank agents by.';

    /*
     * RISPONDERE A CHI HA CHIESTO.
     *
     * Questo manager era iscritto a `manager.message` e usava l'evento come campanello: richiamava
     * questa analisi senza mai aprire il payload. Quality gli chiede, per nome, "quali agenti
     * falliscono la verifica" — una domanda a cui questo è l'unico manager che può rispondere,
     * perché è l'unico che tiene la vista per agente — e la risposta era la stessa classifica di
     * sempre, calcolata come se nessuno avesse chiesto niente.
     *
     * La domanda è sui FALLIMENTI DI VERIFICA, che non sono le proposte respinte: `byAgent` porta
     * `applied`/`rejected`, non `failed`. Il conto si fa sulle proposte già in memoria qui sopra.
     */
    if (this.requestFrom('Quality', 'agents_failing_verification')) {
      const falliscono = this.failingVerification(all);
      if (falliscono.length) {
        stats.failingVerification = falliscono.map((a) => `${a.agent} ${a.failed}`).join(', ');
        headline = `Verification failures concentrate in ${falliscono.map((a) => `${a.agent} (${a.failed})`).join(', ')} — answering Quality.`;
        recommendations.unshift(`${falliscono[0].agent} accounts for ${falliscono[0].failed} failed verification(s): narrow that objective before touching the others.`);
        /*
         * `alert` e non `watching`, di proposito: `managerConcerns()` passa al planner i soli
         * brief in allarme, quindi una risposta che resta in `watching` non raggiunge nessuna
         * decisione — è il difetto che questa modifica chiude, non uno da ripetere. La classe base
         * la condivide una volta sola, sulla transizione e solo se il titolo è cambiato.
         *
         * Tranne che sotto un blocco a monte: lì il conto per agente è confuso esattamente come la
         * classifica qui sopra, quindi la risposta si dà — resta sulla dashboard, dove serve a chi
         * guarda — ma non si promuove a riga di prompt.
         */
        if (!blocco) status = 'alert';
      }
    }

    this.setBrief({
      status, headline, stats, recommendations,
      decided: blocco ? [`Not ranking the agents while ${blocco.from} reports that the application does not start.`] : [],
    });
  }
}

/* ─────────────────────────── Operations (active) ──────────────────────── */
// Owns runtime health. The only manager permitted to act: it can pause the loop
// when the fleet is unhealthy, and always records why.
class OperationsManager extends BaseManager {
  constructor() {
    super('Operations', { icon: 'sliders', accent: 'violet', role: 'Runtime health & control' });
    this.failedRuns = 0;
    this.failedPasses = 0; // one-off agent passes: a good one ends their streak, not that of the runs
    this.standingBy = null; // why the loop, although on, is not starting anything
    this.alerted = false; // have we already broadcast the current failure streak?
    this.on('agent.error', (e) => {
      if (stoppedOnPurpose(e) || e.willRetry) return;
      this.failedPasses++;
      this.analyze();
    });
    this.on('agent.finished', (e) => {
      if (e.status === 'done') this.failedPasses = 0;
    });
    this.on('iteration.started', () => { this.standingBy = null; });
    this.on('iteration.finished', (e) => {
      if (e?.failure && !stoppedOnPurpose(e)) this.failedRuns++;
      else if (e?.status === 'committed') this.failedRuns = 0;
      this.analyze();
    });
    this.on('control.tick', (e) => {
      if (e.skipped === 'daily_cap') this.standingBy = `the limit of ${e.maxPerDay} run(s) a day is reached, so nothing starts until midnight`;
      else if (e.skipped === 'not_leader') this.standingBy = `another ISL process is driving it (${e.leader})`;
      this.analyze();
    });
    this.on('control.loop', () => {
      this.alerted = false;
      this.standingBy = null;
      this.analyze();
    });
  }
  get errorStreak() {
    return this.failedRuns + this.failedPasses;
  }
  analyze() {
    const s = controller.state();
    const stats = {
      loopRunning: s.looping,
      iterating: s.running,
      pending: s.fleet.pending,
      maxPending: s.fleet.maxPending,
      errorStreak: this.errorStreak,
      backpressure: s.fleet.pending >= s.fleet.maxPending,
      parallel: s.parallel.maxTasks,
      llmQueued: s.parallel.llmQueued,
      restartable: s.restartable.length,
    };
    let status = s.looping ? 'watching' : 'idle';
    let headline = s.looping
      ? `Loop running · ${s.parallel.maxTasks} task(s) in parallel · ${s.fleet.pending}/${s.fleet.maxPending} pending review.`
      : 'Loop stopped.';
    if (s.looping && this.standingBy) headline = `Loop on, but ${this.standingBy}.`;
    const decided = [];
    let why = null;

    // Repeated failures raise a loud ALERT but never stop the loop: an autonomous
    // control plane must keep running until an operator explicitly stops it. Pausing
    // itself was the "everything froze for no reason" behaviour — the loop would halt
    // on a streak (often a transient one) and sit idle until someone noticed. Now it
    // keeps going, surfaces the problem, and — since Reliability learns from every
    // failure — tends to climb back out on its own.
    if (this.errorStreak >= 3 && s.looping) {
      status = 'alert';
      headline = `${this.errorStreak} failures in a row — the loop is STILL running and will keep trying. Investigate if it persists.`;
      decided.push('The loop keeps running: only you stop it.');
      why = this.ask('Reliability', 'what_is_failing', { streak: this.errorStreak }, { title: 'What keeps failing?', severity: 'error' });
      if (why.reply) headline = `${this.errorStreak} failures in a row, the loop is still running. ${why.reply.summary}.`;
      if (!this.alerted) {
        this.alerted = true;
        this.send('broadcast', 'decision', { action: 'error_streak', reason: 'error_streak', streak: this.errorStreak }, {
          severity: 'error',
          title: 'Operations: repeated failures (loop kept running)',
        });
        this.log.error(`${this.errorStreak} consecutive failures — alerting, but the loop keeps running (never auto-pauses)`);
      }
    } else if (stats.backpressure) {
      status = 'alert';
      headline = `Backpressure: ${s.fleet.pending} proposals awaiting review (cap ${s.fleet.maxPending}). The loop keeps producing (it commits to the work branch).`;
    }
    if (this.errorStreak < 3) this.alerted = false;
    if (!why) this.withdraw('Reliability', 'what_is_failing');

    const recommendations = [];
    if (this.errorStreak >= 3) recommendations.push(why?.reply?.advice || 'Repeated failures: look at the last runs and at the logs.');
    if (stats.backpressure) recommendations.push('Review or clear the pending queue when you can — the loop is not blocked by it.');
    if (stats.restartable > 0)
      recommendations.push(`${stats.restartable} failed run(s) can be restarted from the changes they already made.`);
    this.setBrief({ status, headline, stats, recommendations, decided });
  }
}

/* ─────────────────────────── Services (active) ─────────────────────────── */
// Owns the seams between the microservices. This is the manager the system was
// missing: nothing else was watching whether the services a project is split into
// actually work TOGETHER — which is where a distributed system really fails.
class ServicesManager extends BaseManager {
  constructor() {
    super('Services', { icon: 'link', accent: 'cyan', role: 'Microservice integration & contracts' });
    this.inv = null;
    this.lastSeeded = 0;
    const recompute = debounced(() => this.analyze(), 800);
    for (const e of ['iteration.finished', 'proposal.applied', 'deploy.promoted', 'control.loop']) this.on(e, recompute);
  }

  analyze() {
    let inv;
    try {
      inv = inventoryServices();
    } catch (err) {
      this.setBrief({ status: 'idle', headline: `Could not scan services/: ${err.message}`, stats: {} });
      return;
    }
    this.inv = inv;
    const { totals, health, services } = inv;
    if (!totals.services) {
      this.changed('unsafe_retry', null);
      this.setBrief({ status: 'idle', headline: 'This project is not split into services, so there are no seams to watch.', stats: { services: 0 } });
      return;
    }

    const implemented = services.filter((s) => s.state === 'implemented');
    const scaffolds = services.filter((s) => s.state !== 'implemented');
    const scored = implemented.filter((s) => s.health != null); // the others are in a language nobody could check
    const worst = [...scored].sort((a, b) => a.health - b.health)[0];

    const stats = {
      services: totals.services,
      implemented: totals.implemented,
      scaffolds: totals.scaffolds,
      health,
      critical: totals.critical,
      high: totals.high,
      noTimeout: totals.noTimeout,
      unsafeRetry: totals.unsafeRetry,
      weakest: worst ? { name: worst.name, health: worst.health } : null,
      graph: services.map((s) => ({ name: s.name, dependsOn: s.dependsOn, health: s.health, state: s.state })),
    };

    let status = 'watching';
    let headline = health == null
      ? `${totals.services} services. ISL cannot check how they call each other: it does not know their language well enough.`
      : `${totals.services} services · integration health ${health}/100 · ${totals.findings} finding(s).`;
    const recommendations = [];
    if (this.changed('unsafe_retry', totals.unsafeRetry)) {
      this.broadcast('alert', { reason: 'unsafe_retry', count: totals.unsafeRetry }, {
        severity: 'critical',
        title: 'Retry around an operation that is not safe to repeat',
      });
    }

    // The loudest fact first: services that exist on paper and nowhere else.
    if (scaffolds.length) {
      status = 'alert';
      headline =
        `${scaffolds.length} of ${totals.services} services are EMPTY — ` +
        `${scaffolds.map((s) => s.name).join(', ')}: a directory, and no source code at all.`;
      recommendations.push(
        `${scaffolds.map((s) => s.name).join(', ')}: declared and not built. Implement them, or give what they were meant for ` +
          `to the code that does it today and delete the directories.`,
      );
    } else if (totals.unsafeRetry > 0) {
      status = 'alert';
      headline = `${totals.unsafeRetry} retry loop(s) sit on operations that are not safe to repeat — a retry can do the same thing twice.`;
      recommendations.push('Give those operations an idempotency key, or stop retrying them.');
    } else if (totals.noTimeout >= 3) {
      status = 'alert';
      headline = `${totals.noTimeout} cross-service call(s) have no timeout — one hung dependency can take the whole request down.`;
    } else if (worst && worst.health < 60) {
      status = 'watching';
      headline = `${worst.name} is the weakest seam (${worst.health}/100). ${totals.findings} integration finding(s) overall.`;
    } else if (totals.findings === 0 && scored.length) {
      status = 'idle';
      headline = scored.length < implemented.length
        ? `No integration defects in the ${scored.length} of ${implemented.length} services ISL can check.`
        : `${totals.implemented} implemented service(s), no integration defects detected.`;
    }

    // Active: feed the worst seams into the backlog so the planner actually fixes
    // them, rather than leaving them as an observation nobody acts on. Throttled —
    // we are seeding a backlog, not spamming it.
    if ((totals.critical || totals.high) && Date.now() - this.lastSeeded > 30 * 60_000) {
      this.lastSeeded = Date.now();
      let seeded = 0;
      for (const seed of integrationBacklog(3)) {
        try {
          addFeature({ ...seed, source: 'services-manager' });
          seeded++;
        } catch {
          /* already queued */
        }
      }
      if (seeded) {
        status = 'acting';
        this.did(`Queued ${seeded} integration fix(es) in the backlog.`);
        this.log.info(`seeded ${seeded} integration fix(es) into the backlog`);
        this.send('Implementation', 'report', { seeded, reason: 'integration_debt' }, {
          severity: 'warn',
          title: `Services queued ${seeded} integration fix(es)`,
        });
      }
    }

    if (totals.noTimeout) recommendations.push(`${totals.noTimeout} outbound call(s) need an explicit timeout and a defined failure path.`);
    if (worst && worst.health < 60) recommendations.push(`Give ${worst.name} a focused pass — it is the weakest seam in the mesh.`);
    this.setBrief({ status, headline, stats, recommendations });
  }
}

/* ─────────────────────────── Workbench (active) ────────────────────────── */
// Owns the question no test answers: does the application still RUN? It watches
// the boot verdict of every iteration and the state of the local runtime.
class WorkbenchManager extends BaseManager {
  constructor() {
    super('Workbench', { icon: 'wrench', accent: 'orange', role: 'Local execution & boot health' });
    this.lastBoot = null;
    this.bootFailures = 0;
    this.healed = 0;
    this.justHealed = false; // the start check of the CURRENT run was repaired
    this.on('workbench.finished', (e) => {
      this.lastBoot = e;
      this.justHealed = false;
      if (!e?.ok) this.bootFailures++;
      this.analyze();
    });
    this.on('workbench.healed', (e) => {
      this.healed++;
      this.justHealed = true;
      this.did(`Repaired the start of the app in run #${e.iterationId}, with ${e.fixes} fix(es).`);
      this.analyze();
    });
    this.on('iteration.started', () => { this.justHealed = false; });
    this.on('iteration.finished', () => this.analyze());
  }

  analyze() {
    const iters = listIterations(20);
    const scored = iters.filter((i) => i.scores.workbench != null);
    const avgBoot = scored.length ? Math.round(scored.reduce((a, b) => a + b.scores.workbench, 0) / scored.length) : null;
    const brokeBoot = iters.filter((i) => i.scores.workbench != null && i.scores.workbench < 100).length;

    const stats = {
      lastBootOk: this.lastBoot?.checked ? !!this.lastBoot.ok : null,
      lastBootChecked: this.lastBoot ? !!this.lastBoot.checked : null, // false: there was nothing to start
      lastBootScore: this.lastBoot?.score ?? null,
      avgBootScore: avgBoot,
      bootFailures: this.bootFailures,
      autoHealed: this.healed,
      iterationsThatBrokeBoot: brokeBoot,
    };

    let status = 'watching';
    const average = avgBoot != null ? ` Boot health ${avgBoot}/100 across recent iterations.` : '';
    // Its own summary, not "the app boots": the check also passes when there was nothing to start.
    let headline = this.lastBoot && !this.lastBoot.checked
      ? this.lastBoot.summary
      : this.lastBoot
      ? this.lastBoot.ok
        ? `Last start check passed. ${this.lastBoot.summary || ''}${average}`
        : `The app does NOT boot — ${this.lastBoot.summary}`
      : scored.length
        ? `Last start check: ${scored[0].scores.workbench}/100, in run #${scored[0].id}.${average}`
        : 'No iteration has been booted yet.';

    if (this.lastBoot && !this.lastBoot.ok) {
      status = 'alert';
      /*
       * The single most useful thing any manager knows, and it used to reach only its peers. The
       * app not starting changes what every agent should do next: it is not the moment to refactor
       * a helper, and a reviewer grading an unrelated diff should know the build underneath it is
       * broken. Shared into memory as well, for as long as it is true.
       */
      if (this.changed('boot', this.lastBoot.summary || 'failed'))
        this.shareFinding('blocker', 'The application does not start', this.lastBoot.summary, { severity: 'critical', lasting: false });
    } else if (this.justHealed) {
      status = 'acting';
      headline = `The app boots. The workbench agent repaired ${this.healed} boot failure(s) that would otherwise have shipped.`;
    } else if (!this.lastBoot) {
      status = 'idle';
    }
    if (this.lastBoot?.ok) this.changed('boot', null);

    const recommendations = [];
    if (brokeBoot >= 2)
      recommendations.push(`${brokeBoot} recent iteration(s) broke startup — the model is producing changes that pass tests but do not run.`);
    this.setBrief({ status, headline, stats, recommendations, quiet: true });
  }
}

/* ─────────────────────────── bootstrap ────────────────────────────────── */

/* ─────────────────────────── Implementation (active) ─────────────────────── */
// Owns the iteration pipeline: which phase is live, how iterations are landing,
// and the state of the backlog the engine draws from.
class ImplementationManager extends BaseManager {
  constructor() {
    super('Implementation', { icon: 'branch', accent: 'teal', role: 'Iteration pipeline & backlog flow' });
    this.phase = null;
    this.on('iteration.started', () => {
      this.phase = 'catalog';
      this.analyze();
    });
    this.on('iteration.phase', (e) => {
      if (e?.status === 'running') this.phase = e.phase;
      this.analyze();
    });
    this.on('iteration.finished', () => {
      this.phase = null;
      this.analyze();
    });
    this.on('control.loop', () => this.analyze());
  }
  analyze() {
    const ctrl = controller.state();
    const fn = countFunctionsByStatus();
    const feat = countFeaturesByStatus();
    const iters = listIterations(20);
    const committed = iters.filter((i) => i.status === 'committed' && !i.rolledBack).length;
    const restartable = listRestartable(10);
    const savedMs = iters.reduce((a, i) => a + (i.parallelSavedMs || 0), 0);

    const stats = {
      loopRunning: ctrl.looping,
      iterating: ctrl.running,
      phase: this.phase || '—',
      today: ctrl.todayCount,
      committed,
      backlogFeatures: feat.pending,
      hotspots: fn.pending,
      improved: fn.improved,
      parallel: ctrl.parallel.maxTasks,
      batch: `${ctrl.batch.improvements} impr + ${ctrl.batch.features} feat`,
      restartable: restartable.length,
      timeSavedMin: Math.round(savedMs / 60000),
    };
    let status = ctrl.running ? 'acting' : ctrl.looping ? 'watching' : 'idle';
    let headline = ctrl.running
      ? `Iteration in progress — phase: ${this.phase || 'starting'}. ${ctrl.parallel.maxTasks} task(s) running in parallel.`
      : ctrl.looping
        ? `Loop armed (${ctrl.todayCount}/${ctrl.maxPerDay} today). ${committed} iteration(s) committed.`
        : `Loop idle. ${feat.pending} features + ${fn.pending} hotspots waiting.`;

    const recommendations = [];
    const decided = [];
    if (feat.pending === 0 && fn.pending === 0 && ctrl.looping)
      recommendations.push('Backlog is empty — the Surveyor will refill it from a codebase analysis on the next due run, or press “survey” in the Backlog tab.');
    if (restartable.length)
      recommendations.push(`${restartable.length} failed run(s) are restartable from the changes they already produced.`);
    // Decision-network intelligence: surface who ships where, and reroute away from a
    // pairing that keeps failing (this is what the planner already does automatically).
    const net = this.decisions();
    if (net.weak?.length) {
      const w = net.weak[0];
      decided.push(`Work on ${w.area} goes to other agents before ${w.agent}, which lands only ${Math.round(w.landRate * 100)}% of it (${w.landed} of ${w.attempts}).`);
      stats.weakestPairing = `${w.agent}/${w.area} ${Math.round(w.landRate * 100)}%`;
    }
    if (net.strong?.length) stats.strongestPairing = `${net.strong[0].agent}/${net.strong[0].area} ${Math.round(net.strong[0].landRate * 100)}%`;
    this.setBrief({ status, headline, stats, recommendations, decided });
  }
}

/* ─────────────────────────── Director (active) ────────────────────────── */
// The orchestration lead. Unlike the observers, it decides what the fleet should
// work on NEXT: it identifies the single most critical task in the system and,
// when the loop is running, actively dispatches the right agent to it.
class DirectorManager extends BaseManager {
  constructor() {
    super('Director', { icon: 'compass', accent: 'sky', role: 'Critical task & dispatch' });
    this.lastDispatch = 0;
    const recompute = debounced(() => this.analyze(), 600);
    for (const e of ['proposal.created', 'verify.finished', 'agent.finished', 'iteration.finished', 'proposal.rejected', 'proposal.applied']) {
      this.on(e, recompute);
    }
  }

  /** The single most critical piece of work right now, with who should own it. */
  critical() {
    // 1. An unreviewed critical/high proposal is the most urgent thing.
    const open = listProposals({ status: ['verified', 'failed', 'verifying'], limit: 200 });
    const bySev = { critical: [], high: [], medium: [], low: [] };
    for (const p of open) (bySev[p.severity] || bySev.low).push(p);
    if (bySev.critical.length) return { kind: 'review', headline: `Review the ${bySev.critical.length} CRITICAL proposal(s) awaiting you`, owner: null, criticality: 'critical' };
    if (bySev.high.length >= 3) return { kind: 'review', headline: `${bySev.high.length} high-severity proposals need review`, owner: null, criticality: 'high' };

    /*
     * 1b. UN BLOCCO A MONTE BATTE QUALUNQUE MIGLIORAMENTO.
     *
     * Questo è il solo manager che AGISCE da qui: poche righe sotto, `controller.runAgent(owner)`
     * manda davvero uno specialista a lavorare. E ci mandava chiunque, anche quando Workbench
     * stava segnalando che l'applicazione non si avvia: "rinforza la superficie security" su un
     * albero che non parte produce un diff che non si può nemmeno verificare — un worktree nuovo,
     * una chiamata al modello, e un risultato buttato — e il rischio vero è che quel diff venga
     * giudicato sui fallimenti del blocco invece che sul proprio merito.
     *
     * Le due diramazioni sopra restituiscono già `owner: null`, quindi non dispacciano: ciò che
     * questo controllo deve precedere è il passo 2, il dispatch speculativo. `owner: null` qui non
     * è un dettaglio di forma, è esattamente ciò che impedisce la partenza.
     *
     * Non dispaccia nessuno a riparare il boot perché non serve: l'agente workbench ripara già da
     * sé (Workbench conta le riparazioni in `healed`). Il valore è non aggiungere lavoro al blocco.
     */
    const blocco = bootBlocker(this);
    if (blocco) {
      return {
        kind: 'unblock',
        headline: `Get the application starting again — ${short(blocco.detail || blocco.headline, 90)}`,
        owner: null,
        criticality: 'critical',
      };
    }

    // 2. Otherwise the critical task is to strengthen the weakest domain.
    const m = computeMetrics();
    const on = new Set(listAgents().filter((a) => a.enabled).map((a) => a.id)); // an agent switched off stays off
    if (!on.size) return { kind: 'staff', headline: 'Switch on at least one agent', owner: null, criticality: 'medium' };
    const ranked = m.byAgent
      .filter((a) => on.has(a.agentId))
      .map((a) => ({ id: a.agentId, decided: a.applied + a.rejected, eff: a.applied + a.rejected ? a.applied / (a.applied + a.rejected) : null, proposals: a.proposals }))
      .filter((a) => a.id);
    // Security always matters; then whichever domain has produced the least.
    const leastCovered = [...ranked].sort((a, b) => a.proposals - b.proposals)[0];
    const owner = leastCovered?.proposals === 0 || !on.has('security') ? leastCovered.id : 'security';
    return { kind: 'improve', headline: `Strengthen the ${owner} surface next`, owner, criticality: 'medium' };
  }

  analyze() {
    const crit = this.critical();
    const s = controller.state();
    const stats = {
      criticalTask: crit.headline,
      owner: crit.owner || 'you',
      criticality: crit.criticality,
      loopRunning: s.looping,
      iterating: s.running,
    };

    let status = crit.criticality === 'critical' ? 'alert' : 'watching';
    let headline = `Critical task: ${crit.headline}.`;
    const recommendations = [];
    const decided = [];
    const needs = [];

    /*
     * Il blocco è critico, ma l'allarme non è di questo manager: è già di Workbench. `setBrief`
     * condivide ogni allarme NUOVO in memoria condivisa, e la memoria condivisa finisce nei prompt
     * degli agenti, dove le righe sono contate: due righe che dicono "l'applicazione non parte"
     * costano una riga a chi legge e non aggiungono niente. La criticità resta negli `stats`, dove
     * la dashboard la mostra.
     */
    if (crit.kind === 'unblock') {
      status = 'watching';
      decided.push('Nothing is being dispatched while the application does not start: a change built on a tree that does not run cannot be verified.');
      needs.push({ who: 'Workbench', what: 'The application starting again.' });
    }

    // Active dispatch: when the loop is idle and the critical task is a review pass a
    // specific specialist owns, send that specialist in — throttled so we never thrash.
    const canDispatch = s.looping && !s.running && crit.owner;
    if (canDispatch && Date.now() - this.lastDispatch > 60_000) {
      this.lastDispatch = Date.now();
      status = 'acting';
      headline = `Dispatching ${crit.owner}: ${crit.headline}.`;
      try {
        controller.runAgent(crit.owner);
        this.did(`Sent ${crit.owner} to work: ${crit.headline}.`);
        this.send('broadcast', 'decision', { action: 'dispatch', agent: crit.owner, reason: crit.headline }, { severity: 'info', title: `Director dispatched ${crit.owner}` });
        this.log.info(`dispatched ${crit.owner} for the critical task: ${crit.headline}`);
      } catch {
        /* agent busy/unknown — skip */
      }
    }
    if (crit.kind === 'review') recommendations.push('The critical task is yours: review the queued proposals.');
    if (crit.kind === 'staff') recommendations.push('Every agent is switched off, so there is nobody to send. Switch one on from the Fleet page.');
    this.setBrief({ status, headline, stats, recommendations, decided, needs: [...recommendations, ...needs] });
  }
}

let managers = null;
let priming = null;
let watching = null; // the project the running managers are about

/**
 * Everything a manager remembers (streaks, last boot, inbox, questions) is about ONE project. Without
 * new ones, the project just opened would inherit the alarms of the previous one, and have them written
 * in its memory. Opening the same project again is not a reason to forget.
 */
function onProjectActivated({ projectId, repoRoot }) {
  const key = `${projectId}|${repoRoot}`;
  if (!managers || key === watching) return;
  watching = key;
  try {
    managers.all.forEach((m) => m.stop());
    hire();
  } catch (err) {
    log.error('managers', `could not restart on the new project: ${err.message}`);
  }
}

export function startManagers() {
  if (managers) return managers;
  managers = {};
  hire();
  bus.on('project.activated', onProjectActivated);
  return managers;
}

/** Fill `managers` in place: the server keeps a reference to that object across projects. */
function hire() {
  const all = [
    new DirectorManager(),
    new QualityManager(),
    new ThroughputManager(),
    new ImplementationManager(),
    new ServicesManager(),
    new WorkbenchManager(),
    new ContextManager(),
    new ReliabilityManager(),
    new ComplianceManager(),
    new DeploymentManager(),
    new RiskManager(),
    new InsightsManager(),
    new OperationsManager(),
  ];
  const names = all.map((m) => m.name);
  for (const m of all) {
    m.setPeers(names);
    m.start();
  }
  // Prime each brief once so the dashboard has content immediately.
  clearTimeout(priming);
  priming = setTimeout(() => all.forEach((m) => m.analyze?.()), 300);

  Object.assign(managers, { all, names, byName: Object.fromEntries(all.map((m) => [m.name, m])) });
}

export function stopManagers() {
  bus.off('project.activated', onProjectActivated);
  clearTimeout(priming);
  managers?.all.forEach((m) => m.stop());
  managers = null;
  watching = null;
}

/** Enable/disable a manager by name (used by Reliability to fix a misbehaving one). */
export function setManagerEnabled(name, on) {
  const m = managers?.byName?.[name];
  if (!m) return null;
  return { name, enabled: m.setEnabled(on) };
}
