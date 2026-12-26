import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { setLocale } from '../../i18n.js';
import { invalidateResource } from '../../hooks.js';

const api = vi.hoisted(() => ({}));
vi.mock('../../api.js', () => ({ api }));

import Services from '../../views/Services.jsx';

const service = (name, extra = {}) => ({ name, language: 'node', state: 'implemented', files: 2, dependsOn: [], findings: [], health: 100, ...extra });
const answer = (services, totals) => ({ services, totals: { services: services.length, implemented: 1, scaffolds: 0, findings: 1, ...totals }, health: 50, scannedAt: 1 });

beforeEach(() => { setLocale('en'); });
afterEach(() => { cleanup(); setLocale('en'); invalidateResource('*'); });

describe('Services', () => {
  it('does not give full marks to a project that has no services', async () => {
    api.services = vi.fn().mockResolvedValue({ services: [], totals: { services: 0, findings: 0, critical: 0, high: 0 }, health: 100, scannedAt: 1 });
    const { container } = render(<Services />);
    expect(await screen.findByText('No separate services')).toBeTruthy();
    expect(container.textContent).not.toContain('100');
  });

  it('says what the scan could not read instead of calling it perfect or empty', async () => {
    api.services = vi.fn().mockResolvedValue(answer([service('ranking', { language: 'Go', files: 3, health: undefined }), service('mailer', { state: 'empty', files: 0, health: 0 })], { scaffolds: 1 }));
    render(<Services />);
    expect((await screen.findByRole('button', { name: /^ranking/ })).textContent).toMatch(/not checked/);
    expect(screen.getByRole('button', { name: /^ranking/ }).textContent).toMatch(/Go.*3 files/);
    expect(screen.getByRole('button', { name: /^ranking/ }).textContent).not.toMatch(/100|undefined/);
  });

  it('gives no marks when nothing could be checked', async () => {
    api.services = vi.fn().mockResolvedValue({ ...answer([service('ranking', { language: 'Go', health: undefined })], { findings: 0 }), health: null });
    const { container } = render(<Services />);
    expect(await screen.findByText('Nothing was checked here')).toBeTruthy();
    expect(screen.queryByText('No weak points found')).toBeNull();
    expect(container.textContent).not.toMatch(/\/100|null/);
    setLocale('it');
    cleanup();
    render(<Services />);
    expect(await screen.findByText('Qui non è stato controllato niente')).toBeTruthy();
  });

  it('speaks of no particular business', async () => {
    api.services = vi.fn().mockResolvedValue(answer([service('one')], { findings: 0 }));
    const { container } = render(<Services />);
    await screen.findByText('No weak points found');
    expect(container.textContent).not.toMatch(/payment|charge|customer/i);
  });

  it('shows the weak points of one service when it is chosen, in Italian too', async () => {
    setLocale('it');
    const finding = (detail) => ({ kind: 'no_timeout', severity: 'high', file: 'a', line: 3, detail });
    api.services = vi.fn().mockResolvedValue(answer([service('one', { findings: [finding('first')] }), service('two', { findings: [finding('second')] })], { findings: 2 }));
    render(<Services />);
    expect(await screen.findAllByText('Può aspettare per sempre')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: /^two/ }));
    expect(screen.queryByText('first')).toBeNull();
    expect(screen.getByText('second')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Mostra tutti' }));
    expect(screen.getByText('first')).toBeTruthy();
  });
});
