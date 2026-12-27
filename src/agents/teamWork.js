/**
 * WHERE THE TEAM THAT COMES WITH ISL FITS IN.
 *
 * Its files say what each agent knows. Here is what only ISL can say: which manager looks after it, and on what work it
 * is thought of. For who writes, that is when the plan is told about it and when its name comes up for some files; for
 * who advises, when it reads the plan before anybody starts. Who reviews a change has its own table (`routing.yaml`).
 *
 * No words and no files means: only when a person, a colleague or a manager asks for it by name.
 */
const FIRST = {
  Director: ['engineering-manager', 'product-lead', 'project-reporter', 'requirements-elicitation', 'requirements-quality', 'feature-research'],
  Quality: ['acceptance-traceability', 'e2e-quality', 'playwright-test', 'quality-lead', 'test-data', 'testing-regression'],
  Throughput: ['performance-profiling', 'resource-concurrency', 'induction-algorithmic'],
  Implementation: ['architecture-lead', 'architecture-modeling', 'architecture-design-pattern', 'development-lead', 'wave-planner', 'frontend-engineer', 'mobile-engineer',
    'accessibility-ux', 'ux-design', 'localization', 'prototyping', 'refactoring-synthesizer', 'code-porting', 'porting-lead'],
  Services: ['api-design', 'api-engineer', 'backend-engineer', 'integration-engineer', 'integration-dependencies', 'doc-api-contract', 'language-interoperability'],
  Workbench: ['dev-environment', 'platform-porting', 'port-equivalence-verifier'],
  Context: ['context-knowledge', 'document-ingestion', 'document-synthesis', 'mail-archive-analyst', 'technical-writer'],
  Reliability: ['debugging-rca', 'observability-sre'],
  Compliance: ['best-practice-idiomatic', 'compliance-regulatory', 'legacy-modernization'],
  Deployment: ['ci-pipeline-engineer', 'cicd-release', 'cloud-platform-engineer', 'container-orchestration', 'delivery-lead', 'deployment-orchestrator', 'iac-architect',
    'infrastructure-provisioning', 'pr-git-ops'],
  Risk: ['devils-advocate', 'risk-register'],
  Insights: ['team-evaluator'],
  Costs: ['cloud-cost-finops', 'model-budget-meta'],
  Security: ['security-engineer', 'security-sast', 'knowledge-security', 'supply-chain-security', 'threat-modeling', 'dynamic-security-testing', 'dependency-manager'],
  Reviews: ['git-branch-conflict', 'oversight-monitor'],
  Knowledge: ['decision-scribe', 'knowledge-curator', 'lessons-learned', 'technology-advisor'],
  Data: ['data-engineer', 'data-encoding-format', 'database-optimizer', 'database-porting', 'domain-modeling'],
  Operations: ['incident-response', 'support-triage'],
};

const SCREENS = ['**/*.{jsx,tsx,vue,svelte,astro,html,css,scss}'];
const ROUTES = ['**/{routes,routers,controllers,endpoints,handlers}/**', '**/*openapi*', '**/*.{proto,graphql}'];
const LOCKED = ['**/package.json', '**/package-lock.json', '**/pnpm-lock.yaml', '**/yarn.lock', '**/requirements*.txt', '**/pyproject.toml', '**/poetry.lock', '**/go.mod', '**/Cargo.toml', '**/pom.xml', '**/*.csproj'];
const CLOUD = ['**/*.{tf,tfvars,bicep}'];
const DOORS = ['**/{auth,authentication,authorization,session,sessions,security}/**'];

/** `files` and `words` (of the title, the reason and the paths); `feature`: also for any new thing, when nobody closer is there. */
const CALLED = {
  // who writes
  'api-engineer': { files: ROUTES, words: ['api', 'endpoint', 'graphql', 'grpc', 'webhook'] },
  'backend-engineer': { words: ['business logic', 'service layer', 'domain logic'], feature: true },
  'ci-pipeline-engineer': { files: ['.github/workflows/**', '**/.gitlab-ci.yml', '**/azure-pipelines*.yml', '**/bitbucket-pipelines.yml', '**/Jenkinsfile'], words: ['pipeline', 'github actions', 'gitlab ci'] },
  'cloud-platform-engineer': { words: ['aws', 'gcp', 'azure', 'lambda', 'iam', 's3', 'cloud run'] },
  'code-porting': { words: ['port to', 'porting', 'rewrite in', 'convert to'] },
  'container-orchestration': { files: ['**/Dockerfile*', '**/*.dockerfile', '**/{k8s,helm,charts}/**'], words: ['docker', 'container', 'kubernetes', 'helm'] },
  'data-engineer': { files: ['**/{dags,dbt,etl,pipelines}/**'], words: ['etl', 'data pipeline', 'airflow', 'data quality'] },
  'database-porting': { words: ['move the database', 'database engine', 'sql dialect'] },
  'debugging-rca': { words: ['root cause', 'crash', 'regression', 'intermittent'] },
  'dependency-manager': { files: LOCKED, words: ['lockfile', 'dependency', 'dependencies', 'licence', 'license'] },
  'dev-environment': { files: ['.devcontainer/**', '**/.tool-versions'], words: ['devcontainer', 'development environment'] },
  'e2e-quality': { files: ['**/{integration,contract,e2e}/**'], words: ['integration test', 'contract test', 'end to end'] },
  'frontend-engineer': { files: SCREENS, words: ['component', 'screen', 'form'] },
  'infrastructure-provisioning': { files: CLOUD, words: ['terraform', 'opentofu', 'infrastructure'] },
  'integration-engineer': { files: ['**/{integrations,clients,connectors,adapters}/**'], words: ['third party', 'webhook', 'queue', 'payment', 'oauth'] },
  'mobile-engineer': { files: ['**/*.{swift,kt,dart}', '**/{ios,android}/**'], words: ['ios', 'android', 'flutter', 'react native'] },
  'observability-sre': { words: ['tracing', 'metrics', 'opentelemetry', 'prometheus', 'alert rule', 'slo'] },
  'platform-porting': { words: ['another platform', 'cross platform', 'arm64'] },
  'playwright-test': { files: ['**/playwright.config.*', '**/playwright/**'], words: ['playwright', 'browser test'] },
  prototyping: { words: ['prototype', 'mockup'] },
  'security-engineer': { files: DOORS, words: ['authentication', 'authorization', 'permission', 'password', 'token', 'encryption', 'secret'] },
  'technical-writer': { words: ['manual', 'installation guide', 'release notes', 'user guide'] },
  // who advises: it reads the plan
  'api-design': { files: ROUTES, words: ['api', 'endpoint', 'graphql', 'grpc'] },
  'architecture-modeling': { words: ['architecture', 'split into', 'new module', 'new service', 'decouple'] },
  'cloud-cost-finops': { files: CLOUD, words: ['cloud cost', 'autoscaling'] },
  'deployment-orchestrator': { words: ['rollout', 'canary', 'blue green', 'rollback'] },
  'devils-advocate': { words: ['rewrite', 'replace', 'redesign', 'migrate'] },
  'domain-modeling': { files: ['**/*.prisma', '**/{migrations,models,entities}/**'], words: ['schema', 'entity', 'data model'] },
  'iac-architect': { files: CLOUD, words: ['terraform', 'opentofu', 'pulumi'] },
  'incident-response': { words: ['incident', 'outage', 'runbook'] },
  'porting-lead': { words: ['port to', 'porting', 'rewrite in'] },
  'requirements-quality': { feature: true },
  'supply-chain-security': { files: LOCKED, words: ['dependency', 'dependencies', 'licence', 'license', 'sbom'] },
  'technology-advisor': { words: ['new library', 'new framework', 'switch to', 'adopt', 'upgrade to'] },
  'test-data': { files: ['**/{fixtures,seeds}/**'], words: ['test data', 'fixture', 'seed data'] },
  'threat-modeling': { files: DOORS, words: ['authentication', 'authorization', 'login', 'password', 'permission', 'upload', 'payment', 'token'] },
  'ux-design': { files: SCREENS, words: ['page', 'screen', 'form', 'wizard', 'navigation'] },
};

export const TEAM_NAME = 'agentic-virtual-team';
const OWNER = Object.fromEntries(Object.entries(FIRST).flatMap(([manager, names]) => names.map((n) => [n, manager])));

/** What ISL adds to an agent of its team: its manager, and what it is called for when its own files do not say it. */
export function placeInTeam(name) {
  const c = Object.hasOwn(CALLED, name) ? CALLED[name] : {};
  return { owner: OWNER[name] ?? null, calledFor: { globs: c.files ?? [], words: [], facts: c.feature ? ['feature'] : [], tags: c.words ?? [] } };
}
export const PLACES = Object.freeze({ owners: OWNER, called: CALLED });

const plain = (s) => ` ${String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;

/**
 * How well this work suits an agent that says what it is called for: 3 for its files, 2 for its words, 1 for being
 * something new, 0 for nothing at all. `matches` is `matchesAny`, handed in to keep this file free of anything else.
 */
export function suits(calledFor, { files = [], text = '', feature = false }, matches) {
  if (!calledFor) return 0;
  if (files.length && calledFor.globs.length && files.some((f) => matches(f, calledFor.globs))) return 3;
  const said = plain(`${text} ${files.join(' ')}`);
  if (calledFor.tags.some((t) => said.includes(plain(t)))) return 2;
  return feature && calledFor.facts.includes('feature') ? 1 : 0;
}
