/**
 * WHERE EVERY NUMBER COMES FROM, in words. Each card for a number names one of these (a test checks it), so none is left
 * without an answer to "says who?".
 *
 *   how    how it is worked out, as the server does it
 *   page   the page that has all of it
 *   now    when it is from, for what has no date of its own; left out, it is worked out at the moment one looks
 */
const LAST_CHECK = 'It is from the last check: its date is on this page.';
const FROM_RUNS = 'It counts the runs that began in the period.';

export const ABOUT = {
  // the code
  health: { how: 'From 0 to 100, measured on the files: how little code is in files of 500 lines and more, how simple it is, how many test files there are, and whether files have a sensible size.', page: 'health' },
  'health-mean': { how: 'The average of the last health measured in each project you can see. A project never measured is left out.', page: 'portfolio', now: 'Each project is measured after a run that changes its code.' },
  coverage: { how: 'Of the lines of the project, how many the tests go through when they run.', page: 'health', now: 'It is from the last time the tests were measured.' },
  'debt-time': { how: 'What the checks found, each thing with the time it usually takes to put right: big files, tangled functions, notes left in the code, rules broken, lines without tests, vulnerabilities.', page: 'debt' },
  'debt-money': { how: 'The time to put it right, multiplied by the cost of an hour of work of your company.', page: 'returns' },
  'debt-letter': { how: 'The time to put it right compared with what writing the code cost: A up to 5%, B up to 10%, C up to 20%, D up to 50%, E beyond.', page: 'debt' },
  lines: { how: 'The lines of the files of code, without the tests.', page: 'health' },

  // the runs
  'kept-share': { how: 'Of the runs of the period that have ended, how many left their changes in the code.', page: 'analytics', now: FROM_RUNS },
  score: { how: 'The checks give each run from 0 to 100. This is the average of the runs that have a score.', page: 'kpi', now: FROM_RUNS },
  'score-landed': { how: 'The checks give each run from 0 to 100. This is the average of the ones whose changes stayed.', page: 'kpi', now: FROM_RUNS },
  duration: { how: 'From the start of a run to its end. It is the one in the middle, so that a single endless run does not change it.', page: 'analytics', now: FROM_RUNS },
  'weakest-check': { how: 'The check that gave the lowest marks, on average, to the runs of the period.', page: 'kpi', now: FROM_RUNS },
  'undone-runs': { how: 'The runs whose changes were taken back because a check did not accept them.', page: 'runs', now: FROM_RUNS },
  'early-runs': { how: 'The runs that did not get to the end: somebody or something stopped them, or an error did.', page: 'runs', now: FROM_RUNS },
  landed: { how: 'The changes that ISL put in the code and that nobody undid afterwards, in every project you can see.', page: 'returns' },
  'landed-here': { how: 'The changes that ISL put in the code of this project.', page: 'iterations' },
  'files-changed': { how: 'The files of each change added up: a file changed twice counts twice.', page: 'iterations' },
  'lines-changed': { how: 'The lines added and the lines removed by the changes in the list.', page: 'iterations' },

  // what it is worth
  hours: { how: 'An estimate: some minutes for each change that was kept and an hour for so many lines added, less the time people spent on reviews. The figures of your company are on the page of the economic return.', page: 'returns' },
  worth: { how: 'The hours saved, multiplied by the cost of an hour of work of your company.', page: 'returns' },
  cost: { how: 'What the models were paid for the tokens they used, at the prices set in Policy, and the hours of this computer if they have a cost.', page: 'returns' },
  'undone-later': { how: 'Of the changes that went in the code, how many somebody undid afterwards.', page: 'returns' },
  tokens: { how: 'What was sent to the models and what they answered, added up over every call.', page: 'telemetry' },
  calls: { how: 'Every time ISL asked something of a model, also when it did not answer.', page: 'telemetry' },
  'model-time': { how: 'The time the models took to answer, added up. Two at work together count twice.', page: 'telemetry' },
  'model-cost': { how: 'The tokens of each model at its price. The calls to a model without a price are not in it.', page: 'governance' },
  spent: { how: 'The tokens of each model at its price, since the limit started counting.', page: 'telemetry' },
  'tokens-used': { how: 'The tokens sent and received since the limit started counting.', page: 'telemetry' },
  forecast: { how: 'A straight line: what was used until now, as if it went on at the same pace until the end.', page: 'telemetry' },

  // what waits
  waiting: { how: 'The changes to review and the questions to answer, added up over the projects you can see.', page: 'inbox' },
  'to-review': { how: 'The changes in the review queue that nobody has decided yet.', page: 'review' },
  'critical-proposals': { how: 'The proposals of the agents judged of critical risk that nobody has decided yet.', page: 'proposals' },
  'to-improve': { how: 'The functions in the backlog that are still to be worked on.', page: 'backlog' },
  'to-build': { how: 'The features in the backlog that are still to be built.', page: 'backlog' },
  'document-problems': { how: 'What ISL found missing or wrong when it read the documents of the project.', page: 'context' },

  // security, rules
  refused: { how: 'The changes that contained a secret, destroyed something or weakened a protection, and were refused.', page: 'security' },
  warnings: { how: 'What the security check wrote about the latest changes, refused or not.', page: 'security' },
  vulnerabilities: { how: 'The dependencies of the project looked up, version by version, in the public list of known vulnerabilities.', page: 'security', now: LAST_CHECK },
  'rules-score': { how: '100, less something for every rule found broken: more for the serious ones.', page: 'compliance', now: LAST_CHECK },
  'rules-broken': { how: 'The broken rules found by the checks and not yet put right.', page: 'compliance' },
  'files-read': { how: 'The files a model read in the last check. A few at a time: the ones not read for longest come first.', page: 'compliance', now: LAST_CHECK },
  'last-check': { how: 'When the last check of the rules ended.', page: 'compliance', now: 'ISL also starts one by itself, every two weeks.' },
  'everybody-can-use': { how: 'The places in the files of the interface where this problem was found by reading them.', page: 'compliance' },

  // ISL itself
  reliability: { how: '100, less 3 for every error of the last 24 hours, 8 for every open anomaly and 5 for every run that failed among the last 20.', page: 'reliability' },
  'errors-day': { how: 'The errors that ISL wrote down in the last 24 hours, whatever caused them.', page: 'logs' },
  anomalies: { how: 'What does not look like the usual, and that nobody has closed yet.', page: 'reliability' },
  suggestions: { how: 'What ISL proposes to change in its own settings, waiting for a yes or a no.', page: 'reliability' },
  users: { how: 'The accounts of this ISL, also the ones that are switched off.', page: 'admin' },
  administrators: { how: 'The accounts that can do everything in ISL.', page: 'admin' },
  invited: { how: 'The accounts created for somebody who has not signed in yet.', page: 'admin' },
  projects: { how: 'The projects known to this ISL.', page: 'projects' },

  // the application of the project
  services: { how: 'The folders of the repository that hold a part able to run by itself.', page: 'services' },
  'services-health': { how: '100 for each service, less something for each weak point found where it meets the others. This is the average.', page: 'services' },
  'no-code': { how: 'The services that have a folder and no code in it.', page: 'services' },
  'weak-points': { how: 'What was found reading the calls between the services: errors hidden, time limits missing and the like.', page: 'services' },
  clouds: { how: 'The clouds named in the files of the project.', page: 'cloud' },
  'terraform-files': { how: 'The Terraform files found in the project.', page: 'cloud' },
  resources: { how: 'The resources described in the Terraform files. ISL does not look at what really runs.', page: 'cloud' },
  'cloud-findings': { how: 'What was found wrong or risky in the Terraform files.', page: 'cloud' },
  'start-score': { how: 'After a run that changed the code ISL starts the application and looks at it: 100 when everything answers.', page: 'workbench', now: 'It is from the last start that was checked.' },
  'start-mean': { how: 'The average of the starts checked in the last 20 runs.', page: 'workbench' },
  'start-failed': { how: 'How many times the application did not start after a change, since ISL began to count.', page: 'workbench' },
  'start-repaired': { how: 'How many times an agent put right by itself an application that did not start.', page: 'workbench' },
};
