import { describe, expect, it, vi } from 'vitest';

vi.mock('../../api.js', () => ({ api: {}, chatStream: vi.fn() }));

import * as words from './words.js';
import italian from '../../i18n.it.js';
import { EXPORTS, SUGGESTIONS } from '../Chat.jsx';
import { TABS } from '../../views/Admin.jsx';

/*
 * `untranslated.test.js` reads sentences where they are shown. These sit in tables and are translated later,
 * through a variable, so a missing one would go unnoticed.
 */
const TABLES = Object.entries(words).filter(([, table]) => typeof table === 'object');

describe('words kept in tables', () => {
  for (const [name, table] of TABLES) {
    it(`${name} has its Italian`, () => {
      const missing = Object.values(table).map((w) => (typeof w === 'string' ? w : w.label)).filter((w) => !italian[w]);
      expect(missing).toEqual([]);
    });
  }

  it('the chat and the administration have theirs', () => {
    expect([...SUGGESTIONS, ...EXPORTS.map(([label]) => label), ...TABS.map(([, label]) => label)].filter((w) => !italian[w])).toEqual([]);
  });

  it('shows a code it does not know instead of nothing', () => {
    expect(words.word(words.SEVERITY, 'apocalyptic')).toBe('apocalyptic');
    expect(words.word(words.SEVERITY, null)).toBe('');
  });
});
