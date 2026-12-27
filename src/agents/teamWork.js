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
  Director: ['requirements-elicitation', 'requirements-quality'],
  Quality: ['acceptance-traceability', 'playwright-test', 'test-data', 'testing-regression'],
  Throughput: ['performance-profiling', 'resource-concurrency', 'induction-algorithmic'],
  Implementation: ['architecture-modeling', 'architecture-design-pattern', 'mobile-engineer', 'accessibility-ux', 'ux-design', 'localization', 'prototyping', 'code-porting'],
  Services: ['api-design', 'backend-engineer', 'integration-dependencies', 'doc-api-contract', 'language-interoperability'],
  Workbench: ['platform-porting'],
  Context: ['mail-archive-analyst'],
  Compliance: ['best-practice-idiomatic', 'compliance-regulatory', 'legacy-modernization'],
  Deployment: ['cicd-release', 'cloud-platform-engineer', 'deployment-orchestrator', 'iac-architect'],
  Risk: ['devils-advocate'],
  Costs: ['cloud-cost-finops'],
  Security: ['security-sast', 'knowledge-security', 'threat-modeling', 'dynamic-security-testing'],
  Reviews: ['git-branch-conflict'],
  Knowledge: ['technology-advisor'],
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
  'backend-engineer': { words: ['business logic', 'service layer', 'domain logic'], feature: true },
  'cloud-platform-engineer': { words: ['aws', 'gcp', 'azure', 'lambda', 'iam', 's3', 'cloud run'] },
  'code-porting': { words: ['port to', 'porting', 'rewrite in', 'convert to'] },
  'data-engineer': { files: ['**/{dags,dbt,etl,pipelines}/**'], words: ['etl', 'data pipeline', 'airflow', 'data quality'] },
  'database-porting': { words: ['move the database', 'database engine', 'sql dialect'] },
  'mobile-engineer': { files: ['**/*.{swift,kt,dart}', '**/{ios,android}/**'], words: ['ios', 'android', 'flutter', 'react native'] },
  'platform-porting': { words: ['another platform', 'cross platform', 'arm64'] },
  'playwright-test': { files: ['**/playwright.config.*', '**/playwright/**'], words: ['playwright', 'browser test'] },
  prototyping: { words: ['prototype', 'mockup'] },
  // who advises: it reads the plan
  'api-design': { files: ROUTES, words: ['api', 'endpoint', 'graphql', 'grpc'] },
  'architecture-modeling': { words: ['architecture', 'split into', 'new module', 'new service', 'decouple'] },
  'cloud-cost-finops': { files: CLOUD, words: ['cloud cost', 'autoscaling'] },
  'deployment-orchestrator': { words: ['rollout', 'canary', 'blue green', 'rollback'] },
  'devils-advocate': { words: ['rewrite', 'replace', 'redesign', 'migrate'] },
  'domain-modeling': { files: ['**/*.prisma', '**/{migrations,models,entities}/**'], words: ['schema', 'entity', 'data model'] },
  'iac-architect': { files: CLOUD, words: ['terraform', 'opentofu', 'pulumi'] },
  'incident-response': { words: ['incident', 'outage', 'runbook'] },
  'requirements-quality': { feature: true },
  'technology-advisor': { words: ['new library', 'new framework', 'switch to', 'adopt', 'upgrade to'] },
  'test-data': { files: ['**/{fixtures,seeds}/**'], words: ['test data', 'fixture', 'seed data'] },
  'threat-modeling': { files: DOORS, words: ['authentication', 'authorization', 'login', 'password', 'permission', 'upload', 'payment', 'token'] },
  'ux-design': { files: SCREENS, words: ['page', 'screen', 'form', 'wizard', 'navigation'] },
};

/**
 * WHO IS NOT BROUGHT IN, AND WHO DOES THAT WORK HERE.
 *
 * The team was written to work without ISL, so it has its own managers, its own memory, and people for trades ISL already
 * has. Two agents that do the same thing do not do it twice as well: the plan does not know whom to choose, and what each
 * of them learns is half of it. In their place are the ones in `ours/`, for work nobody did.
 */
export const DONE_BY = Object.freeze({
  // Who leads that team and keeps its papers: here it is the work of ISL itself, or of the manager that is named.
  'engineering-manager': 'Director', 'product-lead': 'Director', 'project-reporter': 'Director', 'feature-research': 'Director',
  'development-lead': 'Implementation', 'wave-planner': 'Implementation', 'architecture-lead': 'architecture-modeling', 'quality-lead': 'Quality',
  'delivery-lead': 'Deployment', 'pr-git-ops': 'Deployment', 'oversight-monitor': 'Reviews', 'model-budget-meta': 'Costs', 'team-evaluator': 'Insights',
  'risk-register': 'Risk', 'decision-scribe': 'Knowledge', 'lessons-learned': 'Knowledge', 'context-knowledge': 'Context', 'document-ingestion': 'Context',
  'document-synthesis': 'Context', 'refactoring-synthesizer': 'Implementation',
  // The same trade as an agent of ISL, which now opens their guides.
  'frontend-engineer': 'frontend', 'api-engineer': 'api', 'integration-engineer': 'services', 'security-engineer': 'security', 'debugging-rca': 'debugger',
  'dependency-manager': 'dependencies', 'supply-chain-security': 'dependencies', 'observability-sre': 'observability', 'technical-writer': 'docs',
  'e2e-quality': 'tests', 'infrastructure-provisioning': 'infra', 'container-orchestration': 'infra', 'ci-pipeline-engineer': 'infra',
  'dev-environment': 'workbench',
  // The same trade as another one of the team.
  'knowledge-curator': 'technology-advisor', 'porting-lead': 'code-porting', 'port-equivalence-verifier': 'code-porting',
});

/** The agents of ISL can open what the team that comes with it knows about their trade: also what was known by who is not brought in. */
export const TRADE_GUIDES = Object.freeze({
  security: ['review-security-sast', 'security-engineering', 'threat-modeling', 'review-known-vulnerabilities', 'induction-method'],
  tests: ['regression-testing', 'tdd-cycle', 'e2e-integration-testing', 'playwright-testing', 'test-data'],
  performance: ['review-performance', 'review-algorithms', 'review-concurrency'],
  quality: ['review-best-practices', 'overengineering-guardrails'],
  frontend: ['frontend-engineering', 'frontend-engineering/react', 'frontend-libraries', 'review-accessibility'],
  services: ['integration-engineering', 'integration-engineering/resilienza', 'contract-first', 'review-integrations', 'e2e-integration-testing'],
  workbench: ['dev-environment', 'root-cause-analysis'],
  resilience: ['integration-engineering/resilienza', 'review-integrations', 'review-concurrency'],
  compliance: ['review-compliance', 'review-best-practices'],
  docs: ['technical-writing', 'doc-api-sync', 'document-synthesis'],
  infra: ['infrastructure-as-code', 'iac-architecture', 'containers-k8s', 'cloud-platform', 'ci-pipeline', ...['github-actions', 'gitlab-ci', 'azure-pipelines', 'bitbucket'].map((p) => `ci-pipeline/${p}`), 'review-cicd'],
  refactor: ['review-architecture', 'overengineering-guardrails', 'review-legacy'],
  ux: ['ux-design', 'review-accessibility'],
  database: ['data-engineering', 'data-engineering/postgres', 'data-engineering/mysql', 'data-engineering/sqlserver', 'review-database'],
  dependencies: ['dependency-management', ...['npm', 'pip-uv-poetry', 'maven-gradle', 'go-mod', 'cargo', 'nuget'].map((p) => `dependency-management/${p}`), 'review-known-vulnerabilities', 'supply-chain'],
  observability: ['observability-sre'],
  i18n: ['review-localization', 'review-data-encoding'],
  privacy: ['review-compliance', 'security-engineering'],
  api: ['api-design', 'api-engineering', ...['express-nestjs', 'fastapi', 'spring', 'aspnet', 'go'].map((p) => `api-engineering/${p}`), 'contract-first', 'doc-api-sync'],
  upgrade: ['review-legacy', 'dependency-management', 'technology-advisory'],
  debugger: ['root-cause-analysis', 'tdd-cycle'],
});
/** The same, for one of the team that took over the work of another. */
export const TAKEN_OVER = Object.freeze({ 'code-porting': ['porting-plan', 'port-equivalence'], 'technology-advisor': ['external-knowledge'], 'architecture-modeling': ['contract-first'] });

/** How that team works together, which here is the work of ISL. Counting who loads them would not do: it is a different number for each version. */
export const THEIR_WAY = Object.freeze(['team-protocol', 'review-protocol', 'dev-tracking', 'coordination-board']);

/**
 * WHEN SOME OF THOSE WHO JUDGE ARE CALLED, BESIDE WHAT THEIR PLUGIN SAYS. Its table calls the one for security on any code
 * at all, which here is the weakest reason there is: anybody with a better one went first, also on a sign-in page.
 * `code` is looked for in the lines that came in.
 */
const JUDGES = {
  'security-sast': {
    files: DOORS, words: ['authentication', 'authorization', 'login', 'password', 'permission', 'upload', 'token'],
    code: ['innerHTML', 'dangerouslySetInnerHTML', 'v-html', 'eval(', 'execSync(', 'spawn(', 'subprocess.', 'os.system(', 'pickle.load', 'yaml.load(', 'cookie(', 'Set-Cookie', 'Authorization', 'jwt.', 'md5', 'sha1',
      'verify=False', 'rejectUnauthorized', 'Access-Control-Allow-Origin', 'req.body', 'req.query', 'req.params', 'request.args', 'request.form', '$_GET', '$_POST', '@csrf_exempt', '@PermitAll', 'AllowAnonymous'],
  },
  'testing-regression': { files: ['**/{test,tests,spec,__tests__}/**', '**/*.{test,spec}.*'], words: ['test', 'tests', 'coverage'], code: [] },
  'performance-profiling': { files: [], words: ['performance', 'slow', 'latency', 'memory use'], code: ['readFileSync(', 'findMany(', '.findAll(', 'fetchall(', '.iterrows(', 'setInterval('] },
  'compliance-regulatory': { files: [], words: ['personal data', 'gdpr', 'consent', 'health data', 'data retention'], code: ['dateOfBirth', 'date_of_birth', 'birthDate', 'taxCode', 'fiscalCode', 'iban', 'cardNumber', 'card_number', 'passport', 'consent'] },
};

/** What each one does, in one line: it is what a person reads on its card, and the planner when it chooses. Theirs were pages for another program. */
const TRADE = {
  'backend-engineer': 'Services, business logic and data access, written test first.',
  'cloud-platform-engineer': 'AWS, Google Cloud and Azure: services, permissions, networks, and the code that uses them.',
  'code-porting': 'Moves code to another language, one module at a time, and shows that it behaves the same.',
  'data-engineer': 'Data pipelines, migrations that can be taken back, and checks on the quality of the data.',
  'database-porting': 'Moves a database to another engine: types, dialect, procedures and data.',
  'git-branch-conflict': 'Conflicts of a merge or a rebase, and corrections taken to older versions.',
  'mobile-engineer': 'Apps for iOS and Android: permissions, safe storage, work without a network.',
  'platform-porting': 'Moves the program to another system, processor or cloud.',
  'playwright-test': 'Tests in a real browser, written from what was asked for.',
  prototyping: 'Prototypes to throw away, to understand what is really wanted.',
  'accessibility-ux': 'Whether everybody can use the page: structure, keyboard, focus, screen readers (WCAG 2.2 AA).',
  'architecture-design-pattern': 'Layers, circular imports, responsibilities in the wrong place, needless structure.',
  'best-practice-idiomatic': 'The good habits of the language, and the rules of the team.',
  'cicd-release': 'Changes to pipelines, container files, infrastructure, version numbers and release notes.',
  'compliance-regulatory': 'Personal, health and payment data against the rules: GDPR, HIPAA, PCI DSS.',
  'data-encoding-format': 'Encodings of text, precision of numbers, and formats such as JSON, Protobuf, Avro and Parquet.',
  'database-optimizer': 'Repeated queries, missing indexes, locks, and migrations that are not safe on real data.',
  'doc-api-contract': 'Changes that break who uses an API, and descriptions that no longer match it.',
  'induction-algorithmic': 'Loops and recursion: whether they end, are right at the edges, and how they grow.',
  'integration-dependencies': 'Time limits, repetitions and errors in clients, queues and libraries.',
  'knowledge-security': 'Known vulnerabilities in the exact versions this project has locked.',
  'language-interoperability': 'The two sides where one language calls another: FFI, JNI, cgo, WebAssembly.',
  'legacy-modernization': 'Functions on their way out, old versions, and debt that is growing.',
  localization: 'Texts fixed in the code, dates, numbers, currencies, and languages written from right to left.',
  'performance-profiling': 'Processor, memory, disk and network on the paths that are used most.',
  'resource-concurrency': 'Things opened and never closed, races, deadlocks, and waits that stop everybody.',
  'security-sast': 'From where data enters to where it can do harm: injections, access, secrets (OWASP, CWE).',
  'testing-regression': 'Whether what changed is covered by tests that would notice a mistake.',
  'acceptance-traceability': 'From each request to its code and to the test that proves it.',
  'api-design': 'The contract of an API before its code: names, errors, versions, pages of results.',
  'architecture-modeling': 'Two or three ways to build something, compared, with the one to choose and why.',
  'cloud-cost-finops': 'What the infrastructure costs, and where it can cost less.',
  'deployment-orchestrator': 'Releases to a few first, and when to go back.',
  'devils-advocate': 'The strongest reasons against an important decision, before it is taken.',
  'domain-modeling': 'The things the program is about, what must always be true of them, and where each belongs.',
  'dynamic-security-testing': 'What to try against the running application, in a test environment.',
  'iac-architect': 'How infrastructure as code is divided: modules, state, environments.',
  'incident-response': 'What to do when something is down, and what to learn from it without blaming anybody.',
  'mail-archive-analyst': 'The key points, open and closed, in a folder of saved mail.',
  'requirements-elicitation': 'The questions to ask before building, and requests that can be checked.',
  'requirements-quality': 'What is vague, missing or contradictory in a request.',
  'support-triage': 'Sorts what users report: faults, requests, questions, and how urgent they are.',
  'technology-advisor': 'Compares technologies and versions: support, security, cost, and how hard it is to leave.',
  'test-data': 'Invented data that looks real, with the edge cases and nobody’s personal details.',
  'threat-modeling': 'How somebody could attack a design, before it becomes code.',
  'ux-design': 'The path of a person through the pages, sketches of the screens, and the pieces to use.',
};

export const TEAM_NAME = 'agentic-virtual-team';
const OWNER = Object.fromEntries(Object.entries(FIRST).flatMap(([manager, names]) => names.map((n) => [n, manager])));

/** What ISL adds to an agent of its team: its manager, and what it is called for when its own files do not say it. */
export function placeInTeam(name) {
  const c = Object.hasOwn(CALLED, name) ? CALLED[name] : {};
  return { owner: OWNER[name] ?? null, description: Object.hasOwn(TRADE, name) ? TRADE[name] : null, calledFor: { globs: c.files ?? [], words: [], facts: c.feature ? ['feature'] : [], tags: c.words ?? [] } };
}
export const PLACES = Object.freeze({ owners: OWNER, called: CALLED, judges: JUDGES, trade: TRADE, doneBy: DONE_BY, takenOver: TAKEN_OVER });

/** When one of the team that judges is called: what its plugin says, and what is added here. */
export function alsoCalled(name, calls) {
  if (!Object.hasOwn(JUDGES, name)) return calls;
  const { files, words, code } = JUDGES[name];
  const both = (a, b) => [...new Set([...(a ?? []), ...b])];
  return { globs: both(calls?.globs, files), words: both(calls?.words, code), facts: calls?.facts ?? [], tags: both(calls?.tags, words) };
}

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
