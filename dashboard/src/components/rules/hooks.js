import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';

/**
 * What the signed-in person may do with the rules of this project. While the answer is missing nothing is
 * switched off: the server refuses what is not allowed, and says why. That is for a button, which waits for a person.
 * What asks something by itself uses `known`, which is a yes only once it was said: asking first would be refused.
 */
export function useRights() {
  const { data } = useResource('governance-roles', () => api.roles());
  const mine = data?.you?.capabilities;
  return { role: data?.you?.role, roleName: data?.you?.roleName, can: (capability) => !mine || mine.includes(capability), known: (capability) => !!mine?.includes(capability) };
}

/** Runs one request at a time and shows its failure. Resolves to undefined when it failed. */
export function useAction(toast) {
  const [busy, setBusy] = useState(false);
  /** `undo`, given the answer, returns what puts things back, or nothing when there is no way back. */
  const act = async (request, done, undo) => {
    setBusy(true);
    try {
      const answer = await request();
      if (done) toast?.(done, { type: 'success', undo: undo?.(answer) || null });
      return answer ?? true;
    } catch (e) {
      toast?.(e.message, { type: 'error' });
      return undefined;
    } finally {
      setBusy(false);
    }
  };
  return [busy, act];
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** A form over a saved value: it follows the server until something is edited, and again once they agree. */
export function useDraft(saved) {
  const [draft, setDraft] = useState(null);
  const dirty = draft != null && !same(draft, saved);
  useEffect(() => { if (draft != null && !dirty) setDraft(null); }, [draft, dirty]);
  const value = draft ?? saved;
  return { value, dirty, set: (patch) => setDraft({ ...value, ...patch }), replace: setDraft, undo: () => setDraft(null) };
}

/** For a job that goes on after its request was answered: ask often while it runs, and not at all otherwise. */
export function useRunning(key, fetcher, every = 5000) {
  const [running, setRunning] = useState(false);
  const res = useResource(key, fetcher, { interval: running ? every : 0 });
  const seen = !!res.data?.running;
  useEffect(() => { setRunning(seen); }, [seen]);
  return { ...res, running, setRunning };
}
