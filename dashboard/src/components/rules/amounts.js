import { getLocale } from '../../i18n.js';

/** Tokens and money, as they are read: "48K", "€2.50". */
export const count = (n) => new Intl.NumberFormat(getLocale(), { notation: 'compact', maximumFractionDigits: 1 }).format(Number(n) || 0);
export const money = (n, currency = 'EUR') => {
  try { return new Intl.NumberFormat(getLocale(), { style: 'currency', currency }).format(n); } catch { return `${Number(n).toFixed(2)} ${currency}`; }
};
