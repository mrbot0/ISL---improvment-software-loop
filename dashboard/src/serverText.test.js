import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { figuresOf, sentencesOf } from './test/serverSentences.js';
import { FIGURES, NOT_FIGURES } from './components/fleet/ManagerCard.jsx';
import { say } from './serverText.js';
import { setLocale } from './i18n.js';
import SAID from './i18n/it/server.js';
import REFUSED from './i18n/it/serverErrors.js';
import REASONS from './i18n/it/serverReasons.js';
import { KINDS } from '../../src/platform/projectQuestions.js';
import { REASONS as WHY_NOT } from '../../src/keep/decide.js';

const IT = { ...SAID, ...REFUSED, ...REASONS };

const SERVER = path.resolve(__dirname, '../../src');
const read = (file) => fs.readFileSync(path.join(SERVER, file), 'utf8');

/** The files whose sentences end up on a page as they are written. */
const list = (dir) => fs.readdirSync(path.join(SERVER, dir)).filter((f) => f.endsWith('.js')).map((f) => `${dir}/${f}`);
const SPEAKERS = [
  ...list('managers'), 'bestpractices/complianceManager.js', 'context/contextManager.js',
  'deploy/deployManager.js', 'reliability/reliabilityManager.js', 'services/contracts.js',
];

/** Written for the log, or for a model: no page shows them. */
const NOT_SHOWN = [
  /^You are (a|an|the) /, /\n/, /^[A-Z][A-Z :{}\d]+$/, /^\{0\}: facts about this application/, /^What is between the markers/, /^must keep working\./, /^something or to run/, /<<<|>>>/,
  /^(Product directories|Prisma schema|Top-level entries|What it is|Key flows|Watch out): /, /^Your area — /, /^\(no /, /^No project context available/, /^provided change$/, /^no recent code change/,
  /^handler for /, /^shareFinding failed/, /^answering \{0\} on /, /consecutive failures — alerting/, /^seeded /, /^dispatched \{0\} for/, /^could not restart on/,
  /^(check|profile generation|question generation|doc-updater|terraform drift check|auto drift check) failed/, /^checked \{0\} file/, /^documentation (check incomplete|verified)/, /^post-merge doc check/,
  /^(SELECT|INSERT INTO|UPDATE) /, /^regular look$/, /^look (at the database|for what is exposed)$/, /^id = /, /^The table \{0\} of the running database has no column/, /^could not do what it advised/,
  // For the agent, in the language of its instructions: the page shows them as they will be given.
  /^(Work mostly on|Leave \{0\} alone: your|Before you propose anything, make sure|Learned from your last)/,
  /^defined \{0\} release strategy/, /^terraform drift check/, /^checking terraform/, /^Unknown (signal|agent|manager)/, /^manager \{0\} (dis|en)abled/, /^Applied fix/, /^applied signal/,
];

/** The files behind the buttons: what they refuse is shown to whoever pressed one. */
/** A program reads what these say: the directory of the company, and the record of why a sign-in was not believed. */
const TOLD_TO_PROGRAMS = ['platform/scim.js', 'platform/jwt.js'];
const REFUSERS = [
  ...list('platform').filter((f) => !TOLD_TO_PROGRAMS.includes(f)), ...list('platform/routes'), ...list('core'), ...list('runtime'), ...list('connect'), 'server.js', ...list('bench'), 'agents/custom.js', 'agents/requests.js', 'agents/trials.js', 'workbench/looks.js', 'orchestrator.js', 'files.js', 'workbench/treeCleaner.js',
  ...['engine', 'parkWork', 'promote', 'promoteAgent', 'promoteRisk', 'refactorPlan'].map((f) => `iteration/${f}.js`), 'bestpractices/bestPracticesDb.js', 'context/contextDb.js', 'context/glossary.js', 'iteration/goal.js', 'reliability/reliabilityManager.js',
  ...['copy', 'postgres', 'store'].map((f) => `keep/${f}.js`),
];
/** The files whose answers explain themselves: why a release stops, why a measure is missing. */
const EXPLAINERS = [
  ...list('deploy'), ...list('platform/routes'), ...list('runtime'), 'orchestrator.js', 'workbench/treeCleaner.js', 'workbench/workbench.js',
  ...['featureRoutes', 'hashChain', 'inbox', 'rbac'].map((f) => `platform/${f}.js`),
  ...['autonomy', 'containerEngine', 'costMeter', 'decisionNetwork', 'evalHarness', 'evidencePack', 'governance', 'modelAssignments', 'modelPull', 'modelRouting', 'models', 'reviewQueue'].map((f) => `core/${f}.js`),
  ...list('iteration'),
];
/** Told to a model or to the log, or shown in the words of `failureWords.js`. */
const NOT_EXPLAINED = [/^\{0\} hidden, default=/];

/** The files that leave a notification, or write a message that goes out: what is in it, and nothing else of the file. */
const NOTIFIERS = [
  'connect/digestSender.js', 'connect/forwarding.js', 'connect/webhooks.js', 'platform/housekeeping.js',
  ...['controller', 'egress', 'reviewQueue', 'untrusted'].map((f) => `core/${f}.js`), 'deploy/dora.js', ...['engine', 'parkWork', 'promote'].map((f) => `iteration/${f}.js`),
];

/** Mistakes of the program or of an agent, never of the person at the page. */
const NOT_FOR_PEOPLE = [/openProjectDb\(\)/, /^a job needs a kind$/, /^refusing to write/, /^fix looks truncated/, /^no id_token$/, /^(it is in use|it was not written well|another program has it open)$/];

/** Kept with the figures but not one of them: the card leaves out what is not a number, a word or a yes. */
const LISTS = new Set(['bestAgent', 'clouds', 'docTypes', 'graph', 'hotFiles', 'models', 'ranked', 'terraformProviders', 'topCluster', 'weakest', 'worstAgent']);

afterEach(() => setLocale('en'));

describe('what the server writes', () => {
  it('why a machine cannot take its turn has its Italian', () => {
    expect(Object.values(WHY_NOT).filter((s) => !(s in IT))).toEqual([]);
  });

  it.each(SPEAKERS)('%s: every sentence a page can show has its Italian', (file) => {
    const missing = sentencesOf(read(file)).filter((s) => !(s in IT) && !NOT_SHOWN.some((re) => re.test(s)));
    expect(missing).toEqual([]);
  });

  it.each(REFUSERS)('%s: every refusal has its Italian', (file) => {
    const missing = sentencesOf(read(file), { errorsOnly: true }).filter((s) => !(s in IT) && !NOT_FOR_PEOPLE.some((re) => re.test(s)));
    expect(missing).toEqual([]);
  });

  it.each(EXPLAINERS)('%s: every explanation has its Italian', (file) => {
    const missing = sentencesOf(read(file), { reasonsOnly: true }).filter((s) => !(s in IT) && !NOT_EXPLAINED.some((re) => re.test(s)));
    expect(missing).toEqual([]);
  });

  it.each(NOTIFIERS)('%s: every notification has its Italian', (file) => {
    const notices = sentencesOf(read(file), { noticesOnly: true });
    expect(notices.length).toBeGreaterThan(0);
    expect(notices.filter((s) => !(s in IT))).toEqual([]);
  });

  it('what is asked when a project is added has its Italian', () => {
    const asked = Object.values(KINDS).flat().flatMap((q) => [q.question, q.hint, ...(q.choices ?? [])]).filter(Boolean);
    expect(asked.filter((s) => !(s in IT))).toEqual([]);
  });

  it('what is said of two attempts, of an exercise and of a trial has its Italian', () => {
    const written = [
      ...[...read('iteration/duel.js').matchAll(/'((?:the|fewer|no|nothing|neither) [^'\n]{12,})'/g)].map((m) => m[1]),
      ...[...read('bench/tasks.js').matchAll(/^    id: '\w+', title: '([^']+)'/gm)].map((m) => m[1]),
      ...[...read('bench/marks.js').matchAll(/note: ['`]([^'`]+)['`]/g)].map((m) => m[1]),
      ...[...read('workbench/looks.js').matchAll(/(?:none\(|return |why: |detail = [^?]+\? |: )['`]((?:the|there|no|\$\{looks\.length\} pictures) [^'`]{6,})['`]/g)].map((m) => m[1]).filter((s) => !/^nothing wrong that/.test(s)),
      ...[...read('workbench/measurePage.js').matchAll(/return `([^<`][^`]+)`/g)].map((m) => m[1]),
      ...[...read('connect/push.js').matchAll(/(?:return |title: |body: )'([A-Za-z][^']{12,})'/g)].map((m) => m[1]),
      ...list('connect').flatMap((f) => [...read(f).matchAll(/(?:wrongPlace: |OWNER_NAME = )'([^']+)'/g)].map((m) => m[1])),
      ...[...read('deploy/productionSignal.js').matchAll(/reasons\.push\(`([^`]+)`/g)].map((m) => m[1]),
      ...[...read('deploy/dora.js').matchAll(/reasons\.push\(`([^`]+)`/g)].map((m) => m[1]),
      ...[...read('deploy/undoRelease.js').matchAll(/\bno\(['`]([^'`]+)['`]/g)].map((m) => m[1]),
      ...[...read('agents/trials.js').matchAll(/`([^`]*(?:: the \w+ instructions stay|with the old ones\.))`/g)].map((m) => m[1]),
    ].map((s) => { let n = 0; return s.replace(/\$\{[^}]*\}/g, () => `{${n++}}`); });
    expect(written.length).toBeGreaterThan(30);
    expect(written.filter((s) => !(s in IT))).toEqual([]);
  });

  it('every figure a manager gives has a name', () => {
    const given = [...new Set(SPEAKERS.flatMap((file) => figuresOf(read(file))))];
    expect(given.length).toBeGreaterThan(50);
    expect(given.filter((k) => !FIGURES[k] && !NOT_FIGURES.has(k) && !LISTS.has(k))).toEqual([]);
  });

  it('knows what every agent does', () => {
    const descriptions = ['agents/registry.js', 'agents/specialists.js'].flatMap((f) => [...read(f).matchAll(/\bdescription: '((?:[^'\\]|\\.)*)'/g)].map((m) => m[1]));
    const team = /const TRADE = \{([\s\S]*?)\n\};/.exec(read('agents/teamWork.js'))[1];
    descriptions.push(...[...team.matchAll(/: '((?:[^'\\]|\\.)*)',/g)].map((m) => m[1]));
    descriptions.push(...fs.readdirSync(path.join(SERVER, 'agents/ours')).map((f) => /^description: ([^\r\n]*)/m.exec(read(`agents/ours/${f}`))[1]));
    expect(descriptions.length).toBeGreaterThan(100);
    expect(descriptions.filter((d) => !(d in IT))).toEqual([]);
  });

  it('fills the Italian with every part of the English', () => {
    const holes = (s) => (s.match(/\{\d\}/g) || []).sort().join();
    expect(Object.entries(IT).filter(([en, it]) => holes(en) !== holes(it)).map(([en]) => en)).toEqual([]);
  });
});

describe('say', () => {
  it('keeps names and numbers', () => {
    setLocale('it');
    expect(say('Loop armed (3/10 today). 7 iteration(s) committed.')).toBe('Ciclo pronto (3 su 10 oggi). Esecuzioni applicate: 7.');
  });

  it('translates a sentence inside another one, and after the name of who says it', () => {
    setLocale('it');
    expect(say('Critical task: Strengthen the compliance surface next.')).toBe('La cosa più importante: rafforzare la parte «buone pratiche».');
    expect(say('Context: Project context is ready')).toBe('Context: Il contesto del progetto è pronto');
  });

  it('chooses the longer of two sentences that both fit', () => {
    setLocale('it');
    expect(say('tests works with small: it is faster. The cause still has to be found by a person.')).toMatch(/^tests lavora con small: it is faster\./);
  });

  it('shows what it does not know, and says everything as it is in English', () => {
    setLocale('it');
    expect(say('Something nobody wrote down')).toBe('Something nobody wrote down');
    expect(say(null)).toBe(null);
    setLocale('en');
    expect(say('Loop stopped.')).toBe('Loop stopped.');
  });
});
