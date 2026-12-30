import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { axe } from 'vitest-axe';

const { api } = vi.hoisted(() => ({ api: { savePreferences: vi.fn(() => Promise.resolve({})) } }));
vi.mock('./api.js', () => ({ api }));

import italian from './i18n.it.js';
import words from './i18n/it/help.js';
import { setLocale } from './i18n.js';
import { NEWS } from './news.js';
import { HELP, WORDS } from './pageHelp.js';
import { ALL_PAGES } from './pages.js';
import { forgetPrefs } from './prefs.js';
import { SECTIONS_OF } from './sections.js';
import { newsFor } from './whatsNew.js';
import Help from './components/shell/Help.jsx';
import PageHelp from './components/shell/PageHelp.jsx';
import WhatsNew from './components/shell/WhatsNew.jsx';

const TABS = ALL_PAGES.flatMap((p) => p.tabs);
const ids = TABS.map((t) => t.id);
beforeEach(() => { setLocale('en'); forgetPrefs(); });
afterEach(() => vi.clearAllMocks());

describe('the help of the pages', () => {
  it('is there for every page, and leads only to pages that exist', () => {
    expect(Object.keys(HELP).sort()).toEqual([...ids].sort());
    for (const [id, { ask, words: used, see }] of Object.entries(HELP)) {
      expect(ask.length, id).toBeGreaterThan(0);
      for (const [question, answer] of ask) { expect(question, id).toMatch(/[?.]$/); expect(answer, id).toMatch(/[.!]$/); }
      expect(used.filter((w) => !WORDS[w]), id).toEqual([]);
      expect(see.filter((s) => s === id || !ids.includes(s)), id).toEqual([]);
    }
    const used = new Set(Object.values(HELP).flatMap((h) => h.words));
    expect(Object.keys(WORDS).filter((w) => !used.has(w))).toEqual([]);
  });

  // What the help calls by its name has to be on the pages with that very name, or who looks for it does not find it.
  const EXAMPLES = ['the import must also work with very large files', 'improve the import', 'SKILL.md', 'in all or in none', '3 h ago'];
  it('calls things as the pages call them, in both languages', () => {
    const quoted = (s, a, b) => [...s.matchAll(new RegExp(`${a}([^${b}]+)${b}`, 'g'))].map((m) => m[1]);
    const wrong = [];
    for (const [en, it] of Object.entries(words)) {
      const names = quoted(en, '“', '”'), theirs = quoted(it, '«', '»');
      if (names.length !== theirs.length) wrong.push(`${en}: ${names.length} names, ${theirs.length} in Italian`);
      names.forEach((name, i) => { if (!EXAMPLES.includes(name) && italian[name]?.replace(/’/g, "'") !== theirs[i]?.replace(/’/g, "'")) wrong.push(`“${name}” is ${italian[name]}, not ${theirs[i]}`); });
    }
    expect(wrong).toEqual([]);
  });

  it('is all translated, and nothing translated is left over', () => {
    const said = [...Object.values(WORDS).flat(), ...Object.values(HELP).flatMap((h) => h.ask.flat()), ...NEWS.flatMap((n) => [n.title, ...n.items.flatMap((i) => [i.name, i.text])])];
    expect(said.filter((s) => !italian[s])).toEqual([]);
    expect(Object.keys(words).filter((s) => !said.includes(s))).toEqual([]);
  });

  it('answers beside the page, and says where to go only if one may', async () => {
    const close = vi.fn(); const chat = vi.fn();
    render(<PageHelp tab={TABS.find((t) => t.id === 'overview')} canOpen={(id) => id !== 'flow'} onChat={chat} onShortcuts={() => {}} onClose={close} />);
    const panel = screen.getByRole('dialog', { name: 'Help with this page' });
    expect(screen.getByRole('heading', { name: HELP.overview.ask[0][0] })).toBeTruthy();
    expect(HELP.overview.see).toContain('flow');
    expect(screen.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(HELP.overview.see.filter((s) => s !== 'flow').map((s) => `#/${s}`));
    expect(await axe(panel, { rules: { 'color-contrast': { enabled: false } } })).toHaveNoViolations();
    fireEvent.click(screen.getByText('Ask Alfred'));
    expect([close.mock.calls.length, chat.mock.calls.length]).toEqual([1, 1]);
  });
});

describe('what is new', () => {
  it('goes from the newest, and leads where there is something', () => {
    const days = NEWS.map((n) => n.id);
    expect(days).toEqual([...new Set(days)].sort().reverse());
    for (const { to } of NEWS.flatMap((n) => n.items)) {
      if (!to) continue;
      const [tab, show] = to.split('?show=');
      expect(ids, to).toContain(tab);
      if (show && SECTIONS_OF[tab]) expect(SECTIONS_OF[tab].map((s) => s.id), to).toContain(show);
    }
  });

  it('is told once, to who was here before, and only what they can open', () => {
    const old = { role: 'user', rights: [], createdAt: Date.UTC(2026, 0, 1) };
    const all = () => true;
    expect(newsFor(old, all, null).every((n) => n.fresh)).toBe(true);
    expect(newsFor(old, all, NEWS[1].id).map((n) => n.fresh)).toEqual(NEWS.map((_, i) => i === 0));
    expect(newsFor(old, all, NEWS[0].id).some((n) => n.fresh)).toBe(false);
    expect(newsFor({ ...old, createdAt: Date.parse(`${NEWS[0].id}T12:00:00Z`) }, all, null).some((n) => n.fresh)).toBe(false); // who has just arrived finds everything new
    const names = (user, may) => newsFor(user, may, null).flatMap((n) => n.items.map((i) => i.to));
    expect(names(old, all)).not.toContain('admin?show=look');
    expect(names({ ...old, role: 'admin' }, all)).toContain('admin?show=look');
    expect(names(old, (tab) => tab !== 'boards')).not.toContain('boards');
  });

  it('is a small sign on the question mark, and a panel', async () => {
    const news = vi.fn();
    const { rerender } = render(<Help news onNews={news} onShortcuts={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Help: there is something new' }));
    fireEvent.click(screen.getByText('What is new'));
    expect(news).toHaveBeenCalledOnce();
    rerender(<Help news={false} onNews={news} onShortcuts={() => {}} />);
    expect(screen.getByRole('button', { name: 'Help' })).toBeTruthy();
    const list = newsFor({ role: 'admin', createdAt: 0 }, () => true, NEWS[1].id);
    const shown = render(<WhatsNew list={list} onClose={() => {}} />);
    expect(screen.getAllByText('New')).toHaveLength(1);
    // Being open is having been told, and what was new stays marked until it is closed.
    shown.rerender(<WhatsNew list={list.map((n) => ({ ...n, fresh: false }))} onClose={() => {}} />);
    expect(screen.getAllByText('New')).toHaveLength(1);
    expect(await axe(screen.getByRole('dialog'), { rules: { 'color-contrast': { enabled: false } } })).toHaveNoViolations();
    act(() => setLocale('it'));
  });
});
