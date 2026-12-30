import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { API_SHAPES } from './test/shapes.js';

const { api } = vi.hoisted(() => ({ api: {} }));
vi.mock('./api.js', () => ({ api }));

import { SURFACES, coloursFor, contrast, dressed, seen, wear } from './companyLook.js';
import { invalidateResource } from './hooks.js';
import { setLocale } from './i18n.js';
import { Logo, LogoMark } from './components/Logo.jsx';
import { ToastProvider } from './components/Toast.jsx';
import Login from './components/Login.jsx';
import AdminLook from './components/ship/AdminLook.jsx';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const NO_COLOUR = { rules: { 'color-contrast': { enabled: false } } };
beforeEach(() => {
  setLocale('en');
  invalidateResource('*');
  for (const [k, v] of Object.entries(API_SHAPES)) api[k] = vi.fn().mockResolvedValue(v);
});
afterEach(() => act(() => wear({})));

it('knows the surfaces of the page', () => {
  const css = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'index.css'), 'utf8');
  const blocks = { dark: css.indexOf(":root[data-theme='dark'] {"), light: css.indexOf(":root[data-theme='light'] {"), darkHigh: css.indexOf(":root[data-theme='dark'][data-contrast='high'] {"), lightHigh: css.indexOf(":root[data-theme='light'][data-contrast='high'] {") };
  for (const [theme, at] of Object.entries(blocks)) {
    expect(at, theme).toBeGreaterThan(-1);
    for (const [step, rgb] of Object.entries(SURFACES[theme])) expect(css.slice(at).match(new RegExp(`--ink-${step}: ([\\d ]+);`))[1], `${theme} ${step}`).toBe(rgb.join(' '));
  }
});

it('makes every colour readable on every theme, and leaves alone the ones that are', () => {
  const colours = ['#000000', '#ffffff', '#ffd400', '#0a1f44', '#808080', '#00ff00', '#1a73e8', '#c8102e', '#767676', '#5b2be0'];
  for (let i = 0; i < 40; i++) colours.push(`#${((i * 7_919_777) % 0xffffff).toString(16).padStart(6, '0')}`);
  for (const hex of colours) for (const [theme, surfaces] of Object.entries(SURFACES)) {
    const c = coloursFor(hex, theme);
    const about = `${hex} on ${theme}`;
    for (const s of Object.values(surfaces)) {
      expect(contrast(c.brand, s), about).toBeGreaterThanOrEqual(3);
      expect(contrast(c['brand-light'], s), about).toBeGreaterThanOrEqual(3);
      expect(contrast(seen(hex, theme), s), about).toBeGreaterThanOrEqual(3);
      expect(contrast(c['brand-text'], s), about).toBeGreaterThanOrEqual(theme.endsWith('High') ? 7 : 4.5);
    }
    expect(contrast(c.onbrand, c.brand), about).toBeGreaterThanOrEqual(4.5);
    expect(contrast(c.onbrand, c['brand-light']), about).toBeGreaterThanOrEqual(4.5);
  }
  expect(coloursFor('#1a73e8', 'dark').brand).toEqual([26, 115, 232]);
  expect(coloursFor('#1a73e8', 'light').brand).toEqual([26, 115, 232]);
  expect(coloursFor('#ffd400', 'dark').onbrand).toEqual([0, 0, 0]);
});

it('puts it on, and takes it off', () => {
  document.head.insertAdjacentHTML('beforeend', '<link rel="icon" href="/icons/icon.svg" type="image/svg+xml">');
  const { rerender } = render(<Logo subtitle="With ISL" />);
  expect(screen.getByLabelText('ISL')).toBeTruthy();
  act(() => wear({ name: 'Acme Works', color: '#1a73e8', logo: '/api/look/logo?v=1' }));
  expect(screen.getByText('Acme Works')).toBeTruthy();
  expect(screen.getByAltText('Acme Works').getAttribute('src')).toBe('/api/look/logo?v=1');
  expect(document.getElementById('company-look').textContent).toContain('--brand:26 115 232');
  expect(document.querySelector('link[rel="icon"]').getAttribute('href')).toBe('/api/look/logo?v=1');
  act(() => wear({ logo: '/api/look/logo?v=2' }));
  expect(screen.queryByText('With ISL')).toBeNull(); // a logo alone says it by itself
  expect(document.getElementById('company-look').textContent).toBe('');
  act(() => wear({ accent: '#00b3a4' })); // the second one alone: the first stays the one of ISL
  expect(document.getElementById('company-look').textContent).toMatch(/--pick:.*--here:/);
  expect(document.getElementById('company-look').textContent).not.toContain('--brand:');
  act(() => wear({ logo: '/api/look/logo?v=2', logoDark: '/api/look/logo-dark?v=1' }));
  expect(screen.getAllByAltText('ISL').map((i) => [i.getAttribute('src'), i.className.match(/only-\w+/)[0]])).toEqual([['/api/look/logo?v=2', 'only-light'], ['/api/look/logo-dark?v=1', 'only-dark']]);
  act(() => wear({}));
  rerender(<LogoMark />);
  expect(screen.getByLabelText('ISL, Improvement Software Loop')).toBeTruthy();
  expect(document.querySelector('link[rel="icon"]').getAttribute('href')).toBe('/icons/icon.svg');
});

it('does without it when it does not come', async () => {
  api.look.mockRejectedValue(new Error('down'));
  await dressed();
  api.look.mockResolvedValue({ ...API_SHAPES.look, name: 'Acme', color: null, logo: null, plate: false });
  await act(dressed);
  render(<Logo />);
  expect(screen.getByText('Acme')).toBeTruthy();
});

it('is changed by who administers, and seen before it is saved', async () => {
  api.look.mockResolvedValue({ ...API_SHAPES.look, name: 'Acme', color: '#ffd400', logo: null, plate: false });
  api.saveLook = vi.fn().mockResolvedValue({ ...API_SHAPES.look, name: 'Acme', color: '#0a1f44', logo: '/api/look/logo?v=3', plate: true });
  const { container } = render(<ToastProvider><AdminLook /></ToastProvider>);
  expect((await screen.findByLabelText('Name')).value).toBe('Acme');
  expect(screen.getByText(/On the light theme · made darker/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Colour'), { target: { value: 'blue' } });
  expect(screen.getByText('Save').disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('Colour'), { target: { value: '#0a1f44' } });
  expect(screen.getByText(/On the dark theme · made lighter/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Picture of the logo'), { target: { files: [new File([Uint8Array.from(atob('iVBORw0KGgo='), (c) => c.charCodeAt(0))], 'l.png', { type: 'image/png' })] } });
  fireEvent.click(await screen.findByLabelText(/On a white background/));
  expect(await axe(container, NO_COLOUR)).toHaveNoViolations();
  fireEvent.click(screen.getByText('Save'));
  await waitFor(() => expect(api.saveLook).toHaveBeenCalledWith({ color: '#0a1f44', plate: true, logo: PNG })); // only what changed
  await screen.findByText('This is how everybody sees it now');
  expect(document.getElementById('company-look').textContent).toContain('--brand:');
  fireEvent.click(screen.getByText('Go back to the look of ISL'));
  await waitFor(() => expect(api.saveLook).toHaveBeenLastCalledWith({ name: null, color: null, accent: null, logo: null, logoDark: null, plate: false }));
});

it('says which ISL this is, unless the machine where it runs has already said it', async () => {
  api.look.mockResolvedValue({ ...API_SHAPES.look, name: null, color: null, logo: null, plate: false, place: null });
  api.saveLook = vi.fn().mockResolvedValue({ ...API_SHAPES.look, name: null, color: null, logo: null, plate: false, place: { name: 'Test', tone: 'info', fixed: false } });
  const { unmount } = render(<ToastProvider><AdminLook /></ToastProvider>);
  fireEvent.change(await screen.findByLabelText(/^What this ISL is/), { target: { value: ' Test ' } });
  fireEvent.change(screen.getByLabelText(/^Colour of the label/), { target: { value: 'info' } });
  expect(screen.getByText(/^This ISL is:/).parentElement.textContent).toBe('This ISL is: Test');
  fireEvent.click(screen.getByText('Save'));
  await waitFor(() => expect(api.saveLook).toHaveBeenCalledWith({ place: { name: 'Test', tone: 'info' } }));
  unmount();
  invalidateResource('*');
  api.look.mockResolvedValue({ ...API_SHAPES.look, name: null, color: null, logo: null, plate: false, place: { name: 'Production', tone: 'bad', fixed: true } });
  render(<ToastProvider><AdminLook /></ToastProvider>);
  expect((await screen.findByLabelText(/^What this ISL is/)).disabled).toBe(true);
  expect(screen.getByText(/decided by ISL_ENVIRONMENT/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Acme' } });
  fireEvent.click(screen.getByText('Save'));
  await waitFor(() => expect(api.saveLook).toHaveBeenLastCalledWith({ name: 'Acme' }));
});

it('says what the company wants to who is about to sign in, and shows it before it is saved', async () => {
  const saved = { ...API_SHAPES.look, signIn: { text: 'Use your company account.\nThe desk is open from 8 to 18.', links: [{ label: 'Help desk', url: 'mailto:help@example.test' }, { label: 'Privacy', url: 'https://example.test/privacy' }], picture: '/api/look/sign-in?v=1' } };
  act(() => wear(saved));
  const out = render(<Login />);
  expect(screen.getByText(/The desk is open/).className).toContain('whitespace-pre-line');
  expect(screen.getByText('Help desk').getAttribute('target')).toBeNull();
  expect(screen.getByText('Privacy').getAttribute('rel')).toBe('noreferrer');
  expect(out.container.querySelector('img[alt=""]').getAttribute('src')).toBe('/api/look/sign-in?v=1');
  await act(async () => {});
  expect(await axe(out.container, NO_COLOUR)).toHaveNoViolations();
  out.unmount();

  api.look.mockResolvedValue(saved);
  api.saveLook = vi.fn().mockResolvedValue(saved);
  const { container } = render(<ToastProvider><AdminLook /></ToastProvider>);
  expect((await screen.findByLabelText('Address of link 1')).value).toBe('help@example.test');
  expect(await axe(container, NO_COLOUR)).toHaveNoViolations();
  fireEvent.change(screen.getByLabelText(/^A message for who arrives/), { target: { value: 'Welcome.' } });
  fireEvent.click(screen.getByLabelText('Remove link 2'));
  fireEvent.click(screen.getByText('See how it comes out'));
  const trial = screen.getByRole('dialog', { name: 'How the page to sign in on comes out' });
  expect(trial.textContent).toContain('Welcome.');
  expect(trial.textContent).not.toContain('Privacy');
  await act(async () => { fireEvent.click(screen.getByText('Close the trial')); });
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.change(screen.getByLabelText('Picture of the page to sign in on'), { target: { files: [new File([new Uint8Array(1001 * 1024)], 'big.png', { type: 'image/png' })] } });
  expect(screen.getByText('This picture is too heavy: 1000 KB at most.')).toBeTruthy();
  fireEvent.click(screen.getByText('Save'));
  await waitFor(() => expect(api.saveLook).toHaveBeenCalledWith({ text: 'Welcome.', links: [{ label: 'Help desk', url: 'help@example.test' }] }));
});
