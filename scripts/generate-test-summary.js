#!/usr/bin/env node
/**
 * Builds test-reports/SUMMARY.md from the machine-readable results in test-reports/:
 *   results/backend-unit.json      (jest --json)
 *   results/frontend.json          (vitest json reporter)
 *   results/live-api.json          (jest --json against the running stack)
 *   results/playwright.json        (playwright json reporter)
 *   coverage/*-coverage-summary.json
 *   screenshots/<project>/*.png
 *
 * Usage: node scripts/generate-test-summary.js [--commit <hash>]
 */
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const reports = path.join(root, 'test-reports');
const readJson = (rel) => {
  const file = path.join(reports, rel);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
};

// Suites run in parallel, so wall-clock time is first start -> last end (not the sum per suite).
function wallClockSec(json) {
  const ends = json.testResults.map((r) => r.endTime).filter(Number.isFinite);
  const starts = [json.startTime, ...json.testResults.map((r) => r.startTime)].filter(Number.isFinite);
  if (!ends.length || !starts.length) return 0;
  return (Math.max(...ends) - Math.min(...starts)) / 1000;
}

function jestStats(json) {
  if (!json) return null;
  return {
    suites: json.numTotalTestSuites,
    suitesFailed: json.numFailedTestSuites,
    total: json.numTotalTests,
    passed: json.numPassedTests,
    failed: json.numFailedTests,
    skipped: json.numPendingTests + (json.numTodoTests || 0),
    durationSec: wallClockSec(json),
  };
}

function vitestStats(json) {
  if (!json) return null;
  return {
    suites: json.testResults.length,
    suitesFailed: json.numFailedTestSuites ?? 0,
    total: json.numTotalTests,
    passed: json.numPassedTests,
    failed: json.numFailedTests,
    skipped: (json.numPendingTests || 0) + (json.numTodoTests || 0),
    durationSec: wallClockSec(json),
  };
}

function playwrightStats(json) {
  if (!json) return null;
  const s = json.stats;
  const byProject = {};
  const walk = (suite) => {
    for (const spec of suite.specs || []) {
      for (const t of spec.tests) {
        const p = (byProject[t.projectName] ||= { passed: 0, failed: 0, skipped: 0, flaky: 0 });
        if (t.status === 'expected') p.passed += 1;
        else if (t.status === 'skipped') p.skipped += 1;
        else if (t.status === 'flaky') p.flaky += 1;
        else p.failed += 1;
      }
    }
    (suite.suites || []).forEach(walk);
  };
  (json.suites || []).forEach(walk);
  return {
    total: s.expected + s.unexpected + s.flaky + s.skipped,
    passed: s.expected,
    failed: s.unexpected,
    flaky: s.flaky,
    skipped: s.skipped,
    durationSec: s.duration / 1000,
    byProject,
  };
}

const pct = (n) => (typeof n === 'number' ? `${n.toFixed(2)}%` : 'n/a');
function coverageRow(name, summary) {
  if (!summary) return `| ${name} | n/a | n/a | n/a | n/a |`;
  const t = summary.total;
  return `| ${name} | ${pct(t.statements.pct)} | ${pct(t.branches.pct)} | ${pct(t.functions.pct)} | ${pct(t.lines.pct)} |`;
}

const suites = [
  { name: 'Backend unit (Jest)', stats: jestStats(readJson('results/backend-unit.json')) },
  { name: 'Frontend (Vitest)', stats: vitestStats(readJson('results/frontend.json')) },
  { name: 'Live API (Jest vs running stack)', stats: jestStats(readJson('results/live-api.json')) },
  { name: 'Playwright E2E (UI)', stats: playwrightStats(readJson('results/playwright.json')) },
];

const fmtDur = (s) => `${s.toFixed(1)}s`;
const lines = [];
const args = process.argv.slice(2);
const commitIdx = args.indexOf('--commit');
lines.push('# Test report summary', '', `Generated: ${new Date().toISOString()}`);
if (commitIdx >= 0) lines.push(`Commit: ${args[commitIdx + 1]}`);
lines.push('');

let allGreen = true;
lines.push('## Results', '', '| Suite | Total | Passed | Failed | Skipped | Duration |', '|---|---:|---:|---:|---:|---:|');
for (const { name, stats: s } of suites) {
  if (!s) {
    allGreen = false;
    lines.push(`| ${name} | n/a | n/a | n/a | n/a | n/a |`);
    continue;
  }
  if (s.failed > 0 || s.skipped > 0 || (s.flaky || 0) > 0) allGreen = false;
  lines.push(`| ${name} | ${s.total} | ${s.passed} | ${s.failed} | ${s.skipped} | ${fmtDur(s.durationSec)} |`);
}
lines.push('', allGreen ? '**Overall: all suites passed.**' : '**Overall: FAILURES or missing results - see logs.**', '');

const pw = suites[3].stats;
if (pw) {
  lines.push('### Playwright by viewport project', '', '| Project | Passed | Failed | Skipped | Flaky |', '|---|---:|---:|---:|---:|');
  for (const [project, p] of Object.entries(pw.byProject)) {
    lines.push(`| ${project} | ${p.passed} | ${p.failed} | ${p.skipped} | ${p.flaky} |`);
  }
  lines.push('');
}

lines.push(
  '## Code coverage',
  '',
  '| Package | Statements | Branches | Functions | Lines |',
  '|---|---:|---:|---:|---:|',
  coverageRow('Backend (Jest, src/)', readJson('coverage/backend-coverage-summary.json')),
  coverageRow('Frontend (Vitest/v8, src/)', readJson('coverage/frontend-coverage-summary.json')),
  '',
  'Full HTML coverage reports are generated locally (and git-ignored, as before) at `backend/coverage/index.html` and `frontend/coverage/index.html`; the numeric summaries are in `test-reports/coverage/`.',
  '',
  '## UX/UI screenshots',
  ''
);
const shotRoot = path.join(reports, 'screenshots');
if (fs.existsSync(shotRoot)) {
  for (const project of fs.readdirSync(shotRoot).sort()) {
    const dir = path.join(shotRoot, project);
    if (!fs.statSync(dir).isDirectory()) continue;
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.png')).sort();
    lines.push(`### ${project} (${files.length} screenshots)`, '');
    for (const f of files) lines.push(`- [${f.replace(/\.png$/, '')}](screenshots/${project}/${f})`);
    lines.push('');
  }
}

lines.push(
  '## Where things are',
  '',
  '- `test-reports/results/` - raw results: Jest/Vitest JSON, Vitest + Playwright JUnit XML, Playwright JSON, and the console logs of every suite.',
  '- `test-reports/playwright-report/index.html` - Playwright HTML report (open in a browser).',
  '- `test-reports/screenshots/` - desktop and mobile screenshots of every key page (from `e2e/screenshots.spec.ts`).',
  '- `test-reports/coverage/` - coverage summaries (JSON + text).',
  '',
  'Regenerate with the stack up (`docker compose -f docker-compose.yml -f docker-compose.test.yml up -d --build`):',
  '',
  '```',
  'cd backend  && npx jest --coverage --json --outputFile=../test-reports/results/backend-unit.json',
  'cd frontend && npx vitest run --coverage --reporter=default --reporter=junit --reporter=json --outputFile.junit=../test-reports/results/frontend-junit.xml --outputFile.json=../test-reports/results/frontend.json',
  'cd tests/e2e && BACKEND_URL=http://localhost:2047 npx jest api.test full-feature admin-api --json --outputFile=../../test-reports/results/live-api.json',
  'npx playwright test',
  'node scripts/generate-test-summary.js',
  '```',
  ''
);

fs.writeFileSync(path.join(reports, 'SUMMARY.md'), lines.join('\n'));
console.log(lines.slice(0, 22).join('\n'));
process.exitCode = allGreen ? 0 : 1;
