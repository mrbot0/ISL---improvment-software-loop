import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { hasRight } from './rights.js';
import { SECTIONS_OF, SETTINGS_PARTS } from './sections.js';
import { SETTINGS, panelOf, settingsFor } from './settingsIndex.js';

/** The files where something is set. A new one goes here, or in the search nobody finds what is in it. */
const DRAW = [
  'views/Settings.jsx', 'components/metrics/ScoreForm.jsx', 'components/metrics/WritingLanguage.jsx', 'components/CostBudget.jsx',
  'components/LanguageChoice.jsx', 'components/ZoneChoice.jsx', 'components/ScheduleGrid.jsx', 'components/ModelsPanel.jsx',
  ...['rules', 'ship'].flatMap((d) => fs.readdirSync(path.join(__dirname, 'components', d)).filter((f) => f.endsWith('.jsx') && !f.includes('.test.') && f !== 'Person.jsx' /* what is known of one person, after choosing them */).map((f) => `components/${d}/${f}`)),
];
const known = new Set([...SETTINGS.flatMap((s) => [s.panel, ...s.words]), ...Object.values(SECTIONS_OF).flat().map((p) => p.label)]);

describe('what can be found with the search', () => {
  it('has every panel of the pages where something is set', () => {
    const lost = DRAW.flatMap((f) => [...fs.readFileSync(path.join(__dirname, f), 'utf8').matchAll(/<Panel\b[^>]*?\btitle=\{tr\('((?:[^'\\]|\\.)+)'\)\}/g)].map((m) => `${path.basename(f)}: ${m[1]}`)).filter((x) => !known.has(x.split(': ').slice(1).join(': ')));
    expect(lost).toEqual([]);
  });

  it('leads only to words that are really on a page, or arriving there would find nothing', () => {
    const code = DRAW.map((f) => fs.readFileSync(path.join(__dirname, f), 'utf8')).join('\n') + JSON.stringify(SETTINGS_PARTS).replaceAll('"', "'");
    const gone = SETTINGS.flatMap((s) => [s.panel, ...s.words]).filter((w) => !code.includes(`'${w}'`));
    expect(gone).toEqual([]);
  });

  it('shows to each person only what they can open', () => {
    const all = settingsFor({ user: { role: 'admin' }, can: () => true, hasRight });
    expect(all.find((s) => s.words === 'Minimum score')).toEqual({ words: 'Minimum score', where: ['Policy', 'Checks', 'Quality bar'], to: 'governance?show=checks&at=Minimum+score' });
    expect(all.some((s) => s.words === 'Backups' && s.to === 'admin?show=backups')).toBe(true);
    expect(all.filter((s) => s.words === 'Backups')).toHaveLength(1);
    const some = settingsFor({ user: { role: 'user', rights: [] }, can: (c) => c !== 'evidence.read', hasRight });
    expect(some.filter((s) => s.to.startsWith('admin'))).toEqual([]);
    expect(some.some((s) => s.to.includes('show=controls'))).toBe(false);
    expect(some.some((s) => s.words === 'Theme')).toBe(true);
  });

  it('knows the panel of a field, for when the panel is switched off and the field is not there', () => {
    expect(panelOf('Mail server', 'governance?show=webhooks')).toBe('Notify other tools');
    expect(panelOf('Costs', 'governance?show=cost')).toBe('Costs');
  });
});
