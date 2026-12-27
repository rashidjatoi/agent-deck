'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseLimits, TokenHistory } = require('../src/claude-usage');

test('plan limits are read from the text Claude prints', () => {
  const t = 'Hello\n\nCurrent session: 11% used · 3h of 5h · resets Dec 25, 9:40pm (Europe/Berlin)\nCurrent week (all models): 59% used · resets Dec 26, 8am\n  54%  Start fresh';
  assert.deepEqual(parseLimits(t), [{ name: 'Current session', percent: 11, resets: 'Dec 25, 9:40pm (Europe/Berlin)' }, { name: 'Current week (all models)', percent: 59, resets: 'Dec 26, 8am' }]);
});

test('each reply counts once, even if repeated or added later', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-use-')); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const now = Date.now(), old = now - 30 * 86400000;
  const line = (id, out, ts = now) => JSON.stringify({ type: 'assistant', timestamp: new Date(ts).toISOString(), message: { id, model: 'claude-x', usage: { input_tokens: 1, output_tokens: out, cache_read_input_tokens: 5 } } }) + '\n';
  fs.mkdirSync(path.join(root, 'p', 's', 'subagents'), { recursive: true });
  const f = path.join(root, 'p', 's.jsonl');
  fs.writeFileSync(f, line('a', 3) + line('a', 10) + line('old', 99, old));
  fs.writeFileSync(path.join(root, 'p', 's', 'subagents', 'agent-1.jsonl'), line('b', 7));
  fs.writeFileSync(path.join(root, 'p', 'copy.jsonl'), line('a', 10));
  const h = new TokenHistory(root);
  const today = async () => (await h.read(7, now)).days[6];
  assert.deepEqual([(await today()).out, (await today()).replies], [17, 2]);
  const next = line('c', 5); fs.appendFileSync(f, next.slice(0, 20)); assert.equal((await today()).out, 17);
  fs.appendFileSync(f, next.slice(20)); assert.equal((await today()).out, 22);
});
