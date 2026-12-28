import { expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useDashboardStore } from './store.js';

const asked = vi.hoisted(() => []);
vi.mock('./api.js', () => ({ api: { state: () => new Promise((resolve, reject) => { asked.push({ resolve, reject }); }) }, connectEvents: () => () => {}, showing: () => {} }));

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
