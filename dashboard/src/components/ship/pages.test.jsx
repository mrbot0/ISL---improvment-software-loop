import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { VIEW_PROPS, mockApi } from '../../test/fixtures.js';
import { API_SHAPES } from '../../test/shapes.js';

const { api } = vi.hoisted(() => ({ api: {} }));
vi.mock('../../api.js', () => ({ api }));

import Admin from '../../views/Admin.jsx';
import { SECTIONS_OF } from '../../sections.js';
import Cloud from '../../views/Cloud.jsx';
import Reliability from '../../views/Reliability.jsx';
import Repair from '../../views/Repair.jsx';
import Runtime, { TARGETS } from '../../views/Runtime.jsx';
import SchemaPanel from '../../views/SchemaPanel.jsx';
import Workbench from '../../views/Workbench.jsx';
import { invalidateResource } from '../../hooks.js';
import { setLocale, t } from '../../i18n.js';
import italian from '../../i18n.it.js';

const now = Date.now();
const user = { id: 1, email: 'op@example.com', name: 'Op', role: 'admin', status: 'active', hasPassword: true, createdAt: now, updatedAt: now, lastLogin: now };
const finding = (area, more) => ({ area, ok: true, skipped: false, reason: 'fine', output: '', ...more });
const SHAPES = {
  users: [user],
  adminOverview: { users: { total: 1, admins: 1, pending: 0, disabled: 0 }, projects: 1 },
  projects: { list: [{ id: 'a', name: 'Shop', codePath: '/src/shop', baseBranch: 'trunk', contextReady: true, archived: false }], active: { id: 'a' } },
  databases: { databases: [{ id: 'platform', label: 'Platform', path: '/p.db', exists: true, sizeBytes: 4096 }] },
  dbTables: { tables: [{ name: 'users', rows: 1 }] },
  adminSecurity: API_SHAPES.adminSecurity, groups: API_SHAPES.groups, sso: API_SHAPES.sso, scim: API_SHAPES.scim,
  backups: API_SHAPES.backups,
  languages: { languages: [{ code: 'es', name: 'Español', sentences: 10, updatedAt: now, working: null, problem: null }] },
  look: API_SHAPES.look,
  allCompanyNotices: { longest: 400, list: [{ id: 'n1', text: 'Off on Saturday', tone: 'warn', link: null, from: now - 1000, until: now + 86_400_000, by: 'op@example.com', state: 'shown' }, { id: 'n2', text: 'A new version', tone: 'info', link: null, from: now + 1000, until: null, by: 'op@example.com', state: 'waiting' }] },
  adminDashboardConfig: { hidden: [], labels: {}, defaultView: 'overview' },
  adminSessions: [{ userId: 1, email: 'op@example.com', role: 'admin', createdAt: now, expiresAt: now + 86_400_000, ip: '127.0.0.1', agent: 'Browser' }],
  auditPage: { rows: [{ id: 1, ts: now, actor: 'op@example.com', action: 'login', target: null, detail: null }], total: 1, next: null },
  adminSystem: { version: '2.0.0', node: 'v24.0.0', uptimeSec: 4000, memoryMB: 180, activeSessions: 1, users: 1, projects: 1, bestPractices: 200, activeProject: 'Shop', ollama: { model: 'm', chatModel: 'c', host: 'http://localhost' } },
  runtime: {
    target: 'main', state: 'up', autoHeal: false, docker: { installed: true, running: true }, healAttempts: 1, lastError: null, logs: [{ ts: now, line: 'ready', level: 'info' }],
    services: [{ name: 'worker', state: 'running', health: 'healthy', ports: '8081' }, { name: 'store', state: 'exited', health: null, ports: '' }],
    composeFiles: [{ rel: 'compose.yml' }], composeFile: 'compose.yml',
  },
  runtimeSchema: { files: [{ path: 'db/schema.prisma', bytes: 40, source: 'model A { id Int }', models: [{ model: 'A', table: 'a', fields: [{ field: 'id', column: 'id', type: 'Int', optional: false }] }] }], models: 1 },
  repairState: { last: { ok: false, checkedAt: now, commit: 'abc1234def', dirty: true, uncommittedFiles: 1, findings: [finding('backend', { ok: false, reason: 'it stopped', output: 'boom' }), finding('frontend', { skipped: true })], failing: ['backend'], summary: '1 of 2 check(s) failing: backend' } },
  cloudReport: {
    detection: { terraform: { present: true, files: ['infra/main.tf'], fileCount: 1, providers: ['google'], resourceCount: 2, resourceTypes: ['google_storage_bucket'] }, gcp: { active: true, signals: ['a bucket'], resources: [] }, aws: { active: false, signals: [], resources: [] }, clouds: ['gcp'], containers: [], scannedAt: now },
    plans: { gcp: { strategy: 'rolling', environment: 'staging', summary: 'In short', steps: [{ step: 'Build' }, 'Ship'], prerequisites: ['An account'], rollback: 'Go back', risks: [{ risk: 'Cost', mitigation: 'a budget' }], terraform: [], ts: now }, aws: null, generic: null },
    terraformFindings: [{ id: 1, relPath: 'infra/main.tf', kind: 'drift', severity: 'high', message: 'A port changed', suggestion: 'Change it here too', ts: now }],
  },
};
const PAGES = {
  Cloud: () => <Cloud {...VIEW_PROPS} />,
  Reliability: () => <Reliability {...VIEW_PROPS} />,
  Repair: () => <Repair {...VIEW_PROPS} />,
  Runtime: () => <Runtime {...VIEW_PROPS} />,
  SchemaPanel: () => <SchemaPanel />,
  Workbench: () => (
    <Workbench
      iteration={{ recent: [1, 2, 3].map((id) => ({ id, status: 'committed', title: `Run ${id}`, scores: { workbench: 80 + id }, startedAt: now, finishedAt: now })) }}
      managers={{ briefs: [{ name: 'Workbench', status: 'ok', headline: 'It starts', stats: { lastBootOk: true, lastBootScore: 90, avgBootScore: 85, bootFailures: 0, autoHealed: 1 }, recommendations: ['Nothing to do'] }] }}
      events={[{ id: 1, type: 'workbench.check', name: 'backend', ok: true, ts: now }, { id: 2, type: 'workbench.fix', file: 'a.py', why: 'a missing import', ts: now }]}
    />
  ),
};
it('does not say that the app starts when there was nothing to start', () => {
  setLocale('en');
  render(<Workbench iteration={{ recent: [] }} events={[]} managers={{ briefs: [{ name: 'Workbench', stats: { lastBootOk: null, lastBootChecked: false } }] }} />);
  expect(screen.getByText('Nothing was checked')).toBeTruthy();
  expect(screen.queryByText('Yes, at the last run')).toBeNull();
});

const BROKEN = /\bundefined\b|\bNaN\b|\[object Object\]/;
const settle = () => act(() => new Promise((r) => { setTimeout(r, 0); }));
const sound = async (container) => {
  expect(container.textContent).not.toMatch(BROKEN);
  // Every variable was given its value.
  expect(container.textContent).not.toMatch(/\{\w+\}/);
  expect(await axe(container, { rules: { 'color-contrast': { enabled: false } } })).toHaveNoViolations();
};

beforeEach(() => {
  Object.keys(api).forEach((k) => delete api[k]);
  const base = mockApi();
  ['reliability', 'flaky', 'regressionCommits', 'bisectResult'].forEach((k) => { api[k] = base[k]; });
  Object.entries(SHAPES).forEach(([k, v]) => { api[k] = vi.fn().mockResolvedValue(v); });
  setLocale('it');
  invalidateResource('*');
});

describe('the pages read well in Italian and work without a mouse', () => {
  for (const [name, page] of Object.entries(PAGES)) {
    it(name, async () => {
      const { container } = render(page());
      await settle();
      expect(container.textContent.length).toBeGreaterThan(40);
      await sound(container);
    });
  }

  for (const { id, label } of SECTIONS_OF.admin) {
    it(`Admin, ${id}`, async () => {
      const { container } = render(<Admin {...VIEW_PROPS} user={user} />);
      await settle();
      fireEvent.click(screen.getByRole('button', { name: t(label) }));
      await settle();
      await sound(container);
    });
  }

  it('Cloud shows a plan written with objects as sentences', async () => {
    const { container } = render(<Cloud {...VIEW_PROPS} />);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'GCP' }));
    expect(screen.getByText('Build')).toBeTruthy();
    expect(screen.getByText('Cost: a budget')).toBeTruthy();
    await sound(container);
  });

  it('Runtime finds a file that starts the app, folder by folder', async () => {
    api.runtimeBrowse = vi.fn(async (dir) => (dir
      ? { cwd: 'ops', parent: '', dirs: [], files: [{ name: 'stack.yml', isCompose: true }] }
      : { cwd: '', parent: null, dirs: ['ops'], files: [] }));
    api.runtimeSetCompose = vi.fn().mockResolvedValue({ ok: true });
    render(<Runtime {...VIEW_PROPS} />);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Un altro file…' }));
    fireEvent.click(await screen.findByRole('button', { name: 'ops' }));
    const file = await screen.findByRole('button', { name: /stack\.yml/ });
    await sound(screen.getByRole('dialog'));
    fireEvent.click(file);
    expect(api.runtimeSetCompose).toHaveBeenCalledWith('ops/stack.yml');
    expect(screen.queryByRole('dialog')).toBeNull();
    await settle();
  });

  it('knows how to say what can be started', () => {
    expect(TARGETS.map(([, label]) => label).filter((w) => !italian[w])).toEqual([]);
  });
});
