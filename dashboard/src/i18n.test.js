import { describe, it, expect, beforeEach } from 'vitest';
import { t, setLocale, getLocale, LOCALES } from './i18n.js';

describe('i18n', () => {
  beforeEach(() => setLocale('en'));
  it('translates a known key per locale', () => {
    expect(t('Fleet')).toBe('Fleet');
    setLocale('it');
    expect(t('Fleet')).toBe('Flotta');
  });
  it('fills in the values of a sentence', () => {
    setLocale('it');
    expect(t('Runs you can restart ({n})', { n: 3 })).toBe('Esecuzioni da far ripartire (3)');
  });
  it('falls back to the key when missing', () => {
    expect(t('nonexistent.key')).toBe('nonexistent.key');
  });
  it('exposes en + it locales and tracks the current one', () => {
    expect(LOCALES).toEqual(expect.arrayContaining(['en', 'it']));
    setLocale('it');
    expect(getLocale()).toBe('it');
  });
});

describe('a language that is not there yet', () => {
  const fresh = async () => {
    const { vi } = await import('vitest');
    vi.resetModules();
    localStorage.clear();
    return import('./i18n.js');
  };

  it('is downloaded when it is chosen, and the page changes once it has arrived', async () => {
    const m = await fresh();
    m.setLocale('it');
    expect(m.getLocale()).toBe('en');
    expect(m.t('Save')).toBe('Save');
    await new Promise((r) => { setTimeout(r, 50); });
    await m.ready();
    expect([m.getLocale(), m.t('Save'), typeof m.serverWords()]).toEqual(['it', 'Salva', 'object']);
  });

  it('does not win over a choice made after it', async () => {
    const m = await fresh();
    m.setLocale('it');
    m.setLocale('en');
    await new Promise((r) => { setTimeout(r, 50); });
    expect(m.getLocale()).toBe('en');
  });

  it('is there before the first page is drawn, when it is the one that was kept', async () => {
    const m0 = await fresh();
    localStorage.setItem('isl.locale', 'it');
    const { vi } = await import('vitest');
    vi.resetModules();
    const m = await import('./i18n.js');
    await m.ready();
    expect(m.t('Save')).toBe('Salva');
    expect(document.documentElement.lang).toBe('it');
    expect(m0).not.toBe(m);
  });
});
