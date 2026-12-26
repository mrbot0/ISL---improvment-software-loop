import { t as tr } from '../../i18n.js';

/** Counted things. Singular and plural are two sentences, because languages do not agree on how to make one from the other. */
export const nFiles = (n) => (n === 1 ? tr('1 file') : tr('{n} files', { n }));
export const nRuns = (n) => (n === 1 ? tr('1 run') : tr('{n} runs', { n }));
export const nChanges = (n) => (n === 1 ? tr('1 change') : tr('{n} changes', { n }));
export const nImprovements = (n) => (n === 1 ? tr('1 improvement') : tr('{n} improvements', { n }));
export const nFeatures = (n) => (n === 1 ? tr('1 feature') : tr('{n} features', { n }));
export const nProposals = (n) => (n === 1 ? tr('1 proposal') : tr('{n} proposals', { n }));

/** An elapsed time: "42s", "3m 05s". */
export const elapsed = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
};
