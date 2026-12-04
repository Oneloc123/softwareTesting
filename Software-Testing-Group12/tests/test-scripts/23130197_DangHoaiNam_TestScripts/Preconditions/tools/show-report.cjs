const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { latestRun, projectRoot: root } = require('../config/project-paths.cjs');
const latest = JSON.parse(fs.readFileSync(path.join(root,latestRun),'utf8'));
const cli = require.resolve('@playwright/test/cli');
const result = spawnSync(process.execPath,[cli,'show-report',path.resolve(root,latest.htmlReport)],{stdio:'inherit'});
process.exitCode = result.status || 0;
