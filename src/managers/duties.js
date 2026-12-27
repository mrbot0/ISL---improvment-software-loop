import { specialist } from '../agents/specialists.js';
import { agentsOf } from '../core/modelAssignments.js';
import { NAMES, mayAct } from './policy.js';

/**
 * WHAT STOPS WHEN A MANAGER IS SWITCHED OFF, AND WHAT IT CAN BE ASKED.
 *
 * Switching one off used to look like silencing a card. It also takes away what nobody else does, so the page says it
 * before, not after.
 */
const STOPS = {
  Director: ['Nobody reminds you of what has been waiting for days.', 'Nobody says when the objective of the project is reached.'],
  Quality: ['Nobody notices when most of the changes fail their checks, or which check it is.'],
  Throughput: ['Nobody says when the backlog will be finished, or that a change costs more and more.'],
  Implementation: ['A run that is stuck looks like one that is slow.', 'Nobody compares small runs with large ones.'],
  Services: ['The calls between the services are no longer checked at every change.'],
  Workbench: ['The other managers are not told when the app does not start, and blame the agents for it.', 'How long the app takes to start is no longer measured.'],
  Context: ['After a release, nobody checks whether the documents are still true.'],
  Reliability: ['The agents no longer learn from errors and from what you reject.', 'The corrections on trial get no verdict.'],
  Compliance: ['Nobody says that the check of the good practices is old, or where the rules are broken most.'],
  Deployment: ['After a change, the infrastructure files are no longer compared with the code.', 'Nobody says why a release is held back.'],
  Risk: ['What the security gate blocks is no longer counted or told to the agents. The gate itself goes on working.'],
  Insights: ['Quality and Throughput get no answer when they ask which agents fail, and why.'],
  Costs: ['Nobody warns you that the budget is about to end. The limit itself goes on working.', 'Nobody says when a day costs much more than usual.'],
  Security: ['Nobody says that a secret is in the code, that a library is vulnerable, or that a licence binds you.'],
  Reviews: ['Nobody reminds you of the changes that wait for a review, or says that nobody can decide on them.'],
  Knowledge: ['Lessons said twice, or that say the opposite of each other, stay in what the agents read.'],
  Data: ['Nobody notices two migrations with the same number, or code that uses columns the database does not have.'],
  Operations: ['The improvement cycle no longer stops by itself after the failures you chose.', 'Nobody warns you that the disk or the memory is running out.'],
};
/** Only while it acts by itself: a manager that proposes leaves these to a person already. */
const DOES = {
  Director: 'No agent is sent to work between one run and the next.',
  Services: 'The defects between services are no longer put in the backlog.',
};

/** Who of its agents can look into what it reports, first the one who knows most about it. Only when a person asks. */
const HELPERS = {
  Quality: ['testing-regression', 'tests'], Throughput: ['performance-profiling', 'performance'], Implementation: ['architecture-design-pattern', 'refactor'],
  Services: ['integration-dependencies', 'services'], Workbench: ['dev-environment', 'workbench'], Context: ['technical-writer', 'docs'], Reliability: ['debugging-rca', 'resilience'],
  Compliance: ['best-practice-idiomatic', 'compliance'], Deployment: ['cicd-release', 'infra'], Risk: ['devils-advocate'], Insights: ['team-evaluator'], Costs: ['cloud-cost-finops'],
  Security: ['security-sast', 'security'], Knowledge: ['lessons-learned'], Data: ['database-optimizer', 'database'], Operations: ['incident-response'],
};
/** @returns {{id:string, name:string}|null} null when nobody it looks after can */
export function helperOf(manager) {
  const mine = new Set(agentsOf(manager)); // only who is switched on
  const id = (HELPERS[manager] ?? []).find((a) => mine.has(a));
  return id ? { id, name: specialist(id)?.name ?? id } : null;
}

/** The pages an advice sends to when something has to be found out. The others are where a person decides or presses a button. */
const TO_FIND_OUT = new Set(['runs', 'services', 'workbench', 'repair', 'explorer', 'memory', 'security', 'cloud', 'deploy', 'telemetry', 'reliability', 'fleet', 'health']);
/** An advice, with who could look into it (or null): only one that ISL has no way to carry out by itself. */
export function withHelper(advice) {
  const open = !advice.action || (advice.action.do === 'open' && TO_FIND_OUT.has(advice.action.page));
  const helper = advice.id && open ? helperOf(advice.manager) : null;
  return { ...advice, helper };
}

/** What each one can be asked, in the words of who asks. */
export const QUESTIONS = Object.freeze({
  Director: { what_matters_now: 'What matters most now?', how_far_is_the_goal: 'How far is the objective?' },
  Quality: { which_check_fails: 'Which check fails most?', where_it_fails: 'Where do the changes fail?' },
  Throughput: { when_will_it_end: 'When will the backlog be finished?', what_a_change_costs: 'What does a change cost?' },
  Implementation: { is_it_stuck: 'Is the run slow or stuck?', which_size_works: 'How many things should a run try?' },
  Services: { do_services_agree: 'Do the services understand each other?' },
  Workbench: { does_it_start: 'Does the app start?', is_it_slower_to_start: 'Is it slower to start than before?' },
  Context: { what_is_it_missing: 'What does it not know about the project?', are_the_documents_true: 'Do the documents match the code?' },
  Reliability: { what_is_failing: 'What keeps failing?', did_it_help: 'Did the last corrections help?' },
  Compliance: { where_are_the_rules_broken: 'Where are the rules broken most?', how_much_was_checked: 'How much of the code has it read?' },
  Deployment: { what_is_waiting: 'What is waiting to be released?', how_did_it_go: 'How did the last release go?' },
  Risk: { riskiest_change: 'Which open change is the riskiest?', fragile_areas: 'Where does the work fail most?' },
  Insights: { who_works_best: 'Which agent works best?', agents_failing_verification: 'Which agents fail the checks?', why_no_output: 'Why do the runs find nothing?' },
  Costs: { how_much_is_left: 'Is the budget enough?', what_costs_most: 'What costs most?' },
  Security: { what_is_exposed: 'What is exposed?', what_left_this_machine: 'What has left this machine?' },
  Reviews: { what_waits_longest: 'What has waited longest?', who_can_decide: 'Who can decide on it?' },
  Knowledge: { what_is_doubled: 'Do the lessons contradict each other?', what_is_out_of_date: 'What is out of date?' },
  Data: { is_the_schema_aligned: 'Does the database match the code?', are_the_migrations_in_order: 'Are the migrations in order?' },
  Operations: { why_nothing_runs: 'Why is nothing running?', is_the_machine_full: 'Has the computer got room?' },
});
export const questionsFor = (name) => Object.entries(QUESTIONS[name] || {}).map(([key, text]) => ({ key, text }));

/** @returns {string[]} what nobody will do any more */
export function stopsWithout(name) {
  if (!NAMES.includes(name)) return [];
  const agents = agentsOf(name);
  return [
    ...(mayAct(name) && DOES[name] ? [DOES[name]] : []),
    ...(STOPS[name] || []),
    ...(agents.length ? [`Nobody chooses the model any more for: ${agents.join(', ')}. They keep the one they have now.`] : []),
    'It gives no advice, and does not answer the others.',
  ];
}
