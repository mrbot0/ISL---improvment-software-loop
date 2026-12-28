/**
 * THE SHAPE OF EVERY ANSWER ISL READS AS DATA.
 *
 * Handed to the model server as a JSON Schema, so that the reply cannot be anything else: a small model asked
 * in words alone now and then answers with a sentence, a missing bracket or a different field, and the whole
 * call was lost. The prompt still describes the fields, for the meaning and for servers that take no schema.
 *
 * What a schema leaves out cannot be written, so every field a prompt asks for has to be here. Whoever reads
 * the answer still checks it: a value of the right type can be wrong.
 */

const text = { type: 'string' };
const maybeText = { type: ['string', 'null'] };
const whole = { type: 'integer' };
const yesNo = { type: 'boolean' };
const oneOf = (...values) => ({ type: 'string', enum: values });
const list = (items) => ({ type: 'array', items });
const texts = list(text);
/** An object with these fields. The ones in `optional` may be missing. */
const shape = (properties, optional = []) => ({ type: 'object', properties, required: Object.keys(properties).filter((k) => !optional.includes(k)) });

const LEVEL = oneOf('low', 'medium', 'high');

/** One mark from 0 to 100, and why. */
export const VERDICT = shape({ score: { type: 'integer', minimum: 0, maximum: 100 }, reason: text });

/** `agents`: who a task can be given to. */
export const planShape = (agents) => shape({
  title: text,
  theme: text,
  tasks: list(shape({
    ref: text, title: text, rationale: text, agent: oneOf(...agents), files: texts, dependsOn: texts, steps: texts, acceptance: text, breaks: texts, integration: text,
    defect: yesNo, doubt: text, stages: list(shape({ title: text, description: text })),
  }, ['doubt'])),
}, ['theme']);

/** What the second reader says of each task of a plan. */
export const PLAN_OPINION = shape({
  tasks: list(shape({ id: text, verdict: oneOf('go', 'fix', 'drop'), why: text, steps: texts, files: texts })),
});

export const PLAN_POINTS = shape({ points: list(shape({ task: text, problem: text, do: text, sure: { type: 'integer', minimum: 0, maximum: 100 } })) });

export const QUERIES = shape({ queries: texts });
/** What was read online: each thing with the words of the page it comes from (`source` is the number of the page). */
export const RESEARCH = shape({ answer: text, findings: list(shape({ says: text, quote: text, source: whole })), open: texts, next: texts });

/** `screens`: the project has an interface, so an idea can say how it feels to use it. */
export const ideasShape = ({ screens }) => shape({
  ideas: list(shape({
    title: text, description: text, area: text, priority: whole, impact: text, inspiration: text, userValue: text, files: texts, steps: texts, acceptance: text,
    severalAreas: yesNo, effort: oneOf('S', 'M', 'L'), risk: LEVEL, successMetric: text, competitorEvidence: text, ...(screens ? { uxNotes: text } : {}),
  })),
});

export const SURVEY = shape({ items: list(shape({ title: text, description: text, file: text, priority: whole, kind: oneOf('test', 'fix', 'refactor', 'feature') })) });

export const PROFILE = shape({
  whatItIs: text, objective: text, audience: text, stack: texts, keyFlows: texts, architecture: text,
  areas: list(shape({ name: text, path: text, responsibility: text, cautions: text })),
  invariants: texts, risks: texts,
  glossary: list(shape({ term: text, definition: text })),
  docHighlights: list(shape({ path: text, why: text })),
  summary: text,
});

export const QUESTIONS = shape({ questions: list(shape({ question: text, answer: maybeText, source: oneOf('auto', 'pending'), rationale: text })) });

export const DOC_FINDINGS = shape({
  findings: list(shape({ relPath: maybeText, kind: oneOf('missing', 'coverage', 'stale', 'drift', 'quality'), severity: LEVEL, message: text, detail: text })),
});

export const VIOLATIONS = shape({
  violations: list(shape({ line: { type: ['integer', 'null'] }, category: text, severity: oneOf('low', 'medium', 'high', 'critical'), title: text, message: text })),
});

/** What an agent whose work is to judge says of a change: points, never a mark. */
export const SPECIALIST_POINTS = shape({
  points: list(shape({ file: text, quote: text, severity: oneOf('critical', 'high', 'medium', 'low'), problem: text, fix: text, sure: { type: 'integer', minimum: 0, maximum: 100 } })),
});

export const RELEASE_STRATEGY = shape({ strategy: text, summary: text, prerequisites: texts, steps: texts, rollback: text, risks: texts, terraform: texts });

export const INFRA_FINDINGS = shape({
  findings: list(shape({ relPath: maybeText, kind: oneOf('drift', 'missing', 'security', 'cost'), severity: LEVEL, message: text, suggestion: text })),
});

export const IMPROVEMENT_SIGNALS = shape({
  signals: list(shape({
    agentId: maybeText, kind: oneOf('objective', 'scope', 'prompt', 'reliability', 'disable'), recommendation: text, evidence: text, confidence: whole,
    applyTo: oneOf('agent', 'control', 'manager', 'none'),
    patch: shape({ objective: text, maxProposals: whole, enabled: yesNo, parallelism: whole, improvements: whole, features: whole, manager: text },
      ['objective', 'maxProposals', 'enabled', 'parallelism', 'improvements', 'features', 'manager']),
  }, ['patch'])),
});

/** A diagnosis, and the new content of the one file that needs to change when there is one. */
export const REPAIR = shape({ diagnosis: text, fixable: yesNo, path: text, new_content: text, summary: text }, ['path', 'new_content', 'summary']);
