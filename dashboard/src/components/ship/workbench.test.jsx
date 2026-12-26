import { afterEach, beforeEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { setLocale } from '../../i18n.js';
import Workbench from '../../views/Workbench.jsx';

beforeEach(() => setLocale('en'));
afterEach(() => { cleanup(); setLocale('en'); });

const check = (name, extra) => ({ type: 'workbench.check', name, ok: true, detail: `${name} detail`, ts: 1, ...extra });
const row = (label) => screen.getByText(label).closest('li').textContent;

it('shows the compilation too, and counts only what this project was judged on', () => {
  render(<Workbench events={[
    check('backend', { skipped: true }), check('frontend', { skipped: true }),
    check('services'), check('build', { ok: false, output: 'main.go:3: undefined: x' }),
  ]} />);
  expect(row('The code compiles')).toContain('counts for 50%');
  expect(row('The code compiles')).toContain('main.go:3');
  expect(row('Every service loads')).toContain('counts for 50%');
  expect(row('The server starts and answers')).not.toContain('counts for');
});

it('names the compilation in Italian', () => {
  setLocale('it');
  render(<Workbench events={[]} />);
  expect(screen.getByText('Il codice si compila')).toBeTruthy();
});
