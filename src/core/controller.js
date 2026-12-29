import { iteration as cfg, autonomy } from '../config.js';
import { emit, bus } from '../bus.js';
import { insideARun, log, whichRun } from '../logger.js';
import { getSetting, setSetting, countPending } from '../db.js';
import { countTodayIterations, getKpi, notify, setKpi, listRestartable, listSalvageable } from '../db_iteration.js';
import { refuseOverBudget, runIteration, restartIteration } from '../iteration/engine.js';
import { orchestrator } from '../orchestrator.js';
import { llmGate } from './semaphore.js';
import { BudgetReached } from './costMeter.js';
import { asNobody, asPerson, whoAsks } from './whoAsks.js';
import { headToShow } from '../sandbox/worktree.js';
import { acquireLeadership, releaseLeadership, leadershipStatus, queueStats, WORKER_ID } from './workQueue.js';

/** The role that owns the iteration loop. Exactly one process may hold it. */
const LOOP_ROLE = 'iteration-loop';
// A dead leader costs at most this long before a successor takes over — an acceptable pause, where a split-brain loop
// is not. A run lasts longer than this (an hour and a half was measured), so the role is renewed while it works.
const LEADER_TTL_MS = 15 * 60_000;
const RENEW_MS = LEADER_TTL_MS / 5;
// How long a run that was told to stop may take to do it: a suite of tests or a program has to be let go first.
const TIME_TO_STOP_MS = Math.max(1, Number(process.env.ISL_TIME_TO_STOP_MIN) || 6) * 60_000;
/** The runs a person asked to start again, kept so that a restart of the server does not forget them. */
const WAITING = 'control.waitingRestarts';

/**
 * The single control plane.
 *
 * There used to be two loops. The orchestrator ran a fleet of proposal agents on
 * one timer; the iteration controller ran a nine-phase pipeline on another. They
 * competed for the same GPU, produced two different kinds of output, and gave the
 * operator two switches that each looked like "the" switch — with no way to reason
 * about what the system was actually doing.
 *
 * There is now one loop and one switch. The iteration pipeline is the system: it
 * plans a batch, routes each task to the specialist who should write it, runs the
 * independent ones in parallel, boots the app to prove it still works, and commits.
 * The old proposal agents did not disappear — they became the personas the
 * implementer wears (see iteration/implementer.js), and they can still be run
 * one-off, on demand, when you want a review pass rather than a change.
 */
/** Why a run was cut short: nothing moved for too long. */
class Stalled extends Error {
  name = 'Stalled';
}

class UnifiedController {
  constructor() {
    this.timer = null;
    this.running = false; // an iteration is executing right now
    this.abort = null;
    this.current = null; // iterationId
    this.lastResult = null;
    this.stuck = null; // a run that was told to stop and did not
    this.onStuck = null; // how to start the server again, when somebody will put it back on (see server.js)
    this.waiting = []; // runs that start again one after the other: see restartMany
    this.emptying = false;
    this.askedBy = null; // whose run this is: the loop is nobody's
    this.wantedBy = new Map(); // the same, for the ones that wait
    this.tickSoon = false; // the loop was started again while a run was still ending
    // The limit on spending can be reached half-way through a run, and a run can use more than all the ones before it.
    bus.on('event', (evt) => {
      if (evt?.type !== 'budget.reached' || !this.abort || this.abort.signal.aborted) return;
      if (evt.forUser && evt.forUser !== this.askedBy) return; // somebody used up their own: this run is not theirs
      log.warn('control', `stopping iteration #${this.current}: ${evt.reason}`);
      this.abort.abort(new BudgetReached(evt.reason));
    });
  }

  /* -------------------------------- settings ------------------------------- */

  get intervalSeconds() {
    return getSetting('iterationIntervalSeconds', cfg.intervalSeconds);
  }
  get looping() {
    return this.timer !== null;
  }
  get maxParallel() {
    return Math.max(1, Math.round(getKpi().max_parallel_tasks ?? 2));
  }
  get maxPending() {
    return getSetting('maxPendingProposals', autonomy.maxPendingProposals);
  }

  state() {
    const kpi = getKpi();
    const fleet = orchestrator.state();
    return {
      looping: this.looping,
      running: this.running,
      current: this.current,
      stuck: this.stuck,
      waiting: [...this.waiting],
      intervalSeconds: this.intervalSeconds,
      workBranch: cfg.workBranch,
      todayCount: countTodayIterations(),
      maxPerDay: cfg.maxPerDay,
      headCommit: headToShow().slice(0, 8),

      // Who is actually driving. With one server this is always this process; it stops being
      // rhetorical the moment a second one exists.
      worker: WORKER_ID,
      leadership: leadershipStatus(LOOP_ROLE),
      queue: queueStats(),

      // Parallelism, surfaced so the operator can see and tune what it costs.
      parallel: {
        maxTasks: this.maxParallel,
        llmInFlight: llmGate.active,
        llmQueued: llmGate.pending,
      },
      batch: {
        improvements: Math.round(kpi.improvements_per_iter ?? 3),
        features: Math.round(kpi.features_per_iter ?? 2),
      },

      // Failed runs waiting to be picked back up.
      restartable: listRestartable(10).map((i) => ({
        id: i.id,
        status: i.status,
        failure: i.failure,
        filesChanged: i.filesChanged,
        restarts: i.restarts,
      })),

      // The one-off proposal fleet still exists; it just no longer has its own loop.
      fleet: {
        pending: countPending(),
        maxPending: this.maxPending,
        applyMode: fleet.applyMode,
        current: fleet.current,
        queued: fleet.queued,
      },
    };
  }

  /* --------------------------------- loop ---------------------------------- */

  start() {
    // The loop's DESIRED state is persisted so it survives restarts: once armed it
    // stays armed until an explicit stop. Nothing but an explicit stop turns it off.
    setSetting('loopDesired', true);
    if (this.looping) return this.state();
    this.arm();
    emit('control.loop', { running: true, intervalSeconds: this.intervalSeconds });
    log.info('control', `unified loop started — one iteration every ${this.intervalSeconds}s, ${this.maxParallel} task(s) in parallel`);
    this.go(); // don't make the operator wait a full interval for the first run
    return this.state();
  }

  /** Whoever switched the loop on did not ask for each of its runs: they are not on their account. */
  go() { return asNobody(() => this.tick()).catch((e) => log.error('control', `tick failed: ${e.message}`)); }

  arm() {
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => this.go(), Math.max(30, this.intervalSeconds) * 1000);
    if (this.timer.unref) this.timer.unref();
  }

  /**
   * Stop the loop. `persist` records the operator's INTENT: an explicit stop (the
   * default) means "stay stopped, even across a restart"; an internal stop — a
   * shutdown, or the stop half of a restart — passes persist:false so the loop
   * re-arms on the next boot. The loop never stops itself for any other reason.
   */
  stop({ persist = true } = {}) {
    if (persist) {
      setSetting('loopDesired', false);
      if (this.waiting.length) this.forgetWaiting(); // who says stop does not want the next one either
    }
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.tickSoon = false;
    // Hand the role back rather than making a successor wait out the TTL. Best-effort: a crash
    // skips this, which is exactly what the expiry is for. A run that is still going keeps it until it ends.
    if (!this.running) this.handBack();
    emit('control.loop', { running: false });
    log.info('control', 'unified loop stopped');
    return this.state();
  }

  handBack() { try { releaseLeadership(LOOP_ROLE); } catch { /* the lease will simply expire */ } }

  /** Was the loop armed (running) when we last knew? Drives auto-resume on boot. */
  get desiredRunning() {
    return getSetting('loopDesired', null);
  }

  /** Interrupt the in-flight iteration at the next phase boundary. */
  cancel() {
    if (!this.abort) return { cancelled: false };
    this.abort.abort();
    log.info('control', `cancelling iteration #${this.current}`);
    return { cancelled: true, iterationId: this.current };
  }

  async tick() {
    if (this.running) return; // never overlap iterations — they share one work branch
    if (this.waiting.length) { this.emptyTheQueue(); return; } // what a person asked for comes first

    // LEADER ELECTION. `this.running` stops this PROCESS overlapping itself; it says nothing about a
    // second process. The supervisor restarts the server on a clean exit, so a slow shutdown racing
    // a fast restart can put two servers on the same database — and two loops driving one work
    // branch is how you get interleaved commits nobody can untangle. The lease makes single-writer
    // an enforced property rather than an assumption. A single server always wins it immediately.
    if (!acquireLeadership(LOOP_ROLE, LEADER_TTL_MS)) {
      const who = leadershipStatus(LOOP_ROLE);
      emit('control.tick', { skipped: 'not_leader', leader: who.holder });
      log.info('control', `another process holds the loop (${who.holder}) — standing by`);
      return;
    }

    // The daily cap is a THROTTLE, not a failure: skip the tick cleanly (no error, no
    // effect on the health streak) and let the loop keep ticking — it resumes on its
    // own after midnight. It must never look like a crash or pause the loop.
    if (countTodayIterations() >= cfg.maxPerDay) {
      emit('control.tick', { skipped: 'daily_cap', todayCount: countTodayIterations(), maxPerDay: cfg.maxPerDay });
      return;
    }

    // The limit on spending is a throttle too: the loop goes on by itself in the next period.
    try { refuseOverBudget(); } catch (err) {
      emit('control.tick', { skipped: err.name === 'ModelNotApproved' ? 'model' : 'budget', reason: err.message });
      return;
    }

    // Backpressure is advisory only. The pipeline commits its own work to the work
    // branch — it does not add to the human review queue — so a backlog of one-off
    // proposals must NOT stop it. We surface the pressure but keep producing, because
    // the loop only ever stops on an explicit operator request.
    const pending = countPending();
    if (pending >= this.maxPending) emit('control.tick', { backpressure: true, pending, maxPending: this.maxPending });

    // SALVAGE BEFORE PLANNING. The loop auto-resumes after a restart, but it used to resume by
    // planning a brand-new batch — so every iteration in flight when the server went down was
    // abandoned mid-pipeline, diff and all. Over the last 60 runs that was the single largest
    // outcome: 42% ended "interrupted", most of them with real, reviewed work sitting in
    // pending_diff that nobody ever picked up. The commit rate was low because finished work was
    // being thrown away, not because the agents were failing.
    //
    // So: before planning anything new, finish what was already started. `listSalvageable` is the
    // narrow, crash-loop-safe subset (see its comment) — judged failures are never in it.
    const [salvage] = listSalvageable(1);
    if (salvage) {
      emit('control.tick', { salvaging: salvage.id, filesChanged: salvage.filesChanged, attempt: (salvage.restarts || 0) + 1 });
      log.info('control', `picking #${salvage.id} back up — it was cut short with ${salvage.filesChanged} file(s) already changed`);
      await this.restart(salvage.id);
      return;
    }

    await this.runOnce('loop');
  }

  /* ------------------------------- execution -------------------------------- */

  async _execute(fn, label) {
    if (this.running) return { busy: true };
    // Asked for by hand or by the loop, a run writes on the one work branch: only who holds the role may start it.
    if (!acquireLeadership(LOOP_ROLE, LEADER_TTL_MS)) {
      const { holder } = leadershipStatus(LOOP_ROLE);
      if (holder) {
        log.warn('control', `${label} not started: another ISL is working on this project (${holder})`);
        return { busy: true, leader: holder };
      }
    }
    this.running = true;
    this.askedBy = whoAsks();
    this.abort = new AbortController();
    const renewing = setInterval(() => acquireLeadership(LOOP_ROLE, LEADER_TTL_MS), RENEW_MS);
    renewing.unref?.();

    // IDLE watchdog. The old watchdog was a hard wall-clock timeout: it aborted every
    // iteration at exactly `maxMinutes`, which on a slow local model is shorter than a
    // real iteration takes — so healthy, progressing runs were killed and NOTHING ever
    // committed. What we actually want to catch is a HUNG run, not a slow one. So the
    // timer now measures INACTIVITY: any event of THIS RUN (a streamed token, a phase
    // change, a finished task) resets it. A run that is making progress runs as long as
    // it needs; only a run that goes silent for the whole window is aborted. What the managers,
    // the assistant or the services do in the meantime says nothing about the run: it used to
    // count, and a run that hung was kept alive by everybody else.
    const idleMs = Math.max(2, cfg.maxMinutes) * 60_000;
    let watchdog;
    let lastKick = 0;
    let mine = null; // what tells the events of this run from all the others
    let giveUp;
    const arm = () => {
      watchdog = setTimeout(() => {
        if (this.abort) {
          log.warn('control', `${label} made no progress for ${cfg.maxMinutes} min — aborting (it appears hung)`);
          this.abort.abort(new Stalled());
        }
      }, idleMs);
      if (watchdog.unref) watchdog.unref();
    };
    // Reset on activity, throttled so a token stream doesn't churn timers every ms.
    const onActivity = (evt) => {
      if (whichRun() !== mine) return;
      // Capture the running iteration's id the moment it exists. It used to be assigned from the
      // RESULT of the run — i.e. after it had finished — and then cleared in the `finally`, so
      // `state().current` was null for the entire time a run was in flight, which is precisely when
      // anything would want to read it. The field was effectively unobservable.
      if (evt?.type === 'iteration.started' && evt.iterationId != null) this.current = evt.iterationId;

      const now = Date.now();
      if (now - lastKick < 2000) return;
      lastKick = now;
      clearTimeout(watchdog);
      arm();
    };
    arm();
    bus.on('event', onActivity);
    bus.on('pulse', onActivity);
    // Told to stop, by whoever it was, a run has some minutes to do it. After that nothing here can end it.
    this.abort.signal.addEventListener('abort', () => {
      giveUp = setTimeout(() => this.doesNotEnd(label), TIME_TO_STOP_MS);
      giveUp.unref?.();
    }, { once: true });

    try {
      const r = await insideARun(() => { mine = whichRun(); return fn(this.abort.signal); });
      this.lastResult = r;
      return r;
    } catch (err) {
      log.error('control', `${label} failed: ${err.message}`);
      return { error: err.message };
    } finally {
      bus.off('event', onActivity);
      bus.off('pulse', onActivity);
      clearTimeout(watchdog);
      clearTimeout(giveUp);
      clearInterval(renewing);
      this.running = false;
      this.askedBy = null;
      this.abort = null;
      this.current = null;
      this.stuck = null;
      if (!this.looping) this.handBack();
      if (this.tickSoon) { this.tickSoon = false; setImmediate(() => this.looping && this.go()); }
    }
  }

  /**
   * A run that was told to stop is still there. Nothing can take it off from inside: `running` stays true and the loop
   * would wait for ever, without a word. Where somebody puts the server back on, starting again is the cure; the edits
   * are saved, and the run is picked up from there.
   */
  doesNotEnd(label) {
    if (!this.running || this.stuck) return;
    this.stuck = { iterationId: this.current, since: Date.now(), label };
    const again = typeof this.onStuck === 'function';
    log.error('control', `${label} was stopped and does not end${again ? ': the server starts again' : ''}`);
    emit('control.stuck', { iterationId: this.current, restarting: again });
    try {
      notify({
        kind: 'iteration', severity: 'critical', title: 'A run does not end',
        body: again
          ? 'It was told to stop and something in it did not. ISL starts again by itself, and goes on from the work that was saved.'
          : 'It was told to stop and something in it did not. Nothing else can start: close ISL and open it again. The work that was saved is not lost.',
        link: this.current ? `iteration:${this.current}` : 'runs',
      });
    } catch { /* said in the log already */ }
    if (again) this.onStuck('a run did not end');
  }

  /**
   * Restart the loop from a clean state: cancel any in-flight (possibly hung)
   * iteration, stop the timer, and start it again. The operator's "get it going
   * again" button when the loop looks stuck or was auto-paused.
   */
  restartLoop() {
    if (this.running) { this.cancel(); this.tickSoon = true; } // it goes on as soon as the one that is there has ended
    if (this.looping) { this.arm(); if (!this.running) this.go(); return this.state(); }
    const soon = this.tickSoon;
    this.start();
    this.tickSoon = soon;
    return this.state();
  }

  /** Run exactly one iteration now. */
  runOnce(trigger = 'manual') {
    return this._execute((signal) => runIteration({ trigger, signal }), 'iteration');
  }

  /** A run for one entry of the backlog and nothing else: a campaign asked for it (see `platform/campaigns.js`). */
  runFeature(id) {
    return this._execute((signal) => runIteration({ trigger: 'campaign', signal, only: id }), 'iteration');
  }

  /** Something that moves the branch of the runs, and is not one of them: none starts until it ends. */
  aside(fn, label) { return this._execute(fn, label); }

  /**
   * Pick a failed run back up from the changes it had already made.
   * The engine decides where to resume based on why it died.
   */
  restart(id) {
    return this._execute((signal) => restartIteration(id, { signal }), `restart of #${id}`);
  }

  /**
   * Restart several failed/empty/interrupted runs back-to-back. The engine shares one
   * work branch so they cannot overlap — we process them sequentially in the
   * background, waiting for any in-flight run (including a loop tick) to finish
   * between each. Returns immediately with how many were queued.
   *
   * The queue is seen (`state().waiting`), can be emptied, and is written down: a restart of the server goes on with it.
   */
  restartMany(ids = []) {
    const fresh = [...new Set(ids)].filter((n) => Number.isFinite(n) && !this.waiting.includes(n));
    if (!fresh.length) return { queued: 0, waiting: [...this.waiting] };
    for (const id of fresh) this.wantedBy.set(id, whoAsks());
    this.setWaiting([...this.waiting, ...fresh]);
    this.emptyTheQueue();
    return { queued: fresh.length, waiting: [...this.waiting] };
  }

  setWaiting(ids) {
    this.waiting = ids;
    try { setSetting(WAITING, ids); } catch { /* no project open */ }
  }

  /** The runs that were waiting when the server went off. */
  takeUpWaiting() {
    const ids = getSetting(WAITING, []);
    if (Array.isArray(ids) && ids.length) this.restartMany(ids);
  }

  /** The queue belongs to the project: the one of the project that was closed stays written there. */
  projectChanged() {
    this.waiting = [];
    this.takeUpWaiting();
  }

  /** Whoever asked changed their mind. The one that is running goes on: `cancel` stops it. */
  forgetWaiting() {
    const forgotten = this.waiting.length;
    this.setWaiting([]);
    if (forgotten) log.info('control', `${forgotten} run(s) will not start again`);
    return { forgotten };
  }

  async emptyTheQueue() {
    if (this.emptying) return;
    this.emptying = true;
    const how = {};
    try {
      while (this.waiting.length) {
        if (this.running) { await new Promise((r) => setTimeout(r, 1500)); continue; }
        const id = this.waiting[0];
        let r;
        try { r = await asPerson(this.wantedBy.get(id), () => this.restart(id)); } catch (err) { r = { error: err.message }; }
        if (r?.busy) { // another run, or another ISL, got there first: this one keeps its place
          if (!r.leader) { await new Promise((ok) => setTimeout(ok, 1500)); continue; }
          log.warn('control', `the runs waiting to start again stay there: ${r.leader} is working on this project`);
          return;
        }
        if (this.waiting[0] === id) this.setWaiting(this.waiting.slice(1));
        this.wantedBy.delete(id);
        const outcome = r?.status ?? 'error';
        (how[outcome] ??= []).push(id);
        if (r?.error && !r.status) log.error('control', `restart of #${id} failed: ${r.error}`);
      }
    } finally { this.emptying = false; }
    const count = Object.values(how).reduce((n, l) => n + l.length, 0);
    if (count) emit('control.restart_all_done', { count, how });
  }

  /* ------------------------------- one-offs -------------------------------- */

  /**
   * Run a single specialist as a REVIEW pass — it produces proposals for you to
   * approve rather than committing. This is the old fleet behaviour, kept because
   * "audit the security surface and tell me what you find" is a genuinely different
   * request from "improve the code", and it should not need its own loop to exist.
   */
  runAgent(agentId, instruction = null) {
    return orchestrator.enqueue(agentId, { trigger: 'manual', instruction });
  }

  /* -------------------------------- tuning --------------------------------- */

  setInterval(seconds) {
    setSetting('iterationIntervalSeconds', Math.max(30, Number(seconds) || cfg.intervalSeconds));
    // Only the clock changes. Stopping and starting began a run at once, and for a moment said the loop was off.
    if (this.looping) this.arm();
    return this.state();
  }

  /**
   * How many tasks may run at once — and, separately, how many may be GENERATING at once.
   *
   * These were one number, and conflating them was the single largest source of instability in the
   * loop. Measured across the run history: `fetch failed` accounts for 216 of 420 task failures,
   * and **105 of the 109 iterations that hit it lost exactly two tasks** — with parallelism at two.
   * Not a network hiccup: two concurrent generations against one local Ollama holding one resident
   * model kill each other, on average 154 seconds in. Retrying does not help, because the retry
   * re-enters the same contention; the share of failures that were `fetch failed` rose from 37% to
   * 72% as parallelism was used more.
   *
   * The genuine win the semaphore was written for — "one thinking while another runs tests" —
   * requires task parallelism to EXCEED model parallelism. With both set to the same number there
   * is no staggering at all: both tasks think simultaneously, which is the one thing the hardware
   * cannot do.
   *
   * So tasks stay parallel and the model is serialised by default. `max_parallel_llm` is a separate
   * KPI for anyone running a model server that genuinely handles concurrent generations.
   */
  setParallelism(n) {
    const v = Math.min(6, Math.max(1, Number(n) || 1));
    setKpi({ max_parallel_tasks: v });
    llmGate.setLimit(llmLimit());
    emit('config.changed', { maxParallelTasks: v });
    log.info('control', `parallelism set to ${v} task(s) in flight · ${llmLimit()} generation(s) at a time`);
    return this.state();
  }

  /** How many generations may run concurrently. Independent of task parallelism — see above. */
  setLlmParallelism(n) {
    const v = Math.min(4, Math.max(1, Number(n) || 1));
    setKpi({ max_parallel_llm: v });
    llmGate.setLimit(v);
    emit('config.changed', { maxParallelLlm: v });
    log.info('control', `model concurrency set to ${v}`);
    return this.state();
  }

  /** How much work goes into each iteration. */
  setBatch({ improvements, features }) {
    const patch = {};
    if (improvements != null) patch.improvements_per_iter = Math.min(8, Math.max(0, Number(improvements) || 0));
    if (features != null) patch.features_per_iter = Math.min(6, Math.max(0, Number(features) || 0));
    setKpi(patch);
    emit('config.changed', patch);
    return this.state();
  }
}

export const controller = new UnifiedController();

/**
 * How many generations may be in flight. Defaults to ONE — see setParallelism for the measurement
 * that made serialising the model the default rather than an option.
 */
function llmLimit() {
  try {
    return Math.max(1, Math.round(getKpi().max_parallel_llm ?? 1));
  } catch {
    return 1;
  }
}

// Keep the model gate in step across restarts.
try {
  llmGate.setLimit(llmLimit());
} catch {
  /* the DB may not be ready at import time in some tooling paths */
}
