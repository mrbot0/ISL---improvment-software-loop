import { getLocale, t as tr } from '../../i18n.js';

/** Time and money of the two pages that give work a value: always the same way, with no more figures than they deserve. */
export const cash = (n, currency = 'EUR') => {
  const small = Math.abs(n) < 100 && n !== Math.round(n);
  try { return new Intl.NumberFormat(getLocale(), { style: 'currency', currency, maximumFractionDigits: small ? 2 : 0, minimumFractionDigits: small ? 2 : 0 }).format(n); } catch { return `${Math.round(n)} ${currency}`; }
};
export const hours = (n) => tr('{n} h', { n: Number(n || 0).toLocaleString(getLocale(), { maximumFractionDigits: Math.abs(n) < 10 ? 1 : 0 }) });
export const time = (minutes) => (minutes < 60 ? tr('{n} min', { n: Math.round(minutes) }) : hours(minutes / 60));

/** The letter is a share of what the code cost to write, so it can be said in words. */
export const LETTER = {
  A: ['good', 'up to 5% of what the code cost'], B: ['good', 'from 5 to 10% of what the code cost'], C: ['warn', 'from 10 to 20% of what the code cost'],
  D: ['bad', 'from 20 to 50% of what the code cost'], E: ['bad', 'more than half of what the code cost'],
};
