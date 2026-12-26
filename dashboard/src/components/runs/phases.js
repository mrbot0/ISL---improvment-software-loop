import { t as tr } from '../../i18n.js';

/** The steps of a run, in order. They must match PHASES in src/iteration/engine.js. */
export const PHASES = ['catalog', 'survey', 'plan', 'implement', 'review', 'security', 'regression', 'test', 'workbench', 'finalize'];

export const PHASE = {
  catalog: { label: 'Index', what: 'indexing the code' },
  survey: { label: 'Survey', what: 'reading the code to decide what is worth changing' },
  plan: { label: 'Plan', what: 'turning the findings into tasks' },
  implement: { label: 'Implement', what: 'the specialists are editing files in a separate copy' },
  review: { label: 'Review', what: 'grading the change and checking that it compiles' },
  security: { label: 'Security', what: 'looking for secrets and weakened protections' },
  regression: { label: 'Regression', what: 'checking that nothing others use was removed' },
  test: { label: 'Tests', what: 'running the tests of the project' },
  workbench: { label: 'Boot check', what: 'checking that the project still starts' },
  finalize: { label: 'Finish', what: 'keeping the change, or undoing it' },
};

/** A step this file does not know is shown by its own name rather than hidden. */
export const phaseLabel = (name) => (PHASE[name] ? tr(PHASE[name].label) : name);
export const phaseWhat = (name) => (PHASE[name] ? tr(PHASE[name].what) : '');
