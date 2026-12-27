import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { setLocale } from '../../i18n.js';
import IT from '../../i18n.it.js';
import { explainReason, reasonsOf } from './reviewReasons.js';
import { DIFFERENCE } from './differences.js';
import { RUN_STATUS, TRIGGER } from './states.js';
import { stage, timeline } from './flowEvents.js';
import { pastAttempts } from './SimilarChanges.jsx';
import { FILLED, failureText } from './failureWords.js';
import { SENTENCES } from '../../../../src/core/failure.js';

const SRC = join(process.cwd(), 'src');
afterEach(() => setLocale('en'));

describe('the labels kept in tables', () => {
  // `untranslated.test.js` reads what is passed to tr(); a label in a table reaches tr() only when drawn.
  const files = [
    ...readdirSync(join(SRC, 'components/runs')).filter((f) => /\.jsx?$/.test(f) && !/\.test\./.test(f)).map((f) => `components/runs/${f}`),
    ...['Runs', 'Iterations', 'Flow', 'Summary', 'Review', 'Notifications'].map((v) => `views/${v}.jsx`),
    ...['ReviewInbox', 'ProposalList', 'ProposalDetail', 'GateRecord', 'DiffViewer'].map((c) => `components/${c}.jsx`),
  ];
  const labels = files.flatMap((f) => [...readFileSync(join(SRC, f), 'utf8').matchAll(/\b(?:label|hint|what|title|none|verdict): '((?:[^'\\]|\\.)+)'/g)].map((m) => m[1].replace(/\\'/g, "'")));

  it('all have their Italian', () => {
    expect(labels.length).toBeGreaterThan(60);
    const missing = [...labels, ...Object.values(DIFFERENCE), ...Object.values(RUN_STATUS), ...Object.values(TRIGGER)].filter((k) => !(k in IT));
    expect([...new Set(missing)]).toEqual([]);
  });
});

describe('why a change waits', () => {
  // The sentences the server writes: src/core/reviewQueue.js, src/iteration/contractDiff.js, src/core/policy.js.
  const cases = [
    ['touches a sensitive area (auth / payment / migration)', /delicate part/],
    ['high blast radius (31 dependents)', /^31 other files depend/],
    ['high blast radius (1 dependents)', /^1 other file depends/],
    ['high blast radius (? dependents)', /^A lot of other code/],
    ['moderate blast radius', /^Some other files/],
    ['large diff (14 files, +620)', /14 files and 620 new lines/],
    ['agent on probation (20% land rate over 5)', /20% of its 5 attempts/],
    ['agent on probation (0% land rate over 0)', /new: it has no history/],
    ['stabilise mode: codebase health is dropping — auto-land suspended', /health of the code is dropping/],
    ['1 declared breaking contract change(s) — route-removed: GET /x', /The plan said so/],
    ['2 behavioural contract change(s) — a; b', /may behave differently/],
    ['the plan removes public items on purpose (src/fees.js#fee)', /removes on purpose/],
    ['policy no-friday: nothing on Friday', /Your rule "no-friday"/],
    ['low-risk change by a trusted agent', /earned trust/],
  ];
  it.each(cases)('%s', (reason, plain) => expect(explainReason(reason).text).toMatch(plain));

  // Read from the server's own source, so a reworded sentence or a new kind fails here and not on the reviewer's screen.
  const server = (f) => readFileSync(join(process.cwd(), '..', 'src', f), 'utf8');
  it('knows every reason the server can write', () => {
    const written = [...(server('core/reviewQueue.js') + server('iteration/contractDiff.js')).matchAll(/(?:reasons\.push\(|\? |: )(['`])((?:(?!\1).)*(?:sensitive area|blast radius|large diff|on probation|stabilise mode:|low-risk change|contract change|removes public items)(?:(?!\1).)*)\1/g)]
      .map((m) => m[2].replace(/\$\{(?:[^{}]|\{[^}]*\})*\}/g, '3'));
    expect(written.length).toBeGreaterThanOrEqual(10);
    expect(written.filter((r) => explainReason(r).text === r)).toEqual([]);
  });

  it('has words for every difference the server can find', () => {
    const kinds = [...server('iteration/contractDiff.js').matchAll(/'((?:route|mount|module|exports|table|column|enum|graphql)-[a-z-]+)'/g)].map((m) => m[1]);
    expect(kinds.length).toBeGreaterThan(15);
    expect([...new Set(kinds)].filter((k) => !DIFFERENCE[k])).toEqual([]);
  });

  it('names what breaks, in words', () => {
    const r = explainReason('UNDECLARED breaking contract change(s) (2) — route-removed: GET /orders; column-dropped: Order.total');
    expect(r.text).toMatch(/the plan did not say so/);
    expect(r.detail).toBe('Address removed: GET /orders; Column removed: Order.total');
  });

  it('shows a reason it does not know as it is, and never says nothing', () => {
    expect(explainReason('something added later').text).toBe('something added later');
    expect(reasonsOf({ reasons: [] })[0].text).toMatch(/No reason/);
  });

  it('speaks Italian', () => {
    setLocale('it');
    expect(explainReason('large diff (14 files, +620)').text).toBe('È una modifica grande: 14 file e 620 righe nuove.');
  });
});

describe('why a run failed', () => {
  // The other sentences are written by the server itself, when it finds a run it did not finish.
  const db = readFileSync(join(process.cwd(), '..', 'src/db_iteration.js'), 'utf8');
  const atRestart = [...db.matchAll(/failure_(?:title|explanation|remedy) = '([^'?]+)'/g)].map((m) => m[1]);

  it('has the Italian of every sentence the server can write', () => {
    expect(SENTENCES.length).toBeGreaterThan(60);
    expect(atRestart).toHaveLength(3);
    expect([...SENTENCES, ...atRestart].filter((s) => !(s in IT))).toEqual([]);
  });

  it('knows each sentence with something filled in, and fills the Italian with it', () => {
    expect([...FILLED].sort()).toEqual(SENTENCES.filter((s) => /\{\w+\}/.test(s)).sort());
    setLocale('it');
    const said = failureText(FILLED[0].replace('{phase}', 'implement').replace('{message}', 'a {phase}\n"odd" one.'));
    expect(said).toMatch(/nel passo Scrittura .*“a \{phase\}\n"odd" one\.”/s);
    expect(failureText(FILLED[1].replace('{phase}', 'review'))).toMatch(/dal passo “Revisione”/);
  });

  it('shows what it does not know as it is, and nothing where there is nothing', () => {
    expect(failureText('A sentence of an older version')).toBe('A sentence of an older version');
    expect([failureText(null), failureText(undefined)]).toEqual([null, undefined]);
  });
});

describe('the timeline', () => {
  it('drops what says nothing and keeps every failure', () => {
    expect(stage({ type: 'control.tick', backpressure: true })).toBe(null);
    expect(stage({ type: 'something.new' })).toBe(null);
    expect(stage({ type: 'iteration.phase', phase: 'test', status: 'error', summary: '3 red' })).toMatchObject({ text: 'Tests: failed', sub: '3 red' });
  });

  it('says who refused a task that never had a number', () => {
    expect(stage({ type: 'impl.task_finished', ok: false, files: 0, title: 'T', reason: 'outside the project' })).toMatchObject({ text: 'A task was refused', sub: 'outside the project' });
  });

  it('gives a folded group the time and the file of its last member', () => {
    const [line] = timeline([1, 2, 3].map((ts) => ({ type: 'impl.tool', ts, tool: 'edit', path: `f${ts}`, taskTitle: 'T' })));
    expect(line).toMatchObject({ count: 3, e: { ts: 3 }, s: { sub: 'f3' } });
  });
});

describe('similar past changes', () => {
  const runs = [
    { id: 9, planTitle: 'Speed up search', status: 'committed', scores: { total: 90 }, filesChanged: 2 },
    { id: 7, planTitle: 'speed up search ', status: 'rolled_back', scores: { total: 40 }, filesChanged: 3 },
    { id: 5, planTitle: 'Another thing', status: 'promoted' },
  ];
  const changes = [{ id: '9', title: 'Speed up search', score: 90, files: 2 }, { id: '5', title: 'Another thing', score: 80, files: 1 }];

  it('leaves out the run itself, and adds the attempts that did not land', () => {
    const found = pastAttempts({ title: 'Speed up search', runId: 9, runs, changes });
    expect(found.map((c) => [c.id, c.status])).toEqual([[7, 'rolled_back'], [5, 'promoted']]);
  });

  it('takes a landed change older than the list as committed', () => {
    expect(pastAttempts({ title: 'x', runId: 1, runs: [], changes })[0]).toMatchObject({ id: 9, status: 'committed' });
  });
});
