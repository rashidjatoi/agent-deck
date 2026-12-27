'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const window = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'renderer', 'voice.js'), 'utf8'), { window });

test('replies are cleaned up for reading aloud', () => {
  const said = window.speakable('## Done ✅\n\nI fixed **the cart** in `cart.js`:\n\n```js\nlet x = 1;\n```\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n- See [the guide](https://example.com/x)\n- Or https://example.com/y');
  assert.equal(said, 'Done. I fixed the cart in cart.js: There is some code on the screen. There is a table on the screen. See the guide. Or a link');
  const long = window.speakable('This is a sentence. '.repeat(200));
  assert.ok(long.length < 1450 && long.endsWith('The rest is on the screen.'));
});

test('hands-free sends once, only after speech and then silence', () => {
  const run = (levels) => { const d = new window.SilenceDetector(); const hits = []; levels.forEach((l, i) => { if (d.feed(l, 1000 + i * 100)) hits.push(i); }); return hits; };
  const rep = (l, n) => Array(n).fill(l);
  assert.deepEqual(run(rep(0.003, 200)), [], 'silence alone never sends');
  assert.deepEqual(run([...rep(0.003, 10), 0.2, ...rep(0.003, 60)]), [], 'a single click or cough does not send');
  assert.deepEqual(run([...rep(0.003, 10), ...rep(0.1, 10), ...rep(0.003, 12), ...rep(0.1, 10)]), [], 'a short pause does not send');
  assert.equal(run([...rep(0.003, 10), ...rep(0.1, 10), ...rep(0.003, 60)]).length, 1);
});
