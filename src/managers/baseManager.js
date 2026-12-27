import { reviewAssignments } from '../core/modelAssignments.js';
import { bus, emit as busEmit } from '../bus.js';
import { getAllManagerBriefs, publishManagerBrief, sendManagerMessage, getSetting, setSetting } from '../db.js';
import { remember as memRemember, forgetSource } from '../memory/memoryDb.js';
import { networkSnapshot } from '../core/decisionNetwork.js';
import { log } from '../logger.js';
import { aboutOf, doAction, doneAlone } from './actions.js';
import { decideAdvice, noteAdvice, rivalOf } from './advice.js';
import { withHelper } from './duties.js';
import { noteDecision, noteHistory } from './history.js';
import { NAMES, decideOn, freedomOf, mayAct } from './policy.js';

const ANSWER_WITHIN_MS = 60_000; //    after this a question is shown as not answered
const RETRY_MS = 60 * 60_000; //   how long before trying again something that could not be done
const ASK_AGAIN_MS = 5 * 60_000; //    the same question is not put again before this
const DECISION_SHOWN_MS = 30 * 60_000; // how long something a manager did stays on its brief

/**
 * A Manager is a supervisory layer sitting above the five worker agents. It does
 * not write code and cannot approve anything — it *observes* the event bus, keeps
 * a live "brief" (its current read on one dimension of the system), and coordinates
 * with peer managers by exchanging messages.
 *
 * Four are passive observers (Quality, Throughput, Risk, Insights); one is active
 * (Operations) and may take a bounded, recorded action such as pausing the loop.
 *
 * status: idle (all well) | watching (normal) | acting | alert (needs attention)
 *
 * A brief answers three questions, for every manager in the same place:
 *   observed  what it sees
 *   decided   [{ what, at }]          what it did or chose because of that (`at` null = still in force)
 *   needs     [{ who, what }]         what it is waiting for, and from whom ('you' or a manager)
 * `asks` lists its questions to peers: waiting, answered or unanswered, never silently dropped.
 */
export class BaseManager {
  constructor(name, opts = {}) {
    this.name = name;
    this.icon = opts.icon || 'managers';
    this.accent = opts.accent || 'slate';
    this.role = opts.role || '';
    this.publishIntervalMs = opts.publishIntervalMs || 8000;
    this.brief = {
      name,
      icon: this.icon,
      accent: this.accent,
      role: this.role,
      status: 'idle',
      headline: 'Initializing…',
      summary: '',
      stats: {},
      recommendations: [],
      lastEventAt: null,
    };
    this._says = { observed: this.brief.headline, decided: [], needs: [] };
    this._did = []; //            things done, newest first: [{ what, at }]
    this._asks = new Map(); //    questions to peers
    this._requests = new Map(); // questions from peers, until they withdraw them
    this._lessons = new Map(); // lessons Reliability handed over because they are not landing
    this._said = new Map(); //    see changed()
    this._published = null;
    this._stopped = false;
    /**
     * Questions this manager can answer: name → (params, from) => ({ summary, ...data }) or null.
     * `summary` is the sentence a person reads; null means "looked, and have nothing to say".
     */
    this.answers = { lesson_not_landing: (p) => this._takeLesson(p) };
    // A disabled manager is asked to analyse from many places (boot, project switch, debounced
    // events) and a stopped one still has timers in flight: one guard here instead of one in each.
    const analyze = this.analyze;
    if (analyze) this.analyze = (...args) => (this._stopped || !this.isEnabled() ? undefined : analyze.apply(this, args));
    this._memory = {}; //        see recall()
    this._acting = new Map(); // advice it is doing by itself: id → when
    this._timers = [];
    this._timer = null;
    this._subs = [];
    this._peers = [];
    // Posta in arrivo: capienza fissa, i piu' vecchi cadono. Vedi inbox().
    this._inbox = [];
    this._inboxMax = 20;
    // Ultimo titolo gia condiviso: un allarme che lampeggia non deve ripetersi nei prompt.
    this._lastShared = null;
    this.log = log.for(`manager:${name}`);
  }

  /** A disabled manager stops reacting and acting — used to "fix" a misbehaving one. */
  isEnabled() {
    try {
      return getSetting(`manager.enabled.${this.name}`, true);
    } catch {
      return true; // no project open: nothing has been switched off
    }
  }

  /**
   * What must survive a restart: how many times something happened, what was already said. It is kept with the project,
   * so another project starts from nothing.
   */
  recall(key, fallback = null) {
    if (!(key in this._memory)) {
      try { this._memory[key] = getSetting(`manager.memory.${this.name}`, {})[key]; } catch { /* no project open */ }
    }
    return this._memory[key] ?? fallback;
  }

  keep(key, value) {
    if (JSON.stringify(this.recall(key)) === JSON.stringify(value)) return value;
    this._memory[key] = value;
    try { setSetting(`manager.memory.${this.name}`, { ...getSetting(`manager.memory.${this.name}`, {}), [key]: value }); } catch { /* no project open */ }
    return value;
  }

  /** Something to look at now and then, whatever happens in the fleet. */
  every(ms, look) {
    const timer = setInterval(() => {
      if (this._stopped || !this.isEnabled()) return;
      try { look(); } catch (err) { this.reportError('regular look', err); }
    }, ms);
    timer.unref?.();
    this._timers.push(timer);
  }

  _offBrief() {
    return { status: 'idle', headline: `${this.name} is disabled.`, recommendations: [] };
  }

  setEnabled(on) {
    setSetting(`manager.enabled.${this.name}`, !!on);
    if (!on) {
      this._asks.clear();
      this._requests.clear();
      this._lessons.clear();
      this.setBrief(this._offBrief());
    } else {
      this.analyze?.();
    }
    return this.isEnabled();
  }

  on(event, handler) {
    const wrapped = (payload) => {
      if (!this.isEnabled()) return; // a disabled manager neither analyses nor acts
      try {
        handler(payload);
      } catch (err) {
        this.reportError(`handler for ${event}`, err);
      }
    };
    bus.on(event, wrapped);
    this._subs.push({ event, wrapped });
  }

  /**
   * Report a failure: log it AND route a structured message to the Reliability
   * manager so failures are correlated in one place instead of scattered across
   * per-manager logs. This is the managers' shared error-handling channel.
   */
  reportError(context, err) {
    const msg = err?.message || String(err);
    this.log.error(`${context} failed: ${msg}`);
    if (this.name !== 'Reliability') {
      try {
        this.send('Reliability', 'error', { context, error: msg }, { severity: 'error', title: `${this.name}: ${context} failed` });
      } catch {
        /* error reporting must never throw */
      }
    }
  }

  setPeers(names) {
    this._peers = names.filter((n) => n !== this.name);
  }

  /**
   * PUBLISH SOMETHING THE REST OF THE FLEET NEEDS TO KNOW.
   *
   * The peer channel existed and carried exactly one kind of traffic: `reportError`. Thirteen
   * managers, each watching a different dimension of the system, and the only thing any of them
   * ever told another was that one of its own handlers had thrown. A manager that notices the app
   * has stopped booting, that a gate keeps rejecting the same area, or that reliability is
   * degrading held that knowledge on its own dashboard card while the planner went on choosing
   * work as though nothing were wrong.
   *
   * A broadcast does three things at once, because a finding that reaches only one of them is a
   * finding that changes nothing:
   *
   *   1. it messages every peer, so a manager can react in its own analysis;
   *   2. it is written to shared memory, so it survives the run and reaches AGENTS — the memory
   *      blurb is already injected into the planner, the implementer and the graders;
   *   3. it is emitted on the bus, so the dashboard shows the coordination as it happens.
   *
   * Named `shareFinding`, not `broadcast`: `broadcast()` already exists below and already has four
   * call sites. Defining a second method of the same name in one class body is not an error in
   * JavaScript — the later definition silently wins and the earlier one is dead code, which is how
   * a duplicate definition survives review.
   *
   * @param {'risk'|'insight'|'blocker'} kind  what sort of knowledge this is
   * @param {string} title    one line, the finding itself
   * @param {string} detail   what to do about it, or why it matters
   * @param {{severity?: string, area?: string|null, lasting?: boolean}} opts
   *   `lasting: false` for a STATE rather than a lesson: it is taken out of memory when the alarm ends.
   */
  shareFinding(kind, title, detail = '', { severity = 'warn', area = null, lasting = true } = {}) {
    if (!title) return;
    try {
      // 1. the peers, through the existing channel.
      this.broadcast(kind, { title, detail, area }, { severity, title: `${this.name}: ${title}` });
      // 2. the agents, through shared memory — scoped where they will look. An area-specific risk
      //    reaches whoever works that area; a general one reaches everyone via `global`.
      this.remember(kind === 'risk' ? 'pitfall' : 'insight', title, detail, area ? `area:${area}` : 'global', lasting ? undefined : this._alarmSource);
      // 3. the operator, live.
      busEmit('manager.finding', { from: this.name, kind, title, detail, area, severity });
    } catch (err) {
      // A coordination channel must not be able to break the manager using it.
      this.log.debug?.(`shareFinding failed: ${err.message}`);
    }
  }

  /**
   * What the other managers currently see. Read this before concluding anything on your own:
   * "tests are failing" means something different when Workbench is reporting the app does not
   * boot at all.
   */
  peerConcerns() {
    try {
      return (getAllManagerBriefs() || [])
        .filter((b) => b && b.name !== this.name && (b.status === 'alert' || b.status === 'acting'))
        .map((b) => ({ name: b.name, status: b.status, headline: b.headline, recommendation: b.recommendations?.[0] || null }));
    } catch {
      return [];
    }
  }

  /**
   * UN ALLARME È GIÀ UNA SEGNALAZIONE.
   *
   * Misurato: su tredici manager, due soltanto chiamavano `shareFinding`. Gli altri cinque che
   * vanno in allarme ne sollevavano dieci in tutto, e nessuno li sentiva — restavano un colore
   * nella dashboard. Il canale funzionava; semplicemente quasi nessuno lo usava.
   *
   * Scrivere a mano una chiamata a ogni punto d'allarme è il rimedio fragile: dieci punti oggi,
   * e il prossimo manager che qualcuno aggiunge ricomincia da zero — è esattamente come la posta
   * in arrivo era collegata da un manager su tredici. Quindi lo fa la classe base.
   *
   * Due condizioni, perché il costo di sbagliare qui è alto: `shareFinding` scrive in memoria
   * condivisa, e la memoria condivisa finisce nei prompt degli agenti, dove le righe sono poche
   * e contate.
   *   - solo sulla TRANSIZIONE verso l'allarme, non a ogni pubblicazione;
   *   - solo se il titolo è cambiato, così un allarme che lampeggia non ripete se stesso.
   */
  setBrief({ observed, decided, needs, quiet = false, ...patch }) {
    if (this._stopped) return;
    const prima = this.brief.status;
    const titoloPrima = this.brief.headline;
    // A brief is a whole statement: advice a patch leaves out is over, not unchanged.
    Object.assign(this.brief, { summary: '', recommendations: [] }, patch);
    // A line it advises is followed over time (see advice.js): the ones somebody closed or put off are not repeated.
    const speaks = this.isEnabled() && freedomOf(this.name) !== 'observes';
    const left = [];
    const given = speaks ? this.brief.recommendations.filter(Boolean).filter((a) => {
      const first = this._comesFirst(a.action);
      if (first) left.push(first);
      return !first;
    }) : [];
    // One it cannot settle itself says who could look into it.
    this.brief.advice = noteAdvice(this.name, given).map((a) => withHelper({ ...a, manager: this.name }));
    this.brief.recommendations = this.brief.advice.map((a) => a.text);
    const textOf = (a) => (typeof a === 'string' ? a : a.text);
    const kept = (n) => (typeof n === 'string'
      ? speaks && (!given.some((a) => textOf(a) === n) || this.brief.recommendations.includes(n))
      : speaks || n.who !== 'you');
    this._says = {
      observed: observed || this.brief.headline,
      decided: [...[].concat(decided || []), ...left],
      needs: [].concat(needs ?? this.brief.recommendations).map((n) => n.text ?? n).filter(kept),
    };
    this.brief.lastEventAt = Date.now();

    const entraInAllarme = this.brief.status === 'alert' && prima !== 'alert';
    const titoloNuovo = this.brief.headline && this.brief.headline !== titoloPrima;
    // `quiet`: the manager has shared this alarm in its own words.
    if (entraInAllarme && titoloNuovo && !quiet) {
      const detail = this.brief.recommendations?.[0] || this.brief.summary || '';
      // An alarm that comes and goes is told once, but is in memory whenever it is true.
      if (this.brief.headline === this._lastShared) this.remember('pitfall', this.brief.headline, detail, 'global', this._alarmSource);
      else this.shareFinding('risk', this.brief.headline, detail, { lasting: false });
      this._lastShared = this.brief.headline;
    }
    if (prima === 'alert' && this.brief.status !== 'alert') this._forgetAlarm();

    this._publish();
    this._doItself();
  }

  /** Somebody who comes first has decided, or is advising, something else about the same matter. */
  _comesFirst(action) {
    try {
      const first = rivalOf(this.name, action);
      if (!first) return null;
      const about = aboutOf(action);
      const what = about === 'parallel' ? 'how many tasks run together' : about === 'batch' ? 'how much each run does' : about.replace(/^agent:/, 'the agent ');
      return first === 'you' ? `Says nothing about ${what}: you have just decided it.` : `Leaves ${what} to ${first}, which comes first.`;
    } catch { return null; } // no project open
  }

  /** A manager that may act does what it advises, once, and says that it did. */
  _doItself() {
    if (!mayAct(this.name)) return;
    for (const a of this.brief.advice || []) {
      if (!a.id || !doneAlone(a.action) || Date.now() - (this._acting.get(a.id) ?? 0) < RETRY_MS) continue;
      const about = aboutOf(a.action);
      if (about && decideOn(about, this.name)) continue;
      this._acting.set(a.id, Date.now());
      doAction(a.action, { by: this.name }).then((said) => {
        if (this._stopped) return;
        decideAdvice(a.id, { decision: 'follow', by: this.name });
        this.did(said);
        this.analyze?.();
      }, (err) => this.log.warn(`could not do what it advised: ${err.message}`));
    }
  }

  /** An alarm that is over must leave the agents' prompts: "the app does not start" was true for an hour. */
  _forgetAlarm() {
    try {
      forgetSource(this._alarmSource);
    } catch {
      /* memory is best-effort */
    }
  }
  get _alarmSource() {
    return `alarm:${this.name}`;
  }

  /**
   * La posta in arrivo: cosa i pari hanno detto a QUESTO manager.
   *
   * `send()` scriveva nel database ed emetteva sul bus, e lì finiva. L'unico iscritto a
   * `manager.message` usava l'evento come campanello — richiamava la propria analisi senza mai
   * aprire il payload — e l'unico vero lettore dei messaggi salvati era la dashboard. I manager
   * comunicavano con l'operatore, non fra loro.
   *
   * Qui ogni manager tiene le ultime cose che gli sono state dette, così `analyze()` può
   * consultarle. Capienza fissa: una coda che cresce diventa una perdita di memoria in un processo
   * che resta acceso per giorni, e un messaggio di ieri non cambia una decisione di adesso.
   */
  inbox({ kind = null, limit = 10 } = {}) {
    const items = kind ? this._inbox.filter((m) => m.kind === kind) : this._inbox;
    return items.slice(-limit);
  }

  /**
   * Il contesto che cambia il significato della propria conclusione.
   *
   * "I test falliscono" vuol dire una cosa diversa quando Workbench sta segnalando che
   * l'applicazione non si avvia affatto. `peerConcerns()` esisteva già, scritta esattamente per
   * questo, e non la chiamava nessuno: allegarla qui la rende viva per tutti i manager in una volta
   * sola, e la porta dove serve — nel brief che la dashboard mostra e che `managerConcerns()` passa
   * al planner.
   *
   * Solo quando questo manager è in allarme: a riposo il contesto dei pari è rumore, e questo
   * metodo gira a ogni pubblicazione.
   */
  _attachPeerContext() {
    if (this.brief.status !== 'alert' && this.brief.status !== 'acting') {
      if (this.brief.peerContext) this.brief.peerContext = null;
      return;
    }
    // `peerConcerns` restituisce solo nome, stato, titolo e una raccomandazione: non copia il
    // peerContext altrui, quindi i brief non si annidano l'uno nell'altro a ogni pubblicazione.
    const peers = this.peerConcerns();
    this.brief.peerContext = peers.length ? peers : null;
  }

  /**
   * Choose the model for each agent this manager answers for, among the ones installed right now.
   * The rules live in `core/modelAssignments.js`; here the manager applies them to its own agents and
   * puts the outcome — and any "install something stronger" advice — on its brief.
   */
  reviewModels() {
    if (!this.isEnabled() || freedomOf(this.name) === 'observes') { this.brief.models = []; return; }
    try {
      const before = new Map((this.brief.models || []).map((m) => [m.agent, m.model]));
      this.brief.models = reviewAssignments(this.name);
      for (const m of this.brief.models) {
        if (before.has(m.agent) && before.get(m.agent) !== m.model) this.did(`${m.agent} now works with ${m.model || 'the configured model'}: ${m.reason}`, { kept: false }); // the models have their own diary
      }
    } catch (err) {
      this.reportError('model review', err);
    }
  }

  /** Record something this manager DID, for the brief. Repeating the last one only refreshes it. */
  did(what, { kept = true } = {}) {
    if (this._did[0]?.what === what) this._did.shift();
    this._did = [{ what, at: Date.now() }, ...this._did].slice(0, 4);
    if (kept) try { noteDecision(this.name, what); } catch { /* no project open */ }
  }

  /**
   * Is there something NEW to say about `topic`? `analyze()` runs at every event, so a message sent
   * while a condition holds must be sent when it changes, not every time it is still true.
   * Pass null (or 0) when the condition is over: if it comes back, it is news again.
   */
  changed(topic, value) {
    const now = value ? JSON.stringify(value) : null;
    if ((this._said.get(topic) ?? null) === now) return false;
    this._said.set(topic, now);
    return now !== null;
  }

  /** Put the three answers (observed, decided, needs) together from what the manager said and did. */
  _compose() {
    const b = this.brief;
    b.enabled = this.isEnabled();
    b.observed = this._says.observed;
    this._did = this._did.filter((d) => Date.now() - d.at < DECISION_SHOWN_MS);
    b.decided = [...this._says.decided.map((what) => ({ what, at: null })), ...this._did];
    b.asks = [...this._asks.values()].map((q) => ({ to: q.to, question: q.title, status: q.status, answer: q.said, at: q.at, answeredAt: q.answeredAt }));
    b.needs = [
      ...this._says.needs.map((n) => (typeof n === 'string' ? { who: 'you', what: n, ...this._adviceOf(n) } : n)),
      ...(b.models || []).filter((m) => m.advice).map((m) => ({ who: 'you', what: m.advice, action: { do: 'open', page: 'models' } })),
      ...[...this._lessons.values()].map((l) => ({ who: 'you', what: `Find what makes “${l.title}” keep happening${l.agent ? ` to ${l.agent}` : ''}: teaching it has not helped. ${l.note}` })),
      ...b.asks.filter((q) => q.status === 'waiting').map((q) => ({ who: q.to, what: q.question })),
      ...b.asks.filter((q) => q.status === 'unanswered').map((q) => ({ who: q.to, what: `${q.question} Not answered: ${q.answer}` })),
    ];
  }

  _adviceOf(text) {
    const a = this.brief.advice?.find((x) => x.text === text);
    return a ? { id: a.id, action: a.action, since: a.since, helper: a.helper } : null;
  }

  _publish() {
    if (this._stopped) return;
    try {
      this._expireAsks();
      this._attachPeerContext();
      this._compose();
      // The timer comes here every few seconds. The same brief again is a write for nothing, a refetch
      // in every open dashboard, and an "updated just now" that is not true.
      const { lastEventAt, ...said } = this.brief;
      const print = JSON.stringify(said);
      if (print === this._published) return;
      publishManagerBrief(this.name, this.brief);
      this._published = print;
      busEmit('manager.brief', { manager: this.name, brief: this.brief });
      if (this.brief.headline !== 'Initializing…') noteHistory(this.name, this.brief);
    } catch {
      /* ignore */
    }
  }

  /* --------------------------- questions and answers --------------------------- */

  /**
   * Ask a peer something it can answer (see `answers`). The reply normally arrives before this returns;
   * when it does not, the question ends as `unanswered`, with the reason, on the brief and in the log.
   *
   * @param {string} target    the manager asked
   * @param {string} question  a key of its `answers`
   * @param {object} params    what the question is about: asking again with the same ones is not repeated
   * @param {{title: string, topic?: string, detail?: object, severity?: string, again?: number}} opts
   *   `title` is the question as a person reads it; `topic` tells apart two questions of the same kind
   *   to the same peer; `detail` travels with the question without making it a different one.
   * @returns {{status: 'waiting'|'answered'|'unanswered', reply: object|null, said: string|null}}
   */
  ask(target, question, params = {}, { title = question, topic = '', detail = {}, severity = 'warn', again = ASK_AGAIN_MS } = {}) {
    const id = `${target}:${question}:${topic}`;
    const about = JSON.stringify(params);
    const prev = this._asks.get(id);
    if (prev && prev.about === about) {
      if (prev.status === 'unanswered' ? this._whyDeaf(target) : Date.now() - prev.at < again) return prev;
      if (Date.now() - prev.at < Math.min(again, ASK_AGAIN_MS)) return prev;
    }
    const q = { to: target, question, topic, title, about, at: Date.now(), status: 'waiting', reply: null, said: null, answeredAt: null };
    this._asks.set(id, q);
    this._asking = true;
    try {
      this.send(target, 'request', { ...detail, ...params, ask: question, topic }, { severity, title });
      const deaf = this._whyDeaf(target);
      if (deaf && q.status === 'waiting') this._unanswered(q, deaf);
    } finally {
      this._asking = false;
    }
    return q;
  }

  /** The reason for asking is over, so the peer can stop acting on it. */
  withdraw(target, question, topic = '') {
    const id = `${target}:${question}:${topic}`;
    const q = this._asks.get(id);
    if (!q) return;
    this._asks.delete(id);
    this.send(target, 'withdrawn', { ask: question, topic }, { title: `No longer needed: ${q.title}` });
  }

  /** A question a peer has put and not withdrawn, or null. */
  requestFrom(from, question, topic = '') {
    return this._requests.get(`${from}:${question}:${topic}`) ?? null;
  }

  _whyDeaf(target) {
    if (this._peers.length && !this._peers.includes(target)) return `there is no manager called ${target}.`;
    try {
      if (getSetting(`manager.enabled.${target}`, true) === false) return `${target} is switched off.`;
    } catch {
      /* no project open */
    }
    return null;
  }

  _unanswered(q, why) {
    Object.assign(q, { status: 'unanswered', said: why });
    this.send(q.to, 'unanswered', { ask: q.question, topic: q.topic, reason: why }, { severity: 'warn', title: `Not answered: ${q.title}` });
  }

  _expireAsks() {
    for (const q of this._asks.values()) {
      if (q.status === 'waiting' && Date.now() - q.at > ANSWER_WITHIN_MS) this._unanswered(q, `no reply within ${ANSWER_WITHIN_MS / 1000} seconds.`);
    }
  }

  /** Every request gets a reply, including "I do not know": silence is what the asker cannot act on. */
  _reply({ from, payload }) {
    const { ask, topic = '', ...params } = payload || {};
    if (!ask) return;
    this._requests.set(`${from}:${ask}:${topic}`, params);
    const reply = this.answers[ask];
    let answer = null;
    let reason = reply ? 'it has nothing to say about this yet.' : 'this is not something it can answer.';
    try {
      answer = reply?.(params, from) ?? null;
    } catch (err) {
      reason = `it failed while looking: ${err.message}.`;
      this.reportError(`answering ${from} on ${ask}`, err);
    }
    this.send(from, 'answer', answer ? { ...answer, ask, topic } : { ask, topic, unanswered: true, reason }, {
      severity: answer ? 'info' : 'warn',
      title: answer ? `${this.name}: ${answer.summary}` : `${this.name} could not answer: ${reason}`,
    });
  }

  /** The same question from a person. It leaves no trace: nobody is waiting for a better answer later. */
  answerTo(question, params = {}) {
    if (!this.isEnabled()) return { summary: `${this.name} is switched off.` };
    if (!this.answers[question] || question === 'lesson_not_landing') return null;
    return this.answers[question](params, 'you') ?? { summary: 'It has nothing to say about this yet.' };
  }

  _takeAnswer({ from, payload }) {
    const q = this._asks.get(`${from}:${payload?.ask}:${payload?.topic ?? ''}`);
    if (!q) return;
    if (payload.unanswered) Object.assign(q, { status: 'unanswered', said: payload.reason });
    else Object.assign(q, { status: 'answered', reply: payload, said: payload.summary ?? null, answeredAt: Date.now() });
    if (!this._asking) this.analyze?.(); // a late answer is still worth a new conclusion
  }

  /**
   * Reliability hands over a lesson that has been taught and changes nothing. More words will not help,
   * so its owner does the one thing it controls, who does the work, and asks a person for the rest.
   */
  _takeLesson({ code, title, agent = null, note = '' }) {
    this._lessons.set(code, { title, agent, note });
    this.reviewModels();
    const m = (this.brief.models || []).find((x) => x.agent === agent);
    return {
      code,
      agent,
      model: m?.model ?? null,
      summary: m
        ? `${m.advice || `${agent} works with ${m.model || 'the configured model'}: ${m.reason}`}. The cause still has to be found by a person.`
        : 'no other model to offer for this. The cause has to be found by a person.',
    };
  }

  /**
   * Si iscrive alla propria posta. Nella classe base di proposito: un canale che ogni sottoclasse
   * deve ricordarsi di collegare e' un canale che meta' delle sottoclassi non collega — ed e'
   * esattamente com'era prima, con un solo manager iscritto a `manager.message` su tredici.
   */
  _listenForMessages() {
    this.on('manager.message', (e) => {
      if (!e || e.from === this.name) return;
      if (e.to !== this.name && e.to !== 'broadcast') return;
      this._inbox.push({
        from: e.from, kind: e.kind, title: e.title || null,
        severity: e.severity || 'info', payload: e.payload, at: Date.now(),
      });
      if (this._inbox.length > this._inboxMax) this._inbox.shift();
      if (e.to !== this.name) return;
      if (e.kind === 'request') this._reply(e);
      else if (e.kind === 'answer') this._takeAnswer(e);
      else if (e.kind === 'withdrawn') {
        this._requests.delete(`${e.from}:${e.payload?.ask}:${e.payload?.topic ?? ''}`);
        if (e.payload?.ask === 'lesson_not_landing') this._lessons.delete(e.payload.topic);
      }
    });
  }

  start() {
    if (this._timer) return;
    this._stopped = false;
    this._listenForMessages();
    this._forgetAlarm(); // from before a restart: if it is still true it is raised again in a moment
    // It never looks at anything while it is off, so nothing else would replace the words it was born with.
    if (this.isEnabled()) this._publish();
    else this.setBrief(this._offBrief());
    this._timer = setInterval(() => this._publish(), this.publishIntervalMs);
    if (this._timer.unref) this._timer.unref();
    // The evidence changes when a run ends, the choice when the models do. A person can give an agent to any manager
    // at any time, so all of them listen: for one that looks after nobody there is nothing to review.
    if (NAMES.includes(this.name)) {
      for (const e of ['iteration.finished', 'models.detected']) this.on(e, () => this.reviewModels());
      this._modelTimer = setInterval(() => this.reviewModels(), 60_000);
      this._modelTimer.unref?.();
    }
  }

  /** Final: whatever is still in flight (a debounced analysis, a model review) finds a manager that is gone. */
  stop() {
    this._stopped = true;
    if (this._timer) clearInterval(this._timer);
    if (this._modelTimer) clearInterval(this._modelTimer);
    this._timers.forEach(clearInterval);
    this._timers = [];
    this._timer = null;
    for (const { event, wrapped } of this._subs) bus.off(event, wrapped);
    this._subs = [];
  }

  /** Message a peer (or 'broadcast'). Persisted + emitted for the coordination log. */
  send(target, kind, payload, opts = {}) {
    sendManagerMessage(this.name, target, kind, payload, opts);
    busEmit('manager.message', {
      from: this.name,
      to: target,
      kind,
      severity: opts.severity || 'info',
      title: opts.title,
      payload,
    });
    if (opts.severity === 'error' || opts.severity === 'critical') {
      this.log.warn(`→ ${target}: ${opts.title || kind}`);
    }
  }

  broadcast(kind, payload, opts = {}) {
    this.send('broadcast', kind, payload, opts);
  }

  /* ----------------------------- shared memory ---------------------------- */
  // Managers write insights the whole fleet can read.

  /**
   * @param {string} kind
   * @param {string} title
   * @param {string} content
   * @param {string|null} scope  where this belongs. Defaults to this manager's own scope.
   *
   * The default is deliberately private, and that is the point of the parameter. `recall()` reads
   * `global` plus the scopes a caller asks for — an agent asks for `agent:<id>` and `area:<x>` — so
   * anything written under `manager:<name>` is visible on the Memory page and to nobody else.
   * Findings that the fleet should act on have to be written where the fleet looks, which is what
   * `broadcast()` does.
   */
  remember(kind, title, content = '', scope = null, source = `manager:${this.name}`) {
    try {
      memRemember({ scope: scope || `manager:${this.name}`, kind, title, content, source });
    } catch {
      /* memory is best-effort */
    }
  }

  /* --------------------------- decision network --------------------------- */
  // Every manager can consult the learned (agent × area) competence graph to make
  // smarter calls — reroute work away from a failing pairing, flag a weak specialist,
  // double down on a strong one.

  decisions() {
    try {
      return networkSnapshot();
    } catch {
      return { agents: [], strong: [], weak: [] };
    }
  }
}
