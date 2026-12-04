// Run with Playwright + Chromium: node tests/browser-test-suite.js
// Each suite launches its own disposable browser context; no real user profile is opened.
const { spawnSync } = require('child_process');
const path = require('path');

const root = path.resolve(__dirname, '..');
const suites = [
  'browser-test.js',
  'browser-test-elements.js',
  'browser-test-qol.js',
  'browser-test-print-layout.js',
  'browser-test-stage07a.js',
  'browser-test-stage07b.js',
  'browser-test-stage08.js',
  'browser-test-stage09.js',
  'browser-test-stage10.js',
  'browser-test-stage11.js',
  'browser-test-stage12.js',
  'browser-test-stage13.js',
  'browser-test-stage17.js'
];
let failures = 0;

for (const suite of suites) {
  console.log('\n=== ' + suite + ' ===');
  const result = spawnSync(process.execPath, [path.join(__dirname, suite)], {
    cwd: root,
    env: process.env,
    stdio: 'inherit'
  });
  if (result.error) {
    console.error('FAIL', suite, result.error.message);
    failures++;
  } else if (result.status !== 0) {
    console.error('FAIL', suite, 'exit code ' + result.status);
    failures++;
  } else {
    console.log('PASS', suite);
  }
}

console.log('\nBrowser QA suites: ' + (suites.length - failures) + '/' + suites.length + ' passed' + (failures ? '; ' + failures + ' failed' : ''));
process.exitCode = failures ? 1 : 0;
