import { expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useDashboardStore } from './store.js';

const asked = vi.hoisted(() => []);
const line = vi.hoisted(() => ({}));
vi.mock('./api.js', () => ({ api: { state: () => new Promise((resolve, reject) => { asked.push({ resolve, reject }); }) }, connectEvents: (onEvent) => { line.says = onEvent; return () => {}; }, showing: () => {} }));

it('takes no notice of an answer that arrives after the page was left', async () => {
  const onUnauthorized = vi.fn();
  const here = renderHook(() => useDashboardStore({ onUnauthorized }));
  await act(async () => asked[0].reject(Object.assign(new Error('who are you'), { status: 401 })));
  expect(onUnauthorized).toHaveBeenCalledTimes(1);

  const left = renderHook(() => useDashboardStore({ onUnauthorized }));
  left.unmount();
  await act(async () => asked[1].reject(Object.assign(new Error('who are you'), { status: 401 })));
  expect(onUnauthorized).toHaveBeenCalledTimes(1);
  here.unmount();
});

it('reads the notices again when there is a new one, also when nothing else happens', async () => {
  const { unmount } = renderHook(() => useDashboardStore({ onUnauthorized: () => {} }));
  const before = asked.length;
  act(() => line.says({ type: 'notice.added', kind: 'comment', forUser: 'u1' }));
  await vi.waitFor(() => expect(asked.length).toBe(before + 1));
  unmount();
});
