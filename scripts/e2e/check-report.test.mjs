// Run with `node --test scripts/e2e/check-report.test.mjs`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EXPECTED, findProblems } from './check-report.mjs';

const passed = () => ({ status: 'passed', retry: 0 });
const registration = (results = [passed()]) => ({
  expectedStatus: 'passed',
  status: 'expected',
  results,
});
const spec = (title) => ({ title, ok: true, tests: [registration()] });

/**
 * A valid report, changed by `edit`. The totals stay those of a clean run, so that each rejection
 * below comes from the tests themselves.
 */
function check(edit = () => {}) {
  const specs = EXPECTED.map(spec);
  const report = {
    errors: [],
    suites: [{ title: 'all.spec.ts', specs }],
    stats: { expected: EXPECTED.length, skipped: 0, unexpected: 0, flaky: 0 },
  };
  edit(specs, report);
  return findProblems(report).join('\n');
}

test('1. accepts 14 specs that each passed once', () => {
  assert.equal(EXPECTED.length, 14);
  assert.equal(check(), '');
});

test('2. rejects a skipped test', () => {
  const problems = check(([first]) => {
    first.tests = [{ ...registration([{ status: 'skipped', retry: 0 }]), status: 'skipped' }];
  });
  assert.match(problems, /skipped at retry 0/);
});

test('3. rejects a missing test', () => {
  assert.match(
    check((specs) => specs.pop()),
    /set of tests differs/,
  );
});

test('4. rejects a duplicate spec', () => {
  assert.match(
    check((specs) => specs.push(spec(EXPECTED[0]))),
    /set of tests differs/,
  );
});

test('5. rejects a failed attempt followed by a pass', () => {
  const problems = check(([first]) => {
    const results = [
      { status: 'failed', retry: 0 },
      { status: 'passed', retry: 1 },
    ];
    first.tests = [{ ...registration(results), status: 'flaky' }];
  });
  assert.match(problems, /2 attempts/);
  assert.match(problems, /failed at retry 0/);
});

test('6. rejects a single pass that is marked as a retry', () => {
  const problems = check(([first]) => {
    first.tests = [registration([{ status: 'passed', retry: 1 }])];
  });
  assert.match(problems, /passed at retry 1/);
});

test('7. rejects a second registration that has no results', () => {
  const problems = check(([first]) => first.tests.push(registration([])));
  assert.match(problems, /registered 2 times/);
  assert.match(problems, /0 attempts/);
});

test('rejects status fields, totals and run errors that contradict a pass', () => {
  assert.match(
    check(([first]) => (first.tests[0].status = 'unexpected')),
    /unexpected, expected to be passed/,
  );
  assert.match(
    check(([first]) => (first.tests[0].results[0].status = 'interrupted')),
    /interrupted at retry 0/,
  );
  assert.match(
    check(([first]) => (first.ok = false)),
    /not reported as ok/,
  );
  assert.match(
    check((_, report) => (report.stats.flaky = 1)),
    /totals of the report/,
  );
  assert.match(
    check((_, report) => report.errors.push({ message: 'worker crashed' })),
    /worker crashed/,
  );
  assert.deepEqual(findProblems({}), ['This is not a complete Playwright report']);
});
