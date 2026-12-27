import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, SENTENCES } from '../src/core/failure.js';

/** A listed sentence as a pattern: what is filled in can be anything. */
const shapes = SENTENCES.map((s) => new RegExp(`^${s.split(/\{\w+\}/).map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\s\\S]*')}$`));
const listed = (text) => shapes.some((re) => re.test(text));

/** One message for each signature the file has, and one that none of them knows. */
const MESSAGES = [
  'aborted', 'the server stopped while this iteration was running', 'server crashed during the run', 'fetch failed', 'timed out', 'model x not found',
  'refactor veto', 'security veto', 'behaviour veto', 'test veto', 'parse veto', 'dead-code veto', 'the app does not boot', 'diff too large', 'route-removed',
  'regression veto', '3 failed', 'SyntaxError', 'cannot find module x', 'score 40 < threshold 70', 'lint failed', 'patch failed', 'no changes produced',
  'ENOSPC', 'index.lock', 'EACCES', 'docker', 'something {phase} nobody has seen\nbefore',
];

test('every sentence a failure can carry is in the list the dashboard translates', () => {
  const codes = new Set();
  for (const message of MESSAGES) for (const filesChanged of [0, 3]) for (const phase of [null, 'test']) for (const aborted of [false, true]) {
    const f = classify(message, { phase, filesChanged, aborted });
    codes.add(f.code);
    for (const part of ['title', 'explanation', 'remedy']) assert.ok(listed(f[part]), `${message} → ${part}: ${f[part]}`);
  }
  assert.ok(codes.size >= 19, [...codes].join(', '));
});

test('what is filled in is really filled in', () => {
  const unknown = classify('the {phase} is a moon', { phase: 'test' });
  assert.match(unknown.explanation, /during the test phase .* "the \{phase\} is a moon"\. Treated/);
  assert.match(classify('aborted', { phase: 'review', filesChanged: 2 }).remedy, /from the "review" phase\.$/);
});

test('no title falls back to a bare code', () => {
  for (const m of MESSAGES) assert.doesNotMatch(classify(m).title, /— [a-z]+(?:-[a-z]+)*$/, m);
});
