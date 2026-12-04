const path = require('node:path');

const results = 'reports/test-results';
const evidence = 'reports/evidence';

module.exports = {
  projectRoot: path.resolve(__dirname, '../../../../..'),
  results,
  html: 'reports/playwright-report',
  evidence,
  summary: `${evidence}/final`,
  latestRun: `${results}/latest-run.json`,
  screenshots: 'screenshots',
  defects: 'reports/assignment9-evidence',
};
