import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STANDING_RULES, rulesFor } from '../src/memory/standingRules.js';
import { DEFAULT_PROJECT } from '../src/config.js';

/**
 * These rules exist because ISL broke running software with every check green. The tests hold the
 * properties that, if lost, make the rules useless without anything failing: that they name no project,
 * that they are written in the language of the prompts, and that none is repeated in one prompt.
 */

test('no rule names the project it was learned on', () => {
  // The name of the product is read from the configuration: written here, the guard would hold for one only.
  const blob = JSON.stringify(STANDING_RULES);
  const specific = [/SearchBar/, /BecomeLister/, /\.jsx\b/, /prisma/i];
  const name = String(DEFAULT_PROJECT?.name || '').trim();
  // Under three characters a name matches common words.
  if (name.length >= 3) specific.push(new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
  for (const leak of specific) assert.equal(leak.test(blob), false, `a rule names something specific: ${leak}`);
});

test('every rule says what to do, and why', () => {
  for (const r of STANDING_RULES) {
    assert.ok(r.rule.length > 200, `${r.id}: too short to hold an instruction`);
    assert.ok(r.audience.length, `${r.id}: no audience, it will never be in a prompt`);
    // The reason is what tells a rule from a prohibition: without it, a model works around it.
    assert.match(r.rule, /because|it\s+has\s+happened|otherwise|gives/i, `${r.id}: the reason is missing`);
  }
});

test('the rules are in English, like the prompts they go into', () => {
  assert.doesNotMatch(rulesFor(['planner', 'implementer', 'security', 'frontend', 'ux']), /[àèéìòù’]|\b(che|della|sono|non)\b/i);
});

test('several audiences do not repeat the same rule', () => {
  const out = rulesFor(['implementer', 'frontend']);
  assert.equal((out.match(/NO TEXT A PERSON READS/g) || []).length, 1, 'a rule is twice in one prompt');
});

test('an audience really filters: security does not get the translation rule', () => {
  const sec = rulesFor('security');
  assert.match(sec, /FAIL CLOSED/);
  assert.doesNotMatch(sec, /NO TEXT A PERSON READS/);
});

test('an unknown audience gets nothing, not an empty block with a heading', () => {
  assert.equal(rulesFor('infra'), '');
});

test('the planner gets the rule on scope', () => {
  // The one that got past a review with 95 out of 100.
  assert.match(rulesFor('planner'), /MUST BE BOUND IN THE/);
});
