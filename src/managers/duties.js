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
  Operations: ['The improvement cycle no longer stops by itself after the failures you chose.', 'Nobody warns you that the disk or the memory is running out.'],
};
/** Only while it acts by itself: a manager that proposes leaves these to a person already. */
const DOES = {
  Director: 'No agent is sent to work between one run and the next.',
  Services: 'The defects between services are no longer put in the backlog.',
};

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
