/**
 * WHICH PARTS OF THE HANDBOOK ARE FOR WHOM.
 *
 * `kinds`: what an agent looks for in the page of a language or of a framework, the first ones first. `pages`: the ones of
 * its trade. `security`: whether it also gets how a weakness is recognised, and not only how the code is written safely.
 */
const FOR_AGENT = {
  security: { kinds: ['security', 'errors'], pages: ['reviewing-for-security'], security: true },
  tests: { kinds: ['testing', 'errors'], pages: ['testing'] },
  performance: { kinds: ['performance', 'resources', 'concurrency'], pages: ['performance', 'algorithms'] },
  quality: { kinds: ['idiom', 'types', 'pitfalls'], pages: ['code-quality'] },
  frontend: { kinds: ['web', 'idiom', 'performance'], pages: ['interface', 'accessibility', 'front-end-speed'] },
  services: { kinds: ['errors', 'concurrency', 'resources'], pages: ['resilience', 'api-design', 'concurrency'] },
  workbench: { kinds: ['tooling', 'errors'], pages: ['local-tools', 'debugging'] },
  resilience: { kinds: ['errors', 'concurrency', 'resources'], pages: ['resilience', 'concurrency'] },
  compliance: { kinds: ['idiom', 'security', 'pitfalls'], pages: ['code-quality', 'privacy'] },
  docs: { kinds: ['idiom', 'tooling'], pages: ['documentation'] },
  infra: { kinds: ['tooling', 'security', 'resources'], pages: ['delivery'], security: true },
  refactor: { kinds: ['idiom', 'types', 'pitfalls'], pages: ['refactoring', 'architecture'] },
  ux: { kinds: ['web', 'idiom'], pages: ['interface', 'accessibility'] },
  database: { kinds: ['data', 'performance', 'concurrency'], pages: ['databases'] },
  dependencies: { kinds: ['tooling', 'versions'], pages: ['dependencies', 'vulnerable-dependencies', 'supply-chain-attacks'] },
  observability: { kinds: ['errors', 'resources'], pages: ['observability', 'security-logging'] },
  i18n: { kinds: ['data', 'web'], pages: ['internationalisation', 'data-and-text'] },
  privacy: { kinds: ['security', 'data'], pages: ['privacy', 'personal-data'], security: true },
  api: { kinds: ['web', 'types', 'errors'], pages: ['api-design', 'api-inventory'] },
  upgrade: { kinds: ['versions', 'tooling'], pages: ['dependencies'] },
  debugger: { kinds: ['errors', 'pitfalls', 'concurrency'], pages: ['debugging'] },
  // who gives the mark to a change
  reviewer: { kinds: ['pitfalls', 'errors', 'concurrency', 'security'], pages: ['code-quality'] },
};

/** The others came with a plugin, or were written by a person: the words of their name say what they do. The first that fits. */
const BY_NAME = [
  [/researcher|knowledge$|technology/, FOR_AGENT.docs],
  [/git|pull-request|branch/, { kinds: ['tooling', 'pitfalls'], pages: ['delivery', 'code-quality'] }],
  [/acceptance|requirement/, { kinds: ['testing', 'errors'], pages: ['testing', 'interface'] }],
  [/backend|server/, FOR_AGENT.services],
  [/iac|terraform/, FOR_AGENT.infra],
  [/ai-safety|prompt|llm|ai-(engineer|governance)|model-/, { kinds: ['errors', 'security'], pages: ['agents-and-tools', 'prompt-injection', 'model-output'], security: true }],
  [/threat/, { kinds: ['security'], pages: ['threat-modelling', 'secure-design'], security: true }],
  [/tenant|access-model|permission|role/, { kinds: ['security'], pages: ['multi-tenancy', 'broken-access-control'], security: true }],
  [/vulnerab|supply|licen/, FOR_AGENT.dependencies],
  [/payment|money/, { kinds: ['data', 'errors'], pages: ['payments', 'data-and-text'], security: true }],
  [/audit-trail/, { kinds: ['data', 'security'], pages: ['security-logging', 'observability'] }],
  [/secur|pentest|sast|dast|auth|attack/, FOR_AGENT.security],
  [/privacy|gdpr|complian|personal/, FOR_AGENT.privacy],
  [/flaky|test|qa|playwright|regression|equivalence/, FOR_AGENT.tests],
  [/algorithm|induction/, { kinds: ['performance', 'pitfalls'], pages: ['algorithms'] }],
  [/web-loading|bundle/, { kinds: ['performance', 'web'], pages: ['front-end-speed'] }],
  [/perf|speed|capacity|cache|latency/, FOR_AGENT.performance],
  [/concurren|realtime|jobs?$|jobs?-|race|offline/, { kinds: ['concurrency', 'errors', 'resources'], pages: ['concurrency', 'resilience'] }],
  [/resilien|incident|sre|reliab|integration|backup|notification/, FOR_AGENT.resilience],
  [/accessib|a11y|browser/, { kinds: ['web'], pages: ['accessibility', 'interface'] }],
  [/locali|i18n|transl|encoding/, FOR_AGENT.i18n],
  [/database|data-|sql|search|import-export|migration/, FOR_AGENT.database],
  [/api|contract|interop/, FOR_AGENT.api],
  [/ux|design-system|interface|forms|charts|words|first-run|undo|product/, FOR_AGENT.ux],
  [/front|mobile|seo/, FOR_AGENT.frontend],
  [/observ|logg|telemetry|analytics|audit/, FOR_AGENT.observability],
  [/doc|writ|research/, FOR_AGENT.docs],
  [/legacy|upgrade|port|release-compat|modern/, { kinds: ['versions', 'pitfalls'], pages: ['dependencies', 'refactoring'] }],
  [/infra|cloud|k8s|container|ci(cd)?(?=-|$)|cd(?=-|$)|devops|deploy|release|finops|build|config|flags|environment/, FOR_AGENT.infra],
  [/type|state/, { kinds: ['types', 'pitfalls', 'errors'], pages: ['code-quality'] }],
  [/architect|modul|refactor|domain/, FOR_AGENT.refactor],
  [/debug|root|triage/, FOR_AGENT.debugger],
  [/file|cli(?=-|$)/, { kinds: ['resources', 'errors', 'tooling'], pages: ['data-and-text'] }],
];
const ANYBODY = { kinds: ['idiom', 'errors', 'pitfalls'], pages: ['code-quality'] };

/** A word begins where the name does or after a hyphen: `search` is not in `research`, nor `port` in `support`. */
const RULES = BY_NAME.map(([re, trade]) => [new RegExp(`(?:^|-)(?:${re.source})`), trade]);
export const tradeOf = (id) => (Object.hasOwn(FOR_AGENT, id) ? FOR_AGENT[id] : RULES.find(([re]) => re.test(String(id)))?.[1] ?? ANYBODY);
/** Every page a trade names: a test looks whether they are all there. */
export const namedPages = () => [...new Set([...Object.values(FOR_AGENT), ...BY_NAME.map(([, t]) => t)].flatMap((t) => t.pages))];
