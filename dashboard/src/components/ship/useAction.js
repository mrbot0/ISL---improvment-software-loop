import { useCallback, useState } from 'react';
import { useToast } from '../Toast.jsx';

/**
 * One request at a time, with its failure on screen. `busy` is the name of the action that is running, so
 * only the button that started it shows progress. A failed action resolves to `undefined`.
 */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(null);
  const run = useCallback(async (name, fn) => {
    setBusy(name);
    try {
      return await fn();
    } catch (e) {
      toast(e.message, { type: 'error' });
      return undefined;
    } finally {
      setBusy(null);
    }
  }, [toast]);
  return [busy, run];
}
