import { isCodeLanguage, languageOf } from '../languages.js';

/**
 * WHICH TESTS FAILED, read from what the runner printed.
 *
 * A suite says one thing, pass or fail; an unstable test is one of its names. Every runner writes the name
 * its own way, and prints how many failed somewhere else: the two are compared, because a list that is
 * missing one name must never be taken for the whole story.
 */

/* eslint-disable no-control-regex */
const plain = (s) => String(s || '').replace(/\u001b\[[0-9;]*[A-Za-z]/g, '').replace(/\r/g, '');
const tidy = (s) => String(s).replace(/\s*[([]\d+(?:[.,]\d+)?\s*(?:ms|s|m|sec)[)\]]\s*$/i, '').replace(/\s+\d+(?:\.\d+)?\s*m?s$/i, '').trim().slice(0, 300);

/** Per runner: how a failed test is written, how many it says failed, and what means "something else broke too". */
const RUNNERS = {
  vitest: { names: [/^\s*FAIL\s+(\S.*? > .+)$/gm], total: [/^\s*Tests\s+(?:.*?\b)?(\d+) failed/m], other: /Unhandled (?:Errors?|Rejections?)|Failed Suites\s+\d|does not meet (?:global )?threshold/i },
  jest: { names: [/^\s*●\s+(?!Console)(.+ › .+|\S.+)$/gm], total: [/^\s*Tests:\s+(?:.*?\b)?(\d+) failed/m], other: /Test suite failed to run|threshold for .* not met/i },
  mocha: { names: [/^\s*\d+\)\s+(.+(?:\n\s{6,}\S.*)*?):$/gm], total: [/^\s*(\d+) failing\b/m], other: /"(?:before|after)(?: all| each)?" hook/i },
  'node-test': { names: [/^\s*✖\s+(?!failing tests)(.+)$/gm, /^\s*not ok \d+ - (.+)$/gm], total: [/^\s*(?:ℹ|#) fail (\d+)/m], other: /^\s*(?:ℹ|#) cancelled [1-9]/m },
  pytest: { names: [/^(?:FAILED|ERROR)\s+(\S+?::.+?)(?: - .*)?$/gm], total: [/\b(\d+) failed\b/, /\b(\d+) errors?\b/], other: /INTERNALERROR|Interrupted:|error(?:s)? during collection|Required test coverage/i },
  go: { names: [/^\s*--- FAIL: (\S+)/gm], other: /\[(?:build|setup) failed\]|^panic:|test timed out/m },
  cargo: { names: [/^test (\S+) \.\.\. FAILED/gm, /^---- (\S+) stdout ----/gm], total: [/test result: FAILED\..*?(\d+) failed/], other: /could not compile|error: test failed.*doc/i },
  rspec: { names: [/^rspec\s+(\S+(?:\s+#\s.*)?)$/gm], total: [/\b(\d+) failures?\b/], other: /errors? occurred outside of examples/i },
  maven: { names: [/^\[ERROR\]\s{2,}(\w[\w.$]*\.\w+)(?::\d+)?/gm], total: [/Tests run:.*?Failures: (\d+)/, /Tests run:.*?Errors: (\d+)/], other: /COMPILATION ERROR/ },
  gradle: { names: [/^(\S+ > .+) FAILED$/gm], total: [/\b(\d+) failed\b/], other: /Compilation failed/i },
  dotnet: { names: [/^\s*Failed\s+(\w[\w.+]*(?:\(.*?\))?)/gm], total: [/\bFailed:\s+(\d+)/], other: /error (?:CS|MSB)\d+/ },
  phpunit: { names: [/^\d+\)\s+(\S+::.+)$/gm], total: [/\bFailures: (\d+)/, /\bErrors: (\d+)/], other: /PHP Fatal error/ },
  mix: { names: [/^\s*\d+\)\s+(?:test|property|doctest) (.+)$/gm], total: [/\b(\d+) failures?\b/], other: /CompileError/ },
  flutter: { names: [/^[\d:]+ \+\d+(?: ~\d+)? -\d+: (.+?) \[E\]$/gm], other: /Failed to load/ },
  swift: { names: [/^Test Case '-?\[?(.+?)\]?' failed/gm], total: [/with (\d+) failures?/], other: /error: .*\.swift/ },
};
RUNNERS.dart = RUNNERS.flutter;

/**
 * @returns {{names:string[], complete:boolean}}  `complete`: these are all the failures there were, and the
 *   suite failed for nothing else. Only then may somebody decide by looking at the names.
 */
export function failingTests(runner, output) {
  const r = RUNNERS[runner];
  const text = plain(output);
  if (!r) return { names: [], complete: false };
  const names = [...new Set(r.names.flatMap((re) => [...text.matchAll(re)].map((m) => tidy(m[1].replace(/\s*\n\s*/g, ' > ')))))].filter(Boolean);
  const told = (r.total || []).map((re) => Number(re.exec(text)?.[1])).filter(Number.isFinite);
  const enough = r.total ? told.length > 0 && names.length >= told.reduce((a, b) => a + b, 0) : names.length > 0;
  return { names, complete: names.length > 0 && enough && !r.other?.test(text) };
}

/** Runners whose tests begin with a class or with a sentence: `com.shop.DeskTest.go` is not a file written in Go. */
const NO_PATHS = new Set(['maven', 'gradle', 'dotnet', 'swift', 'go', 'cargo', 'mix', 'phpunit']);

/** The file a test name begins with, when this runner writes it. */
export function fileOfTest(name, runner) {
  if (NO_PATHS.has(runner)) return null;
  const file = /^([\w@.\-/\\]+\.\w+)(?=(?:::|:\d|\s>|\s|$))/.exec(String(name))?.[1].replace(/\\/g, '/').replace(/^\.\//, '');
  return file && isCodeLanguage(languageOf(file)) ? file : null;
}
