import { useLayoutEffect, useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, renderHook, waitFor, act } from '@testing-library/react';
import { useResource, invalidateResource, useWhenChanged } from './hooks.js';

describe('useResource', () => {
  it('fetches, exposes data, and dedups concurrent callers', async () => {
    const fetcher = vi.fn().mockResolvedValue({ n: 1 });
    const a = renderHook(() => useResource('k1', fetcher));
    const b = renderHook(() => useResource('k1', fetcher)); // same key, concurrent
    await waitFor(() => expect(a.result.current.data).toEqual({ n: 1 }));
    expect(b.result.current.data).toEqual({ n: 1 });
    // Both mounted but only one network call thanks to in-flight dedup.
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('paints instantly from cache on a later mount', async () => {
    const fetcher = vi.fn().mockResolvedValue({ n: 2 });
    const first = renderHook(() => useResource('k2', fetcher));
    await waitFor(() => expect(first.result.current.data).toEqual({ n: 2 }));
    const second = renderHook(() => useResource('k2', fetcher));
    expect(second.result.current.data).toEqual({ n: 2 }); // cached, no spinner
  });

  it('invalidateResource refetches mounted views live', async () => {
    let val = 3;
    const fetcher = vi.fn(() => Promise.resolve({ n: val }));
    const { result } = renderHook(() => useResource('k3', fetcher));
    await waitFor(() => expect(result.current.data).toEqual({ n: 3 }));
    val = 4;
    await act(async () => {
      invalidateResource('k3');
    });
    await waitFor(() => expect(result.current.data).toEqual({ n: 4 }));
  });
});

describe('asking again', () => {
  it('does not take the answer of a request that left before, and tells every view that shows the same', async () => {
    const answers = [];
    const fetcher = vi.fn(() => new Promise((r) => { answers.push(r); }));
    const [a, b] = [renderHook(() => useResource('k4', fetcher)), renderHook(() => useResource('k4', fetcher))];
    await waitFor(() => expect(answers).toHaveLength(1));
    await act(async () => { a.result.current.refetch(); }); // something was saved in the meantime
    expect(answers).toHaveLength(2);
    await act(async () => { answers[1]({ n: 'new' }); });
    await act(async () => { answers[0]({ n: 'old' }); });
    expect([a.result.current.data, b.result.current.data]).toEqual([{ n: 'new' }, { n: 'new' }]);
    expect(renderHook(() => useResource('k4', fetcher)).result.current.data).toEqual({ n: 'new' });
  });
});

describe('a form over something saved', () => {
  function Form({ saved }) {
    const [value, setValue] = useState(saved);
    useLayoutEffect(() => setValue('just typed'), []); // whoever is quicker than the effects
    useWhenChanged(saved, () => setValue(saved));
    return <p>{value}</p>;
  }

  it('keeps what was typed as soon as it appeared, and follows what is saved later', () => {
    const { container, rerender } = render(<Form saved="blue" />);
    expect(container.textContent).toBe('just typed');
    rerender(<Form saved="blue" />);
    expect(container.textContent).toBe('just typed');
    rerender(<Form saved="green" />);
    expect(container.textContent).toBe('green');
  });
});
