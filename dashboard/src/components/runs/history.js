import { failureText } from './failureWords.js';

/** Questions people ask of the history. "Restartable" is not an ending: runs with different ends can be. */
export const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'committed', label: 'Landed', hint: 'their changes were kept' },
  { id: 'rolled_back', label: 'Rolled back', hint: 'their score was too low, or something broke' },
  { id: 'empty', label: 'No changes', hint: 'they ended without editing a file' },
  { id: 'interrupted', label: 'Interrupted', hint: 'the server stopped, or somebody cancelled them' },
  { id: 'resumable', label: 'Can restart', hint: 'their work can be picked up from where it stopped' },
];

export function filterRuns(runs, { status = 'all', query = '' } = {}) {
  const q = query.trim().toLowerCase();
  return runs.filter((r) => {
    if (status === 'resumable' ? !r.resumable : status !== 'all' && r.status !== status) return false;
    if (!q) return true;
    return `#${r.id} ${r.planTitle || ''} ${failureText(r.failure?.title) || ''}`.toLowerCase().includes(q);
  });
}
