import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { readFileSync } from 'node:fs';
import { ToastProvider } from './components/Toast.jsx';
import { NOW, PIECES } from '../catalog/pieces.jsx';

/** The catalogue is worth something only while it is whole: a piece nobody put in it is one nobody compares. */
const FILES = ['ui', 'charts', 'charts/Lines', 'Menu', 'Dialog', 'ConfirmDialog', 'Toast', 'Resource', 'table/Table', 'GateRecord', 'Logo', 'TabbedView', 'rules/parts', 'metrics/parts', 'runs/pills', 'runs/Chips', 'runs/PhaseStrip', 'fleet/Switch', 'fleet/Overlay',
  'Pick', 'Failure', 'AlsoHere', 'AskAccess', 'Asks', 'Banners', 'ChangeHistory', 'Edits', 'SignInAgain', 'Comments', 'CopyLink', 'OtherProject', 'Said', 'ShareWith', 'rules/Differences'];
const read = (f) => readFileSync(`${process.cwd()}/${f}`, 'utf8');

beforeAll(() => { vi.spyOn(Date, 'now').mockReturnValue(NOW); });
afterEach(cleanup);

it('every shared piece is in the catalogue', () => {
  const pieces = read('catalog/pieces.jsx');
  const shared = FILES.flatMap((f) => [...read(`src/components/${f}.jsx`).matchAll(/^export (?:default )?(?:const|function) ([A-Z][a-z]\w*)\b/gm)].map((m) => m[1]));
  expect(shared.length).toBeGreaterThan(35);
  expect([...new Set(shared)].filter((n) => !new RegExp(`<${n}\\b`).test(pieces))).toEqual([]);
});

it.each(PIECES.flatMap((p) => Object.keys(p.states).map((s) => [`${p.id}/${s}`, p.states[s]])))('%s shows something, and anybody can use it', async (_name, state) => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
  render(<ToastProvider>{state()}</ToastProvider>);
  expect(document.body.querySelector('button,input,svg,p,span,div,li')).toBeTruthy();
  expect(await axe(document.body, { rules: { region: { enabled: false }, 'heading-order': { enabled: false } } })).toHaveNoViolations();
  quiet.mockRestore();
});
