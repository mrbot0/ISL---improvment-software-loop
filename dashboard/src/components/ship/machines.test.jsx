import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { api } from '../../api.js';
import { invalidateResource } from '../../hooks.js';
import { API_SHAPES } from '../../test/shapes.js';
import { ToastProvider } from '../Toast.jsx';
import AdminMachines from './AdminMachines.jsx';

/** The machines that take turns, for who runs ISL. */
const SHAPE = API_SHAPES.machines;
const [rome, milan] = SHAPE.machines;
const show = (more = {}) => { vi.spyOn(api, 'machines').mockResolvedValue({ ...SHAPE, ...more }); render(<ToastProvider><AdminMachines /></ToastProvider>); };
const pass = () => screen.findByRole('button', { name: /Let another one go on/ });
beforeEach(() => invalidateResource('*'));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('the machines', () => {
  it('ISL on one machine says so, and where to read how to add another', async () => {
    show({ kept: false, machines: [], copy: null });
    expect(await screen.findByText(/on this machine only/)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says which one works and which one could go on, and passes the turn after asking', async () => {
    const asked = vi.spyOn(api, 'handOver').mockResolvedValue({ to: ['milan'] });
    show();
    expect(await screen.findByText('at work')).toBeTruthy();
    expect(screen.getByText('ready to go on')).toBeTruthy();
    fireEvent.click(await pass());
    const dialog = await screen.findByRole('dialog');
    expect(asked).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Let it go on' }));
    expect(await screen.findByText(/goes on on milan/)).toBeTruthy();
    expect((await pass()).disabled).toBe(true);
  });

  it('with nobody that is ready the turn cannot be passed, and it says why', async () => {
    show({ machines: [rome, { ...milan, ready: false, trouble: 'The data were written by a newer version of ISL: update ISL on this machine.' }, { ...milan, name: 'turin', ready: false, has: null }, { ...milan, name: 'genoa', ready: false, seenMs: 300_000 }] });
    expect(await screen.findByText(/update ISL on this machine/)).toBeTruthy();
    expect(screen.getByText('receiving the data')).toBeTruthy();
    expect(screen.getByText((_, el) => el.textContent === 'last heard 5m ago' && el.querySelector('time'))).toBeTruthy();
    expect((await pass()).disabled).toBe(true);
  });

  it('a copy that is not made is said, before ISL has to stop for it', async () => {
    show({ machines: [rome], copy: { ...SHAPE.copy, late: 1, error: 'PostgreSQL does not speak as it should' } });
    expect(await screen.findByText(/another machine may start/)).toBeTruthy();
    expect(screen.getByText(/1 big databases|copied more seldom/)).toBeTruthy();
    expect(screen.getByText(/There is no other machine/)).toBeTruthy();
  });
});
