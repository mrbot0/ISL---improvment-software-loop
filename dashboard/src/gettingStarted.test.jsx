import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';

const api = vi.hoisted(() => ({}));
vi.mock('./api.js', () => ({ api }));

import LanguageChoice from './components/LanguageChoice.jsx';
import WhatItReads from './components/fleet/WhatItReads.jsx';
import FirstRun from './components/project/FirstRun.jsx';
import ApprovalPolicy from './components/rules/ApprovalPolicy.jsx';
import AdminLanguages from './components/ship/AdminLanguages.jsx';
import { newRule, READY_RULES } from './components/rules/policyDraft.js';
import { invalidateResource } from './hooks.js';
import { getLocale, renewWords, setLocale, t } from './i18n.js';
import { API_SHAPES } from './test/shapes.js';
import { ToastProvider } from './components/Toast.jsx';

const quiet = { rules: { 'color-contrast': { enabled: false } } };
beforeEach(() => {
  setLocale('en');
  for (const k of Object.keys(api)) delete api[k];
  for (const [name, shape] of Object.entries(API_SHAPES)) api[name] = vi.fn(async () => structuredClone(shape));
  for (const name of ['setScope', 'controlRun', 'controlStart', 'contextBuild', 'translateLanguage', 'saveLanguage', 'removeLanguage', 'stopLanguage', 'languageWords', 'setPolicy']) api[name] = vi.fn(async () => ({}));
});
afterEach(() => { cleanup(); invalidateResource('*'); vi.unstubAllGlobals(); });

it('shows everything an agent is told, piece by piece, in both ways it works', async () => {
  const { container } = render(<WhatItReads agent={{ id: 'quality' }} />);
  expect(api.agentInstructions).not.toHaveBeenCalled(); // only when somebody asks
  fireEvent.click(screen.getByText('Read the complete instructions'));
  expect(await screen.findByText('Read before you write.')).toBeTruthy();
  fireEvent.click(screen.getByText('When it works on its own'));
  expect(screen.getByText('You write small changes.')).toBeTruthy();
  expect(await axe(container, quiet)).toHaveNoViolations();
});

it('takes a new project from its folder to the first run', async () => {
  const project = { id: 'shop', name: 'Shop' };
  const onSwitch = vi.fn(async () => {});
  const onNavigate = vi.fn();
  const onClose = vi.fn();
  const page = (activeId) => <FirstRun project={project} activeId={activeId} events={[]} onSwitch={onSwitch} onNavigate={onNavigate} onClose={onClose} />;
  api.context.mockResolvedValue({ profile: null, questions: [], pending: 0, documents: {} });
  const { rerender, container } = render(page('other'));
  fireEvent.click(screen.getByText('Open the project'));
  await waitFor(() => expect(onSwitch).toHaveBeenCalledWith('shop'));
  rerender(page('shop'));
  fireEvent.click(await screen.findByText('Read the project'));
  await waitFor(() => expect(api.contextBuild).toHaveBeenCalled());
  api.context.mockResolvedValue(structuredClone(API_SHAPES.context));
  invalidateResource('context:status');
  expect(await screen.findByText('A rental marketplace')).toBeTruthy();
  expect(await axe(container, quiet)).toHaveNoViolations();
  fireEvent.click(await screen.findByText('Go on'));
  fireEvent.click(await screen.findByLabelText('Backend'));
  fireEvent.click(screen.getByText('Go on'));
  await waitFor(() => expect(api.setScope).toHaveBeenCalledWith({ focus: { ux: 0, backend: 80 } }));
  fireEvent.click(await screen.findByText('Do one run'));
  await waitFor(() => expect(onNavigate).toHaveBeenCalledWith('runs'));
  expect(api.controlRun).toHaveBeenCalled();
  expect(onClose).toHaveBeenCalled();
});

it('has nothing to read of a software that does not exist yet: it shows what was answered, and who is looking online', async () => {
  const notes = [{ ...API_SHAPES.researchDesk.notes[0], state: 'working' }, { ...API_SHAPES.researchDesk.notes[0], id: 99, state: 'done' }];
  api.researchDesk.mockResolvedValue({ ...structuredClone(API_SHAPES.researchDesk), closed: null, notes });
  api.context.mockResolvedValue({ profile: null, pending: 0, documents: {}, questions: [{ id: 1, question: 'What must never happen?', answer: 'A lost order', source: 'user' }] });
  setLocale('it');
  render(<FirstRun project={{ id: 'shop', name: 'Shop', kind: 'new', look: true }} activeId="shop" events={[]} onSwitch={vi.fn()} onNavigate={vi.fn()} onClose={vi.fn()} />);
  expect(await screen.findByText('A lost order')).toBeTruthy();
  expect(screen.getByText('Che cosa non deve mai succedere?')).toBeTruthy();
  expect(await screen.findByText(/mancano ancora 1 risposte/)).toBeTruthy();
  expect(screen.queryByText('Leggi il progetto')).toBeNull();
  fireEvent.click(screen.getByText('Avanti'));
  expect(await screen.findByLabelText('Backend')).toBeTruthy();
});

it('builds approval rules from ready-made ones and from names ISL knows', async () => {
  expect(READY_RULES.map((r) => newRule([{ rule: { id: r.id } }], r).rule.id)).toEqual(READY_RULES.map((r) => `${r.id}-2`));
  render(<ApprovalPolicy toast={vi.fn()} />);
  fireEvent.change(await screen.findByLabelText('Add a ready-made rule'), { target: { value: 'high-risk' } });
  const added = screen.getByDisplayValue('high-risk').closest('li');
  expect(within(added).getByDisplayValue('high-risk')).toBeTruthy();
  fireEvent.change(within(added).getByLabelText('Add a condition'), { target: { value: 'agents' } });
  fireEvent.click(within(added).getByText('+ tests'));
  expect(within(added).getByLabelText(/^Agents/).value).toBe('tests');
  expect(within(added).queryByText('+ tests')).toBeNull();
});

it('uses a language an administrator added, and falls back to English', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url) => (url === '/api/languages/es' ? { ok: true, json: async () => ({ pages: { Save: 'Guardar' }, server: {} }) } : { ok: false })));
  setLocale('fr');
  await new Promise((r) => { setTimeout(r, 0); });
  expect(getLocale()).toBe('en'); // nobody wrote it
  setLocale('es');
  await waitFor(() => expect(getLocale()).toBe('es'));
  expect([t('Save'), t('Close')]).toEqual(['Guardar', 'Close']);
  fetch.mockImplementation(async () => ({ ok: true, json: async () => ({ pages: { Save: 'Guardar', Close: 'Cerrar' }, server: {} }) }));
  await renewWords('es');
  expect(t('Close')).toBe('Cerrar');
});

it('adds, completes and removes a language', async () => {
  api.languages.mockResolvedValue({ languages: [{ code: 'es', name: 'Español', sentences: 10, updatedAt: Date.now(), working: null, problem: null }] });
  const { container } = render(<ToastProvider><AdminLanguages /></ToastProvider>);
  fireEvent.click(await screen.findByText('Translate what is missing'));
  await waitFor(() => expect(api.translateLanguage).toHaveBeenCalledWith('es', expect.objectContaining({ name: 'Español', pages: expect.arrayContaining(['Save']) })));
  expect(api.translateLanguage).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(api.languages.mock.calls.length).toBeGreaterThan(1)); // the list is read again
  expect(screen.getByText('Have the model translate it').disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('Two letters'), { target: { value: 'FR' } });
  fireEvent.change(screen.getByLabelText('Name of the language, as its speakers write it'), { target: { value: 'Français' } });
  const file = new File([JSON.stringify({ pages: { Save: 'Enregistrer' }, server: {} })], 'fr.json');
  file.text = async () => JSON.stringify({ pages: { Save: 'Enregistrer' }, server: {} });
  fireEvent.change(screen.getByLabelText('Translated file'), { target: { files: [file] } });
  await waitFor(() => expect(api.saveLanguage).toHaveBeenCalledWith('fr', { pages: { Save: 'Enregistrer' }, server: {}, name: 'Français' }));
  fireEvent.click(screen.getByLabelText('Remove Español'));
  await waitFor(() => expect(api.removeLanguage).toHaveBeenCalledWith('es'));
  await screen.findByText('Language loaded');
  expect(screen.queryByText(/is not a function/)).toBeNull();
  expect(await axe(container, quiet)).toHaveNoViolations();
});

it('offers every language in the menu of the person', async () => {
  api.languages.mockResolvedValue({ languages: [{ code: 'es', name: 'Español' }, { code: 'fr', name: 'Français' }] });
  const onChange = vi.fn();
  render(<LanguageChoice value="en" onChange={onChange} />);
  fireEvent.change(await screen.findByRole('combobox'), { target: { value: 'fr' } });
  expect(onChange).toHaveBeenCalledWith('fr');
});
