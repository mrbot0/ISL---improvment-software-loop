import fs from 'node:fs';
import path from 'node:path';
import { escalationFor, modelForAgent, recordAttempt } from '../core/modelAssignments.js';
import { createSandbox, removeWorktree, changedFiles, copyFiles, git, stageProductAndDiff } from '../sandbox/worktree.js';
import { planWaves, describeWaves, parallelism, whyWaiting } from '../core/scheduler.js';
import { mapLimit } from '../core/semaphore.js';
import { closeDuel, openDuel, settle } from './duel.js';
import { runTask, changeNote, readSource } from './implementer.js';
import { checkScope, scopeGateMode } from './scopeGate.js';
import { checkConflictMarkers } from './conflictGate.js';
import { fileAtBase } from './sandboxTools.js';
import { newDuplicateMembers } from './staticAnalysis.js';
import { emit } from '../bus.js';
import { log } from '../logger.js';

/**
 * IL CONTROLLO FRA UN'ONDA E L'ALTRA.
 *
 * Prima non ne girava nessuno: si verificava solo in `finalize`. La differenza non è accademica —
 * un identificatore mai legato introdotto nell'onda 1 arrivava in fondo alla iterazione, dove il
 * veto annulla TUTTO, anche le onde che non c'entravano, e il messaggio di fallimento diceva
 * soltanto "l'iterazione è fallita". Nessuno sapeva quale task incolpare.
 *
 * Qui, dopo ogni onda, l'accumulatore passa due gate DETERMINISTICI già in esercizio: i marcatori
 * di conflitto e lo scope. Nessun LLM — il costo è un `git diff` più due scansioni di testo, così
 * può girare sempre e nessuno lo disattiverà perché è lento.
 *
 * DECISIONE DI PROGETTO: registra e ATTRIBUISCE, non ferma. Le due alternative sono entrambe
 * peggiori. Fermare l'iterazione all'onda 1 butta via lavoro già pagato, e lo fa su un segnale che
 * non è definitivo: un nome non legato dall'onda 1 può essere GUARITO dall'onda 2, che aggiunge
 * l'helper mancante — ed è il motivo per cui `checkScope` è consultivo di default, sbaglia qualche
 * volta (~1.4% misurato). Proseguire in silenzio riporta esattamente al difetto di oggi. Quindi il
 * registro tiene, per ogni difetto, l'onda in cui è COMPARSO e l'ultima in cui è stato VISTO: i
 * difetti guariti cadono da sé, i sopravvissuti escono nel risultato con il task e l'agente che li
 * hanno introdotti. `finalize` continua a decidere SE committare; questo decide CHI nominare
 * quando non si committa.
 */

/** Identità stabile di un difetto: lo stesso nome nello stesso file è un difetto solo, non uno per onda. */
const defectKey = (d) => `${d.kind}:${d.file}:${d.name}`;

/** Come si nomina il colpevole in un log leggibile da un umano. */
const blame = (d) => (d.by ? `task ${d.by.index} "${d.by.title}" [${d.by.agent}]` : 'origin unknown');

/**
 * Passa i gate deterministici sull'accumulatore e attribuisce ciò che trova.
 *
 * Il diff arriva da `stageProductAndDiff`, lo stesso meccanismo che usano `finalize` e il
 * checkpoint di fine task: un secondo modo di calcolare il diff sarebbe un secondo modo di
 * sbagliarlo. Se git non collabora il controllo semplicemente non gira — un controllo non deve
 * diventare un nuovo modo di far fallire la iterazione.
 *
 * @param {string} accumulator  il worktree che tiene la modifica dell'intera iterazione
 * @param {{wave:number, owners:Map, ledger:Map, iterationId:any, logger:any}} ctx
 * @returns {{checked:boolean, fresh:Array}}  `fresh` = i difetti comparsi in QUESTA onda
 */
async function auditWave(accumulator, { wave, owners, ledger, iterationId, logger }) {
  /*
   * TUTTO DENTRO IL try, non solo la prima riga.
   *
   * La protezione copriva soltanto `stageProductAndDiff`. Fuori restavano `scopeGateMode()` — che
   * fa una lettura SQLite — `checkConflictMarkers`, `checkScope` (espressioni regolari pesanti su
   * ogni file cambiato) e l'attribuzione. Un'eccezione da uno qualunque di questi risaliva fuori da
   * `implementParallel`, attraversava `phase('implement')` e uccideva l'iterazione A META' DELLE
   * ONDE, dopo che il lavoro del modello era già stato pagato, con un messaggio che non riguardava
   * nessun task.
   *
   * Cioè esattamente il fallimento che questo controllo esiste per evitare, spostato dentro il
   * controllore. Il precedente sta a due file di distanza: `checkpointDiff` in engine.js avvolge
   * tutto e spiega perché deve farlo — un meccanismo di osservazione che abbatte ciò che osserva è
   * peggio della sua assenza.
   */
  try {
    const { diff } = await stageProductAndDiff(accumulator);
    if (!diff) return { checked: true, fresh: [] };

    const found = [];
    for (const f of checkConflictMarkers(diff).findings) {
      found.push({ kind: 'conflict', file: f.file, name: String(f.line).trim() });
    }
    // `off` è una scelta dell'operatore sullo scope gate e vale anche qui: nessun rumore su una
    // dimensione che ha deciso di non guardare. I marcatori di conflitto non hanno modalità.
    let scopeChecked = true;
    if (scopeGateMode() !== 'off') {
      const scope = checkScope(diff, { root: accumulator });
      /*
       * `checked: false` vuol dire "non ho potuto guardare" — nessun file in un linguaggio che
       * l'analizzatore capisce, oppure file illeggibili. Scambiarlo per "pulito" farebbe risultare
       * GUARITI tutti i difetti registrati prima, cancellandoli in silenzio: il filtro a valle
       * deduce la guarigione dall'assenza del difetto, e l'assenza di uno sguardo non è l'assenza
       * di un problema.
       */
      scopeChecked = scope.checked;
      for (const f of scope.findings) {
        found.push({ kind: f.kind === 'component' ? 'scope/component' : 'scope/call', file: f.file, name: f.name });
      }
    }

    // No mode here: a member defined twice loses its first definition whatever the operator prefers.
    for (const file of (await changedFiles(accumulator)).filter((f) => /\.(js|jsx|mjs|cjs)$/i.test(f))) {
      for (const d of newDuplicateMembers(file, fileAtBase(accumulator, file), readSource(accumulator, file))) {
        found.push({ kind: 'duplicate-member', file, name: `${d.cls}.${d.name}` });
      }
    }

    return { checked: scopeChecked, fresh: attributeFindings(found, { wave, owners, ledger }) };
  } catch (err) {
    logger?.debug?.(`wave ${wave}: check skipped (${err.message})`, { runId: iterationId });
    return { checked: false, fresh: [] };
  }
}

/**
 * Aggiorna il registro e restituisce i difetti COMPARSI in questa onda.
 *
 * Separata dall'IO perché è la parte che può sbagliare in modo silenzioso: un difetto imputato
 * all'onda sbagliata è peggio di nessuna imputazione. Un difetto già noto non viene ri-annunciato,
 * resta imputato all'onda che l'ha introdotto, e si limita ad aggiornare `lastSeen` — il campo da
 * cui si capisce, in fondo, se è stato guarito.
 */
export function attributeFindings(found, { wave, owners, ledger }) {
  const fresh = [];
  for (const f of found) {
    const key = defectKey(f);
    const known = ledger.get(key);
    if (known) {
      known.lastSeen = wave;
      continue;
    }
    const entry = { ...f, introducedIn: wave, lastSeen: wave, by: owners.get(f.file) || null };
    ledger.set(key, entry);
    fresh.push(entry);
  }
  return fresh;
}

/**
 * Run one attempt; if it is cut short, put the sandbox back as the attempt found it. Its half-made edits are
 * reported by nobody: alone in a wave they would land inside the work of the others, and a second attempt
 * would build on a file that is then left behind.
 */
export async function wholeOrNothing(root, attempt) {
  const read = (f) => { try { return fs.readFileSync(path.join(root, f)); } catch { return null; } };
  const was = new Map((await changedFiles(root)).map((f) => [f, read(f)]));
  try {
    return await attempt();
  } catch (err) {
    // Whatever goes wrong here, who called has to hear why the attempt ended: a limit reached is not a git error.
    const now = await changedFiles(root).catch((e) => { log.error('implement', `could not see what a stopped attempt left: ${e.message}`); return []; });
    for (const f of new Set([...was.keys(), ...now])) {
      try {
        const abs = path.join(root, f);
        if (was.get(f)) fs.writeFileSync(abs, was.get(f));
        else if (was.has(f) || fileAtBase(root, f) == null) fs.rmSync(abs, { force: true });
        else git(['checkout', '-q', 'HEAD', '--', f], root);
      } catch (e) { log.error('implement', `${f} could not be put back after a stopped attempt: ${e.message}`); }
    }
    throw err;
  }
}

/**
 * ONE TASK, WITH THE MODEL ITS MANAGER CHOSE — AND ONE SECOND CHANCE WITH A STRONGER ONE.
 *
 * A task that ends without an edit used to be simply lost: `runTask` has always accepted a `repair`
 * brief for a second attempt, and nothing ever passed one. A second attempt on the SAME model would
 * mostly repeat the first, so it happens only when a stronger model is installed — and at most once,
 * because a task that two models could not do is a task to re-plan, not to insist on.
 *
 * Every attempt is recorded. That ledger is what the managers read to choose the next time.
 */
export async function runWithEscalation({ task, iterationId, taskId = null, signal, logger = null, attempt, choose = modelForAgent, escalate = escalationFor, record = recordAttempt }) {
  const choice = choose(task.agent, task);
  if (choice.unavailable) {
    // Not an attempt: no model failed, so none gets it in its record.
    const why = `None of the models this agent may use is installed now (${choice.model})`;
    return { ok: false, summary: why, error: why, filesChanged: [], steps: 0, tokensIn: 0, tokensOut: 0, model: choice.model };
  }
  const once = async (model, repair) => {
    if (taskId != null) record({ taskId, iterationId, model });
    try {
      return await attempt({ model, ...(repair ? { repair } : {}) });
    } catch (err) {
      if (signal?.aborted || err.message === 'interrupted' || ['AbortError', 'EgressDenied', 'ModelNotApproved', 'BudgetReached'].includes(err.name)) throw err;
      return { ok: false, summary: err.message, error: err.message, filesChanged: [], steps: 0, tokensIn: 0, tokensOut: 0, model };
    }
  };

  const first = await once(choice.model);
  if (first.ok || signal?.aborted) return first;
  const stronger = escalate(task.agent, choice.model, { source: choice.source });
  if (!stronger) return first;

  logger?.info?.(`"${task.title}": ${choice.model} produced nothing — one more attempt with ${stronger}`, { runId: iterationId });
  emit('impl.escalated', { iterationId, title: task.title, agent: task.agent, from: choice.model, to: stronger, reason: first.error });
  const second = await once(stronger, { title: task.title, explanation: 'the previous attempt ended without a usable edit', detail: first.error });
  return {
    ...second,
    escalatedFrom: choice.model,
    steps: (first.steps || 0) + (second.steps || 0),
    tokensIn: (first.tokensIn || 0) + (second.tokensIn || 0),
    tokensOut: (first.tokensOut || 0) + (second.tokensOut || 0),
  };
}

/**
 * Parallel batch implementer.
 *
 * The old executor ran tasks one after another against a single sandbox. That is
 * simple and it is slow: an iteration with four tasks spent four times as long as
 * it needed to, because "add a rate limit to auth" and "paginate the listings
 * query" have nothing to do with each other and were still made to queue.
 *
 * Here, tasks are grouped into waves of mutually non-conflicting work (see
 * core/scheduler.js) and each wave runs concurrently, every task in its own
 * throwaway sandbox. Because no two tasks in a wave touch the same file, folding
 * their results back together is a copy, not a merge — there is no conflict to
 * resolve. Later waves are seeded with everything the earlier ones produced, so a
 * task that *does* depend on a previous edit still sees it.
 *
 * E ora sa anche COSA ha visto. Il codice viaggiava fra le onde, la conoscenza no: un agente
 * dell'onda 2 editava file già riscritti dall'onda 1 sapendo soltanto i TITOLI dei task altrui,
 * presi dal piano. Dopo ogni onda si costruisce il resoconto di ciò che è realmente cambiato —
 * quali file, da quale task, e quali export sono comparse, sparite o cambiate di firma — e lo si
 * passa alle onde successive accanto a `siblings`. È il difetto che la garanzia di non-collisione
 * non copriva: A cambia la firma in a.js, B la chiama da b.js, file diversi, nessuna collisione,
 * entrambi verdi, la combinazione rotta.
 *
 * The model itself remains the bottleneck and stays behind a semaphore (llmGate),
 * so widening parallelism never oversubscribes the GPU — it just means one task can
 * be running tests while another is thinking, which is exactly the win we want.
 */
export async function implementParallel({
  accumulator, // the sandbox that ends up holding the whole iteration's change
  base, // commit the sandboxes are cut from
  tasks,
  taskIds,
  iterationId,
  iterationBrief = null,
  maxParallel = 2,
  onTaskStart,
  onTaskFinish,
  onWaveFinish, // awaited: the work of a wave is in the accumulator and nobody is writing there
  signal,
  logger = log.for('implementer'),
}) {
  const waves = planWaves(tasks, maxParallel);
  const shape = parallelism(waves);
  const waits = whyWaiting(waves);
  const serialEstimate = tasks.length;

  emit('iteration.waves', {
    iterationId,
    waves: waves.map((w, i) => ({ wave: i + 1, tasks: w.map((x) => ({ index: x.index, title: x.task.title, agent: x.task.agent })) })),
    widest: shape.widest,
  });
  logger.info?.(
    `${tasks.length} task(s) → ${waves.length} wave(s), up to ${shape.widest} in parallel\n${describeWaves(waves)}`,
    { runId: iterationId },
  );

  const results = new Array(tasks.length);
  let tokensIn = 0;
  let tokensOut = 0;
  const startedAt = Date.now();
  let serialMs = 0; // summed task time — what a serial run would have cost

  // Chi ha scritto quale file, onda per onda. È l'unica cosa che trasforma "l'iterazione è
  // fallita" in "il task 3 ha rotto questo file": il file è il solo anello fra un finding del
  // gate e il task che lo ha prodotto.
  const owners = new Map(); // file → { wave, index, agent, title }
  const defects = new Map(); // defectKey → { kind, file, name, introducedIn, lastSeen, by }
  let lastAudited = 0; // ultima onda in cui il controllo è davvero girato

  // Cosa le onde già finite hanno REALMENTE cambiato, una riga per task. Non i titoli del piano:
  // i file toccati e il delta delle export. È ciò che le onde successive leggono nel prompt.
  const landed = [];
  // The other half of what a wave teaches: the tasks that did not make it, and why.
  const notLanded = []; // { ref, agent, title, why }

  for (let w = 0; w < waves.length; w++) {
    if (signal?.aborted) throw new Error('interrupted');
    const wave = waves[w];
    emit('iteration.wave_started', { iterationId, wave: w + 1, total: waves.length, tasks: wave.length });

    // Whatever previous waves produced must be visible to this one.
    const carry = await changedFiles(accumulator);
    // With the files goes what those waves learned. `handoffBlurb` keeps it short.
    const learned = {
      landed: [...landed],
      notLanded: [...notLanded],
      defects: [...defects.values()].filter((d) => d.lastSeen === lastAudited),
    };
    // Which task of this wave already folded which file. See the fold below.
    const folded = new Map();

    const outcomes = await mapLimit(wave, wave.length, async ({ task, index }) => {
      if (signal?.aborted) throw new Error('interrupted');

      // A wave of one doesn't need its own sandbox — work straight in the accumulator.
      const solo = wave.length === 1;
      const root = solo ? accumulator : await createSandbox([], base);
      if (!solo && carry.length) copyFiles(accumulator, root, carry);

      const t0 = Date.now();
      onTaskStart?.({ index, task, wave: w + 1 });
      emit('impl.task_started', { iterationId, taskId: taskIds?.[index] ?? null, index: index + 1, total: tasks.length, title: task.title, kind: task.kind, agent: task.agent, wave: w + 1 });

      // The peers this task runs beside: every other task in the iteration. The
      // Context Agent turns this into "what the rest of the fleet is doing now".
      const siblings = tasks.filter((_, j) => j !== index).map((t) => ({ agent: t.agent, title: t.title, area: t.area }));
      const beside = wave.filter((x) => x.index !== index)
        .map(({ task: t }) => ({ agent: t.agent, title: t.title, files: [...new Set([...(t.files || []), ...(t.newFiles || [])])] }));

      // Lo stato dei file dichiarati PRIMA dell'edit, per poter dire dopo cosa è cambiato. Si
      // cattura adesso perché in un'onda di uno `root` È l'accumulatore: dopo, il "prima" non
      // esiste più da nessuna parte.
      const before = new Map();
      for (const rel of new Set([...(task.files || []), ...(task.newFiles || [])])) before.set(rel, readSource(root, rel));

      let duel = null;
      try {
        duel = await openDuel({ task, base, root });
        const attempt = (where, extra) => wholeOrNothing(where, () => runTask(where, task, { iterationId, taskId: taskIds?.[index], signal, iterationBrief, siblings, colleagues: tasks.filter((_, j) => j !== index), handoff: { ...learned, beside }, ...extra }));
        let r = await runWithEscalation({ task, iterationId, taskId: taskIds?.[index], signal, logger, attempt: (extra) => attempt(root, extra) });
        if (duel) r = await settle(duel, { first: r, root, task, taskId: taskIds?.[index], iterationId, signal, attempt });
        r.ms = Date.now() - t0;

        /*
         * Cosa questo task ha realmente fatto. Calcolato PRIMA del fold: dopo la copia
         * l'accumulatore non ha più la versione precedente, e per un file non dichiarato è l'unico
         * posto da cui leggerla (in un'onda di uno la si è catturata sopra). `undefined` significa
         * "non lo sappiamo", e allora si riporta solo il nome del file: una firma inventata è
         * peggio del silenzio, perché un agente le crede.
         */
        r.note = changeNote({
          task,
          files: r.filesChanged,
          before: (rel) => (before.has(rel) ? before.get(rel) : solo ? undefined : readSource(accumulator, rel)),
          after: (rel) => readSource(root, rel),
          said: r.filesChanged.length ? r.summary : null,
        });

        // Fold this task's edits into the accumulator. No other task in this wave DECLARED any of
        // these files, but a task can also change one nobody declared, and two can choose the same.
        // The second copy would erase the first without a word, so the second task does not land.
        const taken = solo ? undefined : r.filesChanged.find((f) => folded.has(f));
        if (taken) {
          const why = `${taken} was also changed by "${folded.get(taken)}", which ran at the same time and landed first. `
            + `Nothing of this task was kept: plan it after that one, with ${taken} among its files`;
          return { ...r, ok: false, note: null, filesChanged: [], summary: why, error: why };
        }
        if (!solo && r.filesChanged.length) copyFiles(root, accumulator, r.filesChanged);
        for (const f of r.filesChanged) folded.set(f, task.title);

        return r;
      } finally {
        await closeDuel(duel);
        if (!solo) await removeWorktree(root);
      }
    });

    // Record the wave.
    let waveMs = 0;
    outcomes.forEach((o, i) => {
      const { task, index } = wave[i];
      const r = o.ok
        ? o.value
        : { ok: false, summary: o.error?.message || 'task failed', filesChanged: [], steps: 0, tokensIn: 0, tokensOut: 0, ms: 0, error: o.error?.message };

      // An interruption is not a task failure — it must abort the whole iteration.
      if (!o.ok && o.error?.message === 'interrupted') throw o.error;

      results[index] = r;
      // Solo i task riusciti: un task che non ha scritto niente non ha niente da raccontare, e un
      // resoconto che elenca lavoro mai avvenuto è peggio di un resoconto assente.
      if (r.ok && r.note) landed.push(r.note);
      if (!r.ok) notLanded.push({ ref: task.ref, agent: task.agent, title: task.title, why: r.error || r.summary });
      tokensIn += r.tokensIn || 0;
      tokensOut += r.tokensOut || 0;
      serialMs += r.ms || 0;
      waveMs = Math.max(waveMs, r.ms || 0);

      onTaskFinish?.({ index, task, result: r, wave: w + 1, taskId: taskIds?.[index] });
      emit('impl.task_finished', {
        iterationId,
        taskId: taskIds?.[index] ?? null,
        index: index + 1,
        title: task.title,
        ok: r.ok,
        files: r.filesChanged.length,
        agent: task.agent,
        wave: w + 1,
        ms: r.ms,
      });
    });

    await onWaveFinish?.();

    /* --------------------- controllo di fine onda --------------------- */
    for (const { task, index } of wave) {
      for (const f of results[index]?.filesChanged || []) {
        owners.set(f, { wave: w + 1, index: index + 1, agent: task.agent, title: task.title });
      }
    }
    const audit = await auditWave(accumulator, { wave: w + 1, owners, ledger: defects, iterationId, logger });
    if (audit.checked) lastAudited = w + 1;
    if (audit.fresh.length) {
      emit('iteration.wave_defects', {
        iterationId,
        wave: w + 1,
        total: waves.length,
        defects: audit.fresh.map((d) => ({
          kind: d.kind,
          file: d.file,
          name: d.name,
          agent: d.by?.agent ?? null,
          task: d.by?.title ?? null,
          index: d.by?.index ?? null,
        })),
      });
      // Il log è la copia che sopravvive: l'evento è live per la dashboard, questa riga resta.
      logger.warn?.(
        `wave ${w + 1}/${waves.length}: ${audit.fresh.length} new defect(s) — ` +
          audit.fresh.slice(0, 5).map((d) => `${d.kind} ${d.name} (${d.file}) ← ${blame(d)}`).join('; ') +
          (audit.fresh.length > 5 ? ', …' : '') +
          ' · the run goes on, a later wave can still repair it',
        { runId: iterationId },
      );
    }

    emit('iteration.wave_finished', { iterationId, wave: w + 1, ms: waveMs, defects: audit.fresh.length });
  }

  const wallMs = Date.now() - startedAt;
  const savedMs = Math.max(0, serialMs - wallMs);
  const done = results.filter((r) => r?.ok).length;
  const touched = new Set();
  results.forEach((r) => r?.filesChanged?.forEach((f) => touched.add(f)));

  /*
   * Sopravvive solo ciò che l'ULTIMO controllo ha ancora visto.
   *
   * Un difetto comparso nell'onda 1 e assente nell'onda 2 è stato guarito — tipicamente dal task
   * che ha aggiunto l'helper che mancava — e imputarlo a qualcuno sarebbe un'accusa falsa, cioè la
   * strada più breve perché questo controllo venga ignorato. L'ordine è quello di scoperta, quindi
   * il primo elemento è il più antico: è quello da nominare.
   */
  const waveDefects = lastAudited
    ? [...defects.values()]
        .filter((d) => d.lastSeen === lastAudited)
        .map((d) => ({
          kind: d.kind,
          file: d.file,
          name: d.name,
          wave: d.introducedIn,
          index: d.by?.index ?? null,
          task: d.by?.title ?? null,
          agent: d.by?.agent ?? null,
        }))
    : [];
  const blameLine = waveDefects.length
    ? ` · ${waveDefects.length} defect(s) found by the checks still there, the first introduced in wave ` +
      `${waveDefects[0].wave}${waveDefects[0].task ? ` by task ${waveDefects[0].index} "${waveDefects[0].task}"` : ''}`
    : '';

  logger.info?.(
    `${done}/${tasks.length} task(s) landed · ${touched.size} file(s) · ` +
      `${Math.round(wallMs / 1000)}s wall vs ~${Math.round(serialMs / 1000)}s serial (saved ~${Math.round(savedMs / 1000)}s)` +
      blameLine,
    { runId: iterationId },
  );

  return {
    results,
    touched: [...touched],
    waves: waves.map((w, i) => ({ wave: i + 1, tasks: w.map((x) => x.index), waits: waits.filter((x) => w.some((y) => y.index === x.index)) })),
    summary:
      `${done}/${tasks.length} task(s) applied · ${touched.size} file(s) changed · ${waves.length} wave(s), ` +
      `~${Math.round(savedMs / 1000)}s saved by running in parallel${blameLine}`,
    // Chi ha introdotto cosa: `finalize` ha il diff e il veto, non il nome del task.
    waveDefects,
    savedMs,
    wallMs,
    serialMs,
    serialEstimate,
    tokensIn,
    tokensOut,
  };
}
