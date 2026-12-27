'use strict';
// Runs the window tests in separate apps, a few at the same time. Each has its own data and settings.
// npm run smoke            all parts
// npm run smoke -- memory  only the parts named
const { spawn } = require('child_process');
const path = require('path');
const electron = require('electron');

const parts = process.argv.length > 2 ? process.argv.slice(2) : ['terminal', 'editor', 'windows', 'memory', 'views'];
const failed = [], waiting = [...parts];
const run = (name) => new Promise((resolve) => {
  const p = spawn(electron, [path.join(__dirname, '..'), '--smoke'], { env: { ...process.env, DECK_SMOKE_PART: name } });
  let passed = false;
  for (const s of [p.stdout, p.stderr]) {
    let rest = '';
    s.on('data', (d) => {
      const lines = (rest + d).split('\n'); rest = lines.pop();
      for (const l of lines) { if (/^\d+\/\d+ passed/.test(l)) passed = true; if (l.trim()) console.log(`[${name}] ${l.trimEnd()}`); }
    });
  }
  // A terminal's helper can hold the output open, so wait for the app itself to end.
  p.on('exit', (code) => setTimeout(() => { if (code !== 0 || !passed) failed.push(name); resolve(); }, 300));
});
const worker = async () => { while (waiting.length) await run(waiting.shift()); };
Promise.all([worker(), worker(), worker()]).then(() => { console.log(failed.length ? `Failed: ${failed.join(', ')}` : 'All parts passed'); process.exit(failed.length ? 1 : 0); });
