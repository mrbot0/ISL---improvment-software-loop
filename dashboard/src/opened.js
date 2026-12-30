import { useCallback, useSyncExternalStore } from 'react';
import { filterNow, onAddress, putInAddress } from './filters.js';

/**
 * Which one is open next to its list, in the address: `#/fleet?agent=security`. So the address of the browser is always
 * the one of what is being read, it can be sent, and it opens the same thing. Going to another page closes it.
 *
 * @returns {[string|null, (id: string|number|null) => void]}
 */
export function useOpened(name) {
  const id = useSyncExternalStore(onAddress, () => filterNow(name)) || null;
  const open = useCallback((next) => {
    const to = next == null || next === '' ? '' : String(next);
    if (to !== filterNow(name)) putInAddress(name, to || null);
  }, [name]);
  return [id, open];
}
