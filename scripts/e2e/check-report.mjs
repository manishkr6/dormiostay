#!/usr/bin/env node
// Fails unless the Playwright report shows exactly the expected tests, each registered once and
// passed at its first and only attempt. A skipped, renamed, missing or duplicated test therefore
// cannot turn the CI job green.
import { readFileSync } from 'node:fs';
import path from 'node:path';

const VIEWPORTS = ['on a 320 px phone', 'on a desktop'];
export const EXPECTED = [
  'W1 a student signs up, finds a stay, saves it and asks for a visit in private',
  'W2 an owner is approved, publishes a listing and answers a visit request',
  'W3 a new administrator must enrol an authenticator, and a used code is refused',
  'W3 an administrator approves, handles a report and loses access when the session ends',
  'W4 the pages carry exactly the six headers of render.yaml',
  'W4 deliberate violations are caught, so a silent run means a clean page',
  'W4 the public map, fonts and photos stay within the policy',
  'W4 private document and listing photo uploads stay within the policy',
  ...VIEWPORTS.flatMap((viewport) => [
    `${viewport} W5 the session cookie is protected and routes are guarded`,
    `${viewport} W5 a visitor signs in and opens a visit request with the keyboard only`,
    `${viewport} W5 the main pages fit the screen without sideways scrolling`,
  ]),
].sort();

function* specs(suite, prefix = []) {
  // The outermost suite is the file; only describe blocks belong to the title.
  for (const spec of suite.specs ?? []) yield { title: [...prefix, spec.title].join(' '), spec };
  for (const inner of suite.suites ?? []) yield* specs(inner, [...prefix, inner.title]);
}

/** Returns every reason to reject the report; an empty list means it is accepted. */
export function findProblems(report) {
  if (!Array.isArray(report?.suites) || !Array.isArray(report.errors))
    return ['This is not a complete Playwright report'];
  const problems = report.errors.map((error) => error.message ?? 'Run error');
  const found = report.suites.flatMap((suite) => [...specs(suite)]);

  for (const { title, spec } of found) {
    // Each level is checked on its own: joining the results of all registrations would hide one
    // that never ran.
    const tests = spec.tests ?? [];
    if (tests.length !== 1) problems.push(`${title}: registered ${tests.length} times`);
    if (spec.ok !== true) problems.push(`${title}: not reported as ok`);
    for (const test of tests) {
      const results = test.results ?? [];
      if (test.expectedStatus !== 'passed' || test.status !== 'expected')
        problems.push(`${title}: ${test.status}, expected to be ${test.expectedStatus}`);
      if (results.length !== 1) problems.push(`${title}: ${results.length} attempts`);
      for (const { status, retry } of results)
        if (status !== 'passed' || retry !== 0)
          problems.push(`${title}: ${status} at retry ${retry}`);
    }
  }

  const { expected, skipped, unexpected, flaky } = report.stats ?? {};
  if (expected !== EXPECTED.length || skipped !== 0 || unexpected !== 0 || flaky !== 0)
    problems.push('The totals of the report do not show only expected passes');
  if (JSON.stringify(found.map(({ title }) => title).sort()) !== JSON.stringify(EXPECTED))
    problems.push(
      'The set of tests differs from the expected list in scripts/e2e/check-report.mjs',
    );
  return problems;
}

if (import.meta.main) {
  const file = path.resolve(import.meta.dirname, '../../apps/web/test-results/results.json');
  const problems = findProblems(JSON.parse(readFileSync(file, 'utf8')));
  if (problems.length > 0) {
    console.error(`Browser tests: NOT ACCEPTED\n${problems.join('\n')}`);
    process.exit(1);
  }
  console.log(
    `Browser tests: ${EXPECTED.length} of ${EXPECTED.length} passed, none skipped or retried.`,
  );
}
