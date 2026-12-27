'use strict';
// Stands in for Claude's voice mode in tests, so no microphone is used.
let on = false, rec = false, typed = '';
const show = (s) => process.stdout.write(`\x1b[2J\x1b[H${s}\r\n`);
process.stdin.setRawMode(true);
show('FAKE READY');
process.stdin.on('data', (d) => {
  for (const c of d.toString()) {
    if (c === '\r') { if (typed === '/voice tap') { on = true; show('Turned on voice mode (tap)'); } typed = ''; }
    else if (c === ' ' && on && !typed) { rec = !rec; show(rec ? '● REC · tap to send' : 'SENT your words'); }
    else if (c === '\x03') process.exit();
    else typed += c;
  }
});
