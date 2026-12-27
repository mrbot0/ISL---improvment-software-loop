import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { setLocale } from '../../i18n.js';
import { invalidateResource } from '../../hooks.js';

const api = vi.hoisted(() => ({}));
vi.mock('../../api.js', () => ({ api }));

import BacklogGoal from './BacklogGoal.jsx';

beforeEach(() => { setLocale('en'); });
afterEach(() => { cleanup(); invalidateResource('*'); });

const options = () => [...screen.getByLabelText('Mostly in').querySelectorAll('option')].map((o) => o.value);

it('offers the areas the project has, whatever they are called', async () => {
  api.goal = vi.fn().mockResolvedValue({ text: '', area: '', areas: ['packages/core', 'mobile'] });
  api.setGoal = vi.fn().mockResolvedValue({});
  render(<BacklogGoal areas={['backend']} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Set an objective' }));
  expect(options()).toEqual(['', 'packages/core', 'mobile']);
  fireEvent.change(screen.getByLabelText('What should the next runs achieve?'), { target: { value: 'Faster' } });
  fireEvent.change(screen.getByLabelText('Mostly in'), { target: { value: 'mobile' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(api.setGoal).toHaveBeenCalledWith('Faster', 'mobile', { measure: '', target: '' }));
});

it('keeps the area of an objective set before, even if the project has changed', async () => {
  api.goal = vi.fn().mockResolvedValue({ text: 'Safer', area: 'infra', areas: ['core'] });
  render(<BacklogGoal areas={[]} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Change the objective' }));
  expect(options()).toEqual(['', 'core', 'infra']);
  expect(screen.getByLabelText('Mostly in').value).toBe('infra');
});
