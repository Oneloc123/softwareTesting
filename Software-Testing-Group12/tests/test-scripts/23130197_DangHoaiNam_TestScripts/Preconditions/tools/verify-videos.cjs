const fs = require('node:fs');
const path = require('node:path');
const { latestRun, projectRoot: root } = require('../config/project-paths.cjs');
const { execFileSync } = require('node:child_process');
const latest = JSON.parse(fs.readFileSync(path.join(root,latestRun),'utf8'));
const summary = JSON.parse(fs.readFileSync(path.resolve(root, latest.summary),'utf8'));
let executed=0, videos=0; const issues=[];
for (const item of summary.cases) {
  for (const attempt of item.attempts || []) {
    if (attempt.playwrightStatus === 'skipped') continue;
    executed++;
    if (!attempt.videos?.length) { issues.push(`${item.id}: missing recording`); continue; }
    for (const file of attempt.videos) {
      const full = path.resolve(root,file);
      const bytes = fs.readFileSync(full);
      if (bytes.length < 1000 || bytes.subarray(0,4).toString('hex') !== '1a45dfa3') issues.push(`${item.id}: invalid WebM`);
      else videos++;
      if (process.argv.includes('--ffprobe')) {
        const metadata = JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','format=duration:stream=codec_name,width,height','-of','json',full],{encoding:'utf8'}));
        if (!(Number(metadata.format.duration)>0)) issues.push(`${item.id}: invalid duration`);
      }
    }
  }
}
console.log(JSON.stringify({runId:summary.runId, executedAttempts:executed, videos, issues},null,2));
if (issues.length || videos < executed) process.exitCode=1;
