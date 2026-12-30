import { useCallback, useSyncExternalStore } from 'react';
import { filterNow, onAddress, putInAddress } from './filters.js';
import { leaving } from './unsaved.js';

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
    if (to !== filterNow(name)) leaving(() => putInAddress(name, to || null), '[role="dialog"]'); // what was being written in the panel goes with it
  }, [name]);
  return [id, open];
}
