import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const { api } = vi.hoisted(() => ({ api: {} }));
vi.mock('../../api.js', () => ({ api }));

import { ServiceLog } from './RuntimeLog.jsx';
import ServiceList from './ServiceList.jsx';
import { invalidateResource } from '../../hooks.js';
import { setLocale } from '../../i18n.js';

const service = { name: 'worker', state: 'running', health: null, ports: '8081' };

beforeEach(() => {
  setLocale('en');
  Object.assign(api, {
    runtimeServiceLogs: vi.fn().mockResolvedValue({ ok: true, output: 'listening on 8081' }),
    runtimeService: vi.fn().mockResolvedValue({ ok: true, output: '' }),
  });
  invalidateResource('*');
});

describe('the log of one service', () => {
  it('is read when it is opened, and again with more lines', async () => {
    render(<ServiceLog name="worker" onClose={() => {}} />);
    expect(await screen.findByText('listening on 8081')).toBeTruthy();
    expect(api.runtimeServiceLogs).toHaveBeenCalledWith('worker', 200);
    fireEvent.change(screen.getByLabelText('How many lines'), { target: { value: '1000' } });
    await waitFor(() => expect(api.runtimeServiceLogs).toHaveBeenLastCalledWith('worker', 1000));
  });

  it('shows what went wrong instead of an empty log', async () => {
    api.runtimeServiceLogs.mockResolvedValue({ ok: false, output: 'no such service' });
    render(<ServiceLog name="worker" onClose={() => {}} />);
    expect(await screen.findByText('The log could not be read:')).toBeTruthy();
    expect(screen.getByText('no such service')).toBeTruthy();
  });
});

describe('the services', () => {
  it('opens the log and the page of a service', () => {
    const onRead = vi.fn();
    render(<ServiceList services={[service]} reading={null} onRead={onRead} />);
    fireEvent.click(screen.getByRole('button', { name: 'Log of worker' }));
    expect(onRead).toHaveBeenCalledWith('worker');
    expect(screen.getByRole('link', { name: 'Open worker on port 8081' }).href).toContain(':8081');
  });

  it('says why a service did not start', async () => {
    api.runtimeService.mockResolvedValue({ ok: false, output: 'pulling\nport is already allocated' });
    render(<ServiceList services={[{ ...service, state: 'exited' }]} reading={null} onRead={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start: worker' }));
    expect((await screen.findByRole('alert')).textContent).toContain('port is already allocated');
  });
});
