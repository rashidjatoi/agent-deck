'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { MemoryStore } = require('../src/memory');

const T0 = Date.parse('2026-01-01T00:00:00Z');
const at = (s) => new Date(T0 + s * 1000).toISOString();
const line = (o) => JSON.stringify(o) + '\n';
const asks = (s, content, more = {}) => line({ type: 'user', timestamp: at(s), message: { content }, ...more });
const says = (s, text, more = {}) => line({ type: 'assistant', timestamp: at(s), message: { id: `m${s}`, stop_reason: 'end_turn', content: [{ type: 'text', text }] }, ...more });
const edits = (s, id, file, err) => line({ type: 'assistant', timestamp: at(s), message: { id: `m${s}`, stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name: 'Edit', input: { file_path: file } }] } })
  + line({ type: 'user', timestamp: at(s + 1), message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'x', is_error: err }] } });

function setup(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "deck-mem'ory-")), logs = path.join(base, 'logs'), root = path.join(base, 'memory'), shop = path.join(base, 'shop');
  for (const d of ['p-shop', 'p-blog']) fs.mkdirSync(path.join(logs, d), { recursive: true });
  fs.mkdirSync(shop);
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const log = (p, id) => path.join(logs, p, `${id}.jsonl`);
  fs.writeFileSync(log('p-shop', 's1'), asks(0, 'Fix the cart <system-reminder>hidden</system-reminder>', { cwd: shop, gitBranch: 'main' }) + line({ type: 'ai-title', aiTitle: 'Fix cart' })
    + edits(5, 'a', 'cart.js') + edits(8, 'b', 'bad.js', true) + says(9, 'Agent talk', { isSidechain: true }) + says(10, 'Cart fixed. Next: tax.'));
  fs.writeFileSync(log('p-blog', 's2'), asks(100, 'Write a post', { cwd: path.join(base, 'gone') }) + says(110, 'Post written.'));
  fs.writeFileSync(log('p-blog', 'empty'), line({ type: 'mode', mode: 'x' }));
  return { logs, root, shop, log, store: new MemoryStore(root, logs) };
}

test('every session is remembered, newest first, with its project', async (t) => {
  const { store, root } = setup(t);
  const all = await store.list();
  assert.deepEqual(all.map((e) => [e.title, e.name]), [['Write a post', 'gone'], ['Fix cart', 'shop']]);
  assert.equal(all[1].left, 'Cart fixed. Next: tax.');
  const index = fs.readFileSync(path.join(root, 'INDEX.md'), 'utf8');
  assert.ok(index.indexOf('1. **Write a post**') > 0 && index.indexOf('2. **Fix cart**') > index.indexOf('1. **Write a post**'));
  const text = await store.read('p-shop', 's1');
  assert.match(text, /## Where we left off\n\nCart fixed\. Next: tax\./);
  assert.match(text, /cart\.js \(1 edit\)/);
  assert.doesNotMatch(text, /hidden|bad\.js|Agent talk/);
});

test('new messages are picked up, including half-written lines and recaps', async (t) => {
  const { store, log } = setup(t);
  await store.list();
  const more = asks(200, 'Now the tax');
  fs.appendFileSync(log('p-shop', 's1'), more.slice(0, 30));
  await store.list();
  fs.appendFileSync(log('p-shop', 's1'), more.slice(30) + says(210, 'Tax done.') + line({ type: 'system', subtype: 'away_summary', timestamp: at(300), content: 'Goal: shop. Next: ship. (turn off recaps in /config)' }));
  const [e] = await store.list();
  assert.deepEqual([e.id, e.asked, e.left], ['s1', 2, 'Goal: shop. Next: ship.']);
  assert.match(await store.read('p-shop', 's1'), /## Last message from Claude\n\nTax done\./);
});

test('the summary of a long chat is kept', async (t) => {
  const { store, log } = setup(t);
  fs.appendFileSync(log('p-shop', 's1'), asks(20, 'Summary: earlier work', { isCompactSummary: true }));
  await store.list();
  const text = await store.read('p-shop', 's1');
  assert.match(text, /## Summary of the earlier conversation\n\nSummary: earlier work/);
  assert.equal(store.get('p-shop', 's1').asked, 1);
});

test('memory outlives the log and a restart, and one damaged file loses nothing else', async (t) => {
  const { store, log, root, logs, shop } = setup(t);
  await store.list();
  assert.match(store.resumeCommand('p-shop', 's1').command, /^claude --resume s1 --append-system-prompt '/);
  fs.rmSync(log('p-shop', 's1'));
  fs.writeFileSync(path.join(root, 'p-blog', 's2.json'), '{broken');
  const again = new MemoryStore(root, logs), all = await again.list();
  assert.deepEqual(all.map((e) => [e.id, e.log]), [['s2', true], ['s1', false]]);
  const r = again.resumeCommand('p-shop', 's1');
  assert.equal(r.cwd, shop);
  assert.match(r.command, /^claude 'Read the session memory file /);
  assert.equal(r.command.replace(/''/g, '').split("'").length % 2, 1, 'quotes are balanced');
  assert.throws(() => again.resumeCommand('p-blog', 's2'), /no longer there/);
  assert.throws(() => again.resumeCommand('..', 's1'), /not in memory/);
});

test("Claude's own project notes can be read", async (t) => {
  const { store, logs } = setup(t);
  fs.mkdirSync(path.join(logs, 'p-shop', 'memory'));
  fs.writeFileSync(path.join(logs, 'p-shop', 'memory', 'a.md'), 'note a'); fs.writeFileSync(path.join(logs, 'p-shop', 'memory', 'MEMORY.md'), 'the index');
  assert.deepEqual((await store.list()).map((e) => e.notes), [false, true]);
  assert.match(await store.notes('p-shop'), /the index[\s\S]*note a/);
  await assert.rejects(store.notes('..'), /Unknown project/);
});
